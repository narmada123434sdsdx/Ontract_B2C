"""Role-based portal alerts and opt-in customer Web Push.

Booking/payment functions are not changed. Callers schedule notification work
after the successful transaction. A notification failure never changes the
outcome of the original booking operation.
"""
import base64
import hashlib
import json
import logging
import os
import re
from urllib.parse import urlsplit

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from ..models import AdminProfile, CustomerPushSubscription, PortalNotification
from . import firebase_push_service

logger = logging.getLogger(__name__)

# Restrict outgoing requests to browser-operated push services. Never send to
# arbitrary client-supplied URLs or follow redirects.
PUSH_HOSTS = {
    "fcm.googleapis.com",
    "updates.push.services.mozilla.com",
    "push.services.mozilla.com",
    "web.push.apple.com",
}
PUSH_SUFFIXES = (".push.apple.com", ".notify.windows.com")
MAX_ACTIVE_DEVICES = 5


def _config(name):
    return str(getattr(settings, name, os.environ.get(name, "")) or "").strip()


def public_push_key():
    # Legacy Web Push is available only for an explicit rollback.
    if firebase_push_service.selected_provider() != "webpush":
        return ""
    public = _config("ONTRACT_VAPID_PUBLIC_KEY")
    private = _config("ONTRACT_VAPID_PRIVATE_KEY")
    subject = _config("ONTRACT_VAPID_SUBJECT")
    if not private or not subject.startswith("mailto:"):
        return ""
    try:
        _decode_key(public, 65, point=True)
    except ValueError:
        return ""
    return public


def _decode_key(value, length, point=False):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}={0,2}", value):
        raise ValueError("Invalid subscription key.")
    try:
        raw = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    except (ValueError, TypeError) as exc:
        raise ValueError("Invalid subscription key.") from exc
    if len(raw) != length or (point and raw[0] != 4):
        raise ValueError("Invalid subscription key.")
    return raw


def validate_endpoint(endpoint):
    if not isinstance(endpoint, str) or not 10 <= len(endpoint) <= 2048:
        raise ValueError("Invalid push endpoint.")
    if any(ord(c) < 33 or ord(c) > 126 for c in endpoint):
        raise ValueError("Invalid push endpoint.")
    try:
        parsed = urlsplit(endpoint)
        host = parsed.hostname or ""
        if (
            parsed.scheme != "https" or parsed.username is not None
            or parsed.password is not None or parsed.port not in (None, 443)
            or parsed.fragment or not parsed.path or parsed.path == "/"
            or not (host in PUSH_HOSTS or host.endswith(PUSH_SUFFIXES))
        ):
            raise ValueError("Unsupported browser push endpoint.")
    except (ValueError, UnicodeError) as exc:
        raise ValueError("Unsupported browser push endpoint.") from exc
    return endpoint


def validate_subscription(data):
    if not isinstance(data, dict) or not isinstance(data.get("keys"), dict):
        raise ValueError("Invalid push subscription.")
    endpoint = validate_endpoint(data.get("endpoint"))
    p256dh = data["keys"].get("p256dh")
    auth = data["keys"].get("auth")
    _decode_key(p256dh, 65, point=True)
    _decode_key(auth, 16)
    return endpoint, p256dh, auth


def register_customer_push(session, data):
    from ..models import JWTSession
    from ..jwt_sessions import is_active
    endpoint, p256dh, auth = validate_subscription(data)
    digest = hashlib.sha256(endpoint.encode("ascii")).hexdigest()
    with transaction.atomic():
        current = JWTSession.objects.select_for_update().select_related("user").filter(
            pk=session.pk, user_id=session.user_id, expires_at__gt=timezone.now(),
        ).first()
        if not current or not is_active(current):
            raise ValueError("Sign in again to enable notifications.")
        # The endpoint can be reused after switching customer accounts on a
        # browser. There is only one active binding; no alert goes to both.
        CustomerPushSubscription.objects.filter(session=current).exclude(
            endpoint_hash=digest,
        ).delete()
        CustomerPushSubscription.objects.update_or_create(
            endpoint_hash=digest,
            defaults={"session": current, "endpoint": endpoint, "p256dh": p256dh, "auth": auth},
        )


