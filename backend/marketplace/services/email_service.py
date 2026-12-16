"""Shared transactional login notifications; no authentication or OTP changes."""
import logging

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.core.validators import validate_email
from django.db import transaction
from django.utils import timezone

logger = logging.getLogger(__name__)

PORTALS = {"admin": "Administrator", "customer": "Customer", "contractor": "Contractor"}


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
            send_mail(subject, message, settings.DEFAULT_FROM_EMAIL, [recipient], fail_silently=False)
        except Exception:
            # Do not log passwords, tokens, the recipient, or SMTP exception text.
            logger.warning("Login notification delivery failed (user_id=%s, role=%s)", user.pk, role)

    transaction.on_commit(deliver)