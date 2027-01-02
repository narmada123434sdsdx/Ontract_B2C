"""Transactional mail delivery and login notifications."""
import logging

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.core.validators import validate_email
from django.db import transaction
from django.utils import timezone

from . import notification_service as portal_notifications


logger = logging.getLogger(__name__)

PORTALS = {"admin": "Administrator", "customer": "Customer", "contractor": "Contractor"}


class EmailDeliveryError(Exception):
    pass


def send_email(subject, message, recipient, html_message=None):
    """Reusable transactional email delivery service."""
    recipient = (recipient or "").strip()
    if not recipient:
        raise EmailDeliveryError("A recipient email address is required.")
    try:
        validate_email(recipient)
        sent = send_mail(
            subject,
            message,
            settings.DEFAULT_FROM_EMAIL,
            [recipient],
            fail_silently=False,
            html_message=html_message,
        )
        if sent != 1:
            raise EmailDeliveryError("Email backend did not confirm delivery.")
        return sent
    except EmailDeliveryError:
        raise
    except ValidationError as error:
        raise EmailDeliveryError("Invalid recipient email address.") from error
    except Exception as error:
        logger.warning("Transactional email delivery failed")
        raise EmailDeliveryError("Email delivery failed.") from error


def notify_successful_login(user, role):
    """Send only after the successful session transaction commits.

    SMTP is optional. A mail outage must not invalidate a successful login.
    """
    if not settings.LOGIN_EMAIL_ENABLED:
        return
    recipient = (user.email or "").strip()
    if not recipient:
        logger.warning("Login notification skipped: missing account email (user_id=%s)", user.pk)
        return
    try:
        validate_email(recipient)
    except ValidationError:
        logger.warning("Login notification skipped: invalid account email (user_id=%s)", user.pk)
        return
    portal = PORTALS[role]
    name = user.first_name or user.username
    signed_in_at = timezone.localtime(timezone.now()).strftime("%d %b %Y, %I:%M:%S %p %Z")
    subject = f"Ontract B2C | {portal} login notification"
    message = (
        f"Hello {name},\n\n"
        f"A successful sign-in to your Ontract {portal} portal was recorded.\n"
        f"Date and time: {signed_in_at}\n\n"
        "If this was you, no action is required. If you do not recognize this activity, "
        "please change your password and contact Ontract support.\n\n"
        "Regards,\nOntract Team"
    )

    def deliver():
        try:
            send_email(subject, message, recipient)
        except EmailDeliveryError:
            # Do not log passwords, tokens, the recipient, or SMTP exception text.
            logger.warning("Login notification delivery failed (user_id=%s, role=%s)", user.pk, role)

    transaction.on_commit(deliver)


def notify_contractor_approved(user):
    portal_notifications.contractor_approved(user)
    subject = "Your Ontract contractor profile has been approved"
    message = (
        f"Hello {user.first_name or user.username},\n\n"
        "Your contractor profile has been approved and your account is now active. "
        "You can sign in to the Ontract contractor portal with the email address "
        "and password you used to register.\n\n"
        "Welcome to Ontract!\nThe Ontract Team"
    )

    def deliver():
        try:
            send_email(subject, message, user.email)
        except EmailDeliveryError:
            logger.warning("Contractor approval email failed (user_id=%s)", user.pk)

    transaction.on_commit(deliver)


def notify_booking_customer(booking, contractor=None):
    reference = booking.booking_reference
    if contractor is None:
        portal_notifications.booking_confirmed(booking)
        subject = f"Ontract | Booking {reference} confirmed"
        update = "Our team confirmed your booking. We will email you when a contractor accepts."
    else:
        portal_notifications.contractor_accepted(booking)
        subject = f"Ontract | Contractor accepted booking {reference}"
        update = (
            f"{contractor} accepted your booking.\n"
            f"Mobile: {contractor.phone}\nEmail: {contractor.user.email}"
        )
    message = (
        f"Hello {booking.customer},\n\n{update}\n\n"
        f"Booking: {reference}\nService: {booking.service.name}\n"
        f"Scheduled for {booking.scheduled_date:%d %b %Y} at {booking.scheduled_time:%I:%M %p} IST\n\n"
        "Open My bookings in your customer portal and select Track booking for updates."
    )
    recipient = booking.customer.user.email or booking.customer.email
    _send_booking_email(booking.pk, subject, message, recipient)