def disable_customer_push(session):
    CustomerPushSubscription.objects.filter(session_id=session.pk).delete()


def _send_customer_push(user_id):
    if firebase_push_service.selected_provider() == "firebase":
        return firebase_push_service.send_customer_push(user_id)
    if firebase_push_service.selected_provider() != "webpush":
        return
    from ..jwt_sessions import is_active
    if not public_push_key():
        return
    try:
        import requests
        from pywebpush import WebPushException, webpush
    except ImportError:
        logger.warning("Customer push unavailable: pywebpush is not installed")
        return

    class NoRedirectSession(requests.Session):
        def post(self, url, *args, **kwargs):
            validate_endpoint(url)
            kwargs["allow_redirects"] = False
            return super().post(url, *args, **kwargs)

    # Deliberately omit names, address, phone, payment and booking details from
    # the lock-screen notification. Customers must sign in to see details.
    payload = json.dumps({
        "title": "Your booking has been accepted!",
        "body": "Your Ontract service professional has accepted your booking. Tap to view details.",
        "url": "/my-bookings",
    })
    subscriptions = CustomerPushSubscription.objects.filter(
        session__user_id=user_id, session__expires_at__gt=timezone.now(),
        session__user__is_active=True, session__user__is_staff=False,
        session__user__customer_profile__isnull=False,
        session__user__contractor_profile__isnull=True,
    ).select_related("session__user")[:MAX_ACTIVE_DEVICES]
    for device in subscriptions:
        if not is_active(device.session):
            continue
        try:
            if not CustomerPushSubscription.objects.filter(
                pk=device.pk, session_id=device.session_id, updated_at=device.updated_at,
                session__expires_at__gt=timezone.now(),
            ).exists():
                continue
            validate_endpoint(device.endpoint)
            with NoRedirectSession() as http:
                response = webpush(
                    subscription_info={
                        "endpoint": device.endpoint,
                        "keys": {"p256dh": device.p256dh, "auth": device.auth},
                    },
                    data=payload,
                    vapid_private_key=_config("ONTRACT_VAPID_PRIVATE_KEY"),
                    vapid_claims={"sub": _config("ONTRACT_VAPID_SUBJECT")},
                    ttl=300, timeout=4, requests_session=http,
                )
            if not 200 <= response.status_code < 300:
                logger.warning("Customer push rejected (status=%s)", response.status_code)
        except WebPushException as exc:
            status = getattr(getattr(exc, "response", None), "status_code", None)
            if status in (404, 410):
                # Compare the key too: do not delete a newly rebound device.
                CustomerPushSubscription.objects.filter(
                    pk=device.pk, session_id=device.session_id,
                    endpoint_hash=device.endpoint_hash, updated_at=device.updated_at,
                ).delete()
            else:
                logger.warning("Customer push delivery failed (status=%s)", status)
        except Exception:
            # Do not log endpoint URLs, subscription keys, or VAPID secrets.
            logger.warning("Customer push delivery failed")


def _on_commit(callback):
    def deliver():
        try:
            callback()
        except Exception as exc:
            logger.warning("Portal notification could not be delivered (%s)", exc.__class__.__name__)
    transaction.on_commit(deliver)


def notify_admin(title, message, section="Bookings", booking_id=None):
    def deliver():
        recipients = list(AdminProfile.objects.filter(
            user__is_active=True, user__is_staff=True,
        ).values_list("user_id", flat=True))
        PortalNotification.objects.bulk_create([
            PortalNotification(
                recipient_id=user_id, role="admin", title=title[:150],
                message=message[:300], section=section, booking_id=booking_id,
            )
            for user_id in recipients
        ])
        kind = {
            "New customer booking": "new_booking",
            "Booking confirmed": "booking_confirmed",
            "Contractor accepted": "booking_accepted",
            "Service completed": "service_completed",
        }.get(title, "portal_update")
        # Both the durable notification bell and FCM are delivered to the same
        # authorized recipients. A push failure cannot undo the bell entry.
        for user_id in recipients:
            try:
                firebase_push_service.send_portal_push(user_id, "admin", kind)
            except Exception as exc:
                logger.warning("Admin push callback failed (%s)", exc.__class__.__name__)
    _on_commit(deliver)


