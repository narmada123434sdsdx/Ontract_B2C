"""FCM for authenticated customer, admin and contractor portal sessions.

The existing CustomerFCMRegistration table is retained; its role field
separates portal installations without deleting customer subscriptions.
"""
import logging
import os
import re
import threading
import uuid
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from ..models import CustomerFCMRegistration, JWTSession
from ..jwt_sessions import is_active

logger = logging.getLogger(__name__)
_APP_NAME = "ontract-b2c-fcm"
_APP_LOCK = threading.Lock()
_MAX_DEVICES = 5
_FID_RE = re.compile(r"^[A-Za-z0-9_-]{22}$")
_PROJECT_RE = re.compile(r"^[a-z][a-z0-9-]{4,28}[a-z0-9]$")
ROLES = ("customer", "admin", "contractor")
ROLE_KINDS = {
    "customer": {"test", "booking_confirmed", "booking_assigned", "booking_accepted", "service_completed"},
    "admin": {"test", "new_booking", "booking_confirmed", "booking_accepted", "service_completed", "portal_update"},
    "contractor": {"test", "job_assigned", "portal_update"},
}


def _setting(name, default=""):
    return str(getattr(settings, name, os.environ.get(name, default)) or "").strip()


def selected_provider():
    return (_setting("ONTRACT_PUSH_PROVIDER", "firebase") or "firebase").lower()


def project_id():
    return _setting("ONTRACT_FIREBASE_PROJECT_ID")


def configured():
    return selected_provider() == "firebase" and bool(_PROJECT_RE.fullmatch(project_id()))


def test_enabled():
    return configured() and (
        bool(settings.DEBUG) or _setting("ONTRACT_FCM_TEST_ENABLED").lower() == "true"
    )


def validate_fid(value):
    if not isinstance(value, str) or not _FID_RE.fullmatch(value):
        raise ValueError("Invalid Firebase installation ID.")
    return value


def _role_filters(role, prefix=""):
    common = {"user__is_active": True}
    if role == "customer":
        common.update(user__is_staff=False, user__customer_profile__isnull=False,
                      user__contractor_profile__isnull=True)
    elif role == "admin":
        common.update(user__is_staff=True, user__admin_profile__isnull=False)
    elif role == "contractor":
        common.update(user__is_staff=False, user__contractor_profile__isnull=False)
    else:
        raise ValueError("Invalid notification portal.")
    return {prefix + key: value for key, value in common.items()}


def registration_active(session, role="customer"):
    return CustomerFCMRegistration.objects.filter(session_id=session.pk, role=role).exists()


def _current_session(session, role):
    current = JWTSession.objects.select_for_update(of=("self",)).select_related("user").filter(
        pk=session.pk, user_id=session.user_id, expires_at__gt=timezone.now(),
        **_role_filters(role),
    ).first()
    if not current or not is_active(current):
        raise ValueError("Sign in again to manage notifications.")
    return current


def _current_customer(session):
    return _current_session(session, "customer")


@transaction.atomic
def register_portal(session, role, fid):
    fid = validate_fid(fid)
    current = _current_session(session, role)
    # A single browser installation may opt in to each signed-in portal.
    # The role+FID constraint prevents two accounts in the same role from
    # receiving alerts through the same installation. Other roles stay bound.
    try:
        with transaction.atomic():
            CustomerFCMRegistration.objects.filter(session=current).exclude(fid=fid, role=role).delete()
            CustomerFCMRegistration.objects.update_or_create(
                fid=fid, role=role, defaults={"session": current},
            )
    except IntegrityError as error:
        raise ValueError("Device registration changed. Reload and try again.") from error


def register_customer(session, fid):
    return register_portal(session, "customer", fid)


def disable_portal(session, role):
    CustomerFCMRegistration.objects.filter(session_id=session.pk, role=role).delete()


def disable_customer(session):
    return disable_portal(session, "customer")


def _firebase_app():
    if not configured():
        raise RuntimeError("Firebase project is not configured.")
    import firebase_admin
    from firebase_admin import credentials

    with _APP_LOCK:
        try:
            app = firebase_admin.get_app(_APP_NAME)
        except ValueError:
            app = firebase_admin.initialize_app(
                credentials.ApplicationDefault(),
                {"projectId": project_id(), "httpTimeout": 8},
                name=_APP_NAME,
            )
        if app.project_id != project_id():
            raise RuntimeError("Firebase project mismatch.")
        return app


def _send(device, kind):
    role = device.role
    if not configured() or kind not in ROLE_KINDS.get(role, ()):
        return False
    # Get a fresh row and session, to avoid an expired/rebound registration.
    current = CustomerFCMRegistration.objects.filter(
        pk=device.pk, session_id=device.session_id, role=role, fid=device.fid,
        updated_at=device.updated_at, session__expires_at__gt=timezone.now(),
        **_role_filters(role, "session__"),
    ).select_related("session__user").first()
    if current is None or not is_active(current.session):
        return False

    try:
        from firebase_admin import messaging
        msg = messaging.Message(
            fid=current.fid,
            data={
                "source": "ontract-b2c", "role": role,
                "kind": kind, "event_id": uuid.uuid4().hex,
            },
            webpush=messaging.WebpushConfig(headers={"TTL": "300", "Urgency": "normal"}),
        )
        messaging.send(msg, app=_firebase_app())
        logger.info("Firebase accepted push (role=%s, event=%s)", role, kind)
        return True
    except ImportError:
        logger.warning("Firebase push unavailable: install the required Firebase Admin SDK")
    except Exception as exc:
        if exc.__class__.__name__ == "UnregisteredError":
            CustomerFCMRegistration.objects.filter(
                pk=current.pk, session_id=current.session_id, role=role,
                updated_at=current.updated_at,
            ).delete()
            logger.info("Removed unregistered Firebase device (role=%s)", role)
        else:
            logger.warning("Firebase push failed (role=%s, event=%s, error=%s)",
                           role, kind, exc.__class__.__name__)
    return False


def send_portal_push(user_id, role, kind):
    if not configured() or kind not in ROLE_KINDS.get(role, ()):
        return 0
    devices = list(CustomerFCMRegistration.objects.filter(
        role=role, session__user_id=user_id, session__expires_at__gt=timezone.now(),
        **_role_filters(role, "session__"),
    ).select_related("session__user").order_by("-updated_at")[:_MAX_DEVICES])
    if not devices:
        logger.info("Firebase push skipped: no active opted-in device (role=%s, event=%s)", role, kind)
    return sum(bool(_send(device, kind)) for device in devices)


def send_customer_push(user_id, kind="booking_accepted"):
    return send_portal_push(user_id, "customer", kind)


def test_current_portal(session, role):
    if not test_enabled():
        raise ValueError("Test notifications are disabled.")
    with transaction.atomic():
        current = _current_session(session, role)
        device = CustomerFCMRegistration.objects.select_for_update(of=("self",)).select_related(
            "session__user",
        ).filter(session=current, role=role).first()
        if not device:
            raise ValueError("Enable notifications on this device first.")
        now = timezone.now()
        if device.last_test_at and now - device.last_test_at < timedelta(seconds=30):
            raise ValueError("Wait 30 seconds before sending another test.")
        device.last_test_at = now
        device.save(update_fields=["last_test_at"])
    return _send(device, "test")


def test_current_customer(session):
    return test_current_portal(session, "customer")