def notify_assigned_contractor(booking, contractor):
    portal_notifications.contractor_assigned(booking, contractor)
    subject = f"Ontract | Booking {booking.booking_reference} assigned to you"
    details = f"Work details: {booking.specifications}\n" if booking.specifications else ""
    message = (
        f"Hello {contractor},\n\n"
        f"You have been assigned booking {booking.booking_reference}.\n\n"
        f"Service: {booking.service.name}\n{details}"
        f"Scheduled for {booking.scheduled_date:%d %b %Y} at {booking.scheduled_time:%I:%M %p} IST\n"
        f"Service address: {booking.address}\n\n"
        f"Customer: {booking.customer}\nMobile: {booking.phone}\n"
        f"Email: {booking.customer.user.email or booking.customer.email}\n\n"
        + (
            "Sign in to your contractor portal to accept or decline this booking by "
            f"{timezone.localtime(response_deadline):%d %b %Y, %I:%M:%S %p %Z}."
            if response_deadline else
            "Sign in to your contractor portal to accept or decline this booking."
        )
    )
    _send_booking_email(booking.pk, subject, message, contractor.user.email)


def notify_contractor_offer_update(booking, contractor, outcome):
    labels = {
        "expired": "The response window ended, so this booking is no longer assigned to you.",
        "withdrawn": "Ontract admin withdrew this offer. The booking is no longer assigned to you.",
    }
    update = labels.get(outcome)
    if update is None:
        return
    subject = f"Ontract | Assignment update for booking {booking.booking_reference}"
    message = (
        f"Hello {contractor},\n\n{update}\n\n"
        f"{_booking_summary(booking)}\n"
        "Open your contractor portal to view your current jobs.\n\n"
        "Regards,\nOntract Team"
    )
    _send_booking_email(booking.pk, subject, message, contractor.user.email)


def notify_contractor_correction(complaint):
    portal_notifications.correction_requested(complaint)
    booking = complaint.booking
    if not booking.contractor_id:
        return
    subject = f"Ontract | Correction requested for booking {booking.booking_reference}"
    message = (
        f"Hello {booking.contractor},\n\n"
        f"The customer reported an issue with booking {booking.booking_reference}. "
        "Please review the customer's complaint and the admin's instructions, "
        "complete the correction, then mark it complete in your contractor portal.\n\n"
        f"Customer issue: {complaint.description}\n"
        f"Admin instructions: {complaint.admin_note}\n\n"
        "Regards,\nOntract Team"
    )
    _send_booking_email(booking.pk, subject, message, booking.contractor.user.email)


def notify_customer_correction_submitted(booking):
    portal_notifications.correction_submitted(booking)
    recipient = booking.customer.user.email or booking.customer.email
    subject = f"Ontract | Corrected work is ready for booking {booking.booking_reference}"
    message = (
        f"Hello {booking.customer},\n\n"
        f"The contractor marked the correction for booking {booking.booking_reference} complete. "
        "Please review the work in My bookings. Accept it to continue to payment, or report that the issue remains.\n\n"
        "Regards,\nOntract Team"
    )
    _send_booking_email(booking.pk, subject, message, recipient)


# =========================================================
# CUSTOMER BOOKING LIFECYCLE NOTIFICATIONS
# =========================================================

def _appointment_label(day, start):
    return f"{day:%d %b %Y} at {start:%I:%M %p} IST"