def notify_contractor(user_id, title, message, section="JOBS", booking_id=None):
    if not user_id:
        return
    def deliver():
        PortalNotification.objects.create(
            recipient_id=user_id, role="contractor", title=title[:150],
            message=message[:300], section=section, booking_id=booking_id,
        )
        kind = "job_assigned" if title == "New job assigned" else "portal_update"
        try:
            firebase_push_service.send_portal_push(user_id, "contractor", kind)
        except Exception as exc:
            logger.warning("Contractor push callback failed (%s)", exc.__class__.__name__)
    _on_commit(deliver)


def contractor_assigned(booking, contractor, response_deadline=None):
    deadline = (
        f" Respond by {timezone.localtime(response_deadline):%d %b at %I:%M %p IST}; "
        "the booking will then be offered to another contractor."
        if response_deadline else
        " Review and accept or decline the booking."
    )
    notify_contractor(
        contractor.user_id, "New job assigned",
        f"Booking {booking.booking_reference} is offered to you.{deadline}",
        booking_id=booking.pk,
    )


def contractor_offer_expired(booking, contractor):
    notify_contractor(
        contractor.user_id,
        "Booking offer expired",
        f"The response window for booking {booking.booking_reference} ended. This booking is no longer assigned to you.",
        booking_id=booking.pk,
    )


def contractor_offer_withdrawn(booking, contractor):
    notify_contractor(
        contractor.user_id,
        "Booking offer withdrawn",
        f"The offer for booking {booking.booking_reference} was withdrawn by Ontract admin. It is no longer assigned to you.",
        booking_id=booking.pk,
    )


def auto_assignment_exhausted(booking, reason="No available contractor accepted the offer."):
    notify_admin(
        "Automatic assignment needs admin review",
        f"Automatic assignment for booking {booking.booking_reference} ended. {reason} Admin action is required.",
        booking_id=booking.pk,
    )


def auto_assignment_exhausted(booking, reason="No available contractor accepted the offer."):
    notify_admin(
        "Automatic assignment needs admin review",
        f"Automatic assignment for booking {booking.booking_reference} ended. {reason} Admin action is required.",
        booking_id=booking.pk,
    )
    _customer_event(booking, "booking_assigned")


def contractor_accepted(booking):
    notify_admin(
        "Contractor accepted",
        f"The contractor accepted booking {booking.booking_reference}.",
        booking_id=booking.pk,
    )
    customer_user_id = booking.customer.user_id
    _on_commit(lambda: _send_customer_push(customer_user_id))


def contractor_rejected(booking, automated=False):
    message = (
        f"A contractor declined booking {booking.booking_reference}. "
        "Automatic assignment has advanced to the next contractor."
        if automated else
        f"The contractor declined booking {booking.booking_reference}; admin review is required for reassignment."
    )
    notify_admin(
        "Contractor declined",
        message,
        booking_id=booking.pk,
    )


def booking_cancelled(booking, cancelled_by, contractor=None):
    if cancelled_by == "customer":
        notify_admin("Booking cancelled", f"Customer cancelled booking {booking.booking_reference}.",
                     booking_id=booking.pk)
    if contractor is not None:
        notify_contractor(contractor.user_id, "Booking cancelled",
                          f"Booking {booking.booking_reference} has been cancelled.",
                          booking_id=booking.pk)


def booking_rescheduled(booking):
    notify_admin(
        "Booking rescheduled",
        f"Customer changed the appointment for booking {booking.booking_reference}.",
        booking_id=booking.pk,
    )


def service_completed(booking):
    notify_admin("Service completed", f"Contractor completed booking {booking.booking_reference}.",
                 booking_id=booking.pk)
    _customer_event(booking, "service_completed")


def correction_requested(complaint):
    booking = complaint.booking
    if booking.contractor_id:
        notify_contractor(booking.contractor.user_id, "Correction requested",
                          f"Review the correction request for booking {booking.booking_reference}.",
                          booking_id=booking.pk)


def correction_submitted(booking):
    notify_admin("Correction submitted", f"Correction is ready for booking {booking.booking_reference}.",
                 section="Complaints", booking_id=booking.pk)


def contractor_approved(user):
    notify_contractor(user.pk, "Profile approved",
                      "Your contractor profile is approved. You can review available assignments.",
                      section="PROFILE")