def _booking_summary(booking):
    return (
        f"Booking: {booking.booking_reference}\n"
        f"Service: {booking.service.name}\n"
        f"Scheduled for: {_appointment_label(booking.scheduled_date, booking.scheduled_time)}\n"
    )


def _notify_customer_update(booking, subject, update):
    recipient = booking.customer.user.email or booking.customer.email
    message = (
        f"Hello {booking.customer},\n\n"
        f"{update}\n\n"
        f"{_booking_summary(booking)}\n"
        "Open My bookings in your customer portal to view the latest status.\n\n"
        "Regards,\nOntract Team"
    )
    _send_booking_email(booking.pk, subject, message, recipient)


def notify_customer_contractor_assigned(booking):
    # Keep contractor contact details private until the contractor accepts.
    _notify_customer_update(
        booking,
        f"Ontract | Contractor assigned to booking {booking.booking_reference}",
        "A contractor has been assigned to your booking. "
        "We are waiting for the contractor to accept your appointment. "
        "You will receive another email when the contractor accepts.",
    )


def notify_customer_contractor_rejected(booking):
    portal_notifications.contractor_rejected(booking)
    _notify_customer_update(
        booking,
        f"Ontract | Contractor assignment update for {booking.booking_reference}",
        "The assigned contractor is unable to accept your booking. "
        "Your booking remains confirmed and is awaiting a new contractor assignment.",
    )


def notify_customer_assignment_unavailable(booking):
    _notify_customer_update(
        booking,
        f"Ontract | Contractor assignment update for {booking.booking_reference}",
        "We could not confirm a contractor for this appointment yet. "
        "Our team has been notified and will follow up on your booking.",
    )


def notify_booking_cancelled(booking, cancelled_by, contractor=None):
    portal_notifications.booking_cancelled(booking, cancelled_by, contractor)
    cancelled_by_label = {
        "customer": "at your request",
        "admin": "by the Ontract team",
    }.get(cancelled_by, "by Ontract")
    _notify_customer_update(
        booking,
        f"Ontract | Booking {booking.booking_reference} cancelled",
        f"Your booking has been cancelled {cancelled_by_label}. "
        "The appointment is no longer scheduled. "
        "If you still need the service, you can make a new booking.",
    )
    if contractor is not None:
        subject = f"Ontract | Booking {booking.booking_reference} cancelled"
        message = (
            f"Hello {contractor},\n\n"
            "An appointment previously assigned to you has been cancelled. "
            "You do not need to attend this appointment.\n\n"
            f"{_booking_summary(booking)}\n"
            "Open your contractor portal to view your updated jobs.\n\n"
            "Regards,\nOntract Team"
        )
        _send_booking_email(booking.pk, subject, message, contractor.user.email)


def notify_booking_rescheduled(booking, previous_date, previous_time):
    portal_notifications.booking_rescheduled(booking)
    old_slot = _appointment_label(previous_date, previous_time)
    new_slot = _appointment_label(booking.scheduled_date, booking.scheduled_time)
    _notify_customer_update(
        booking,
        f"Ontract | Booking {booking.booking_reference} rescheduled",
        "Your appointment has been rescheduled successfully.\n"
        f"Previous appointment: {old_slot}\n"
        f"New appointment: {new_slot}\n"
        "Your existing booking reference remains the same. "
        "Contractor availability will be checked again at assignment.",
    )


def notify_service_completed(booking):
    portal_notifications.service_completed(booking)
    _notify_customer_update(
        booking,
        f"Ontract | Service completed for booking {booking.booking_reference}",
        "Your contractor has marked the service as completed. "
        "Please review the completed work in My bookings. "
        "If you are satisfied and payment is due, use the payment option in your customer portal. "
        "If something is wrong, report the issue before making payment.",
    )


def _send_booking_email(booking_id, subject, message, recipient):

    def deliver():
        try:
            send_email(subject, message, recipient)
        except EmailDeliveryError:
            logger.warning("Booking notification failed (booking_id=%s)", booking_id)

    transaction.on_commit(deliver)
