import hmac
import logging
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone

from ..utils.otp import generate_otp, masked_email, otp_hash
from ..models import LoginOTPChallenge
from .email_service import EmailDeliveryError, send_email

logger = logging.getLogger(__name__)


PORTAL_NAMES = {
    "customer": "Customer",
    "contractor": "Contractor",
    "admin": "Administrator",
}


def _send_challenge(challenge, otp):
    portal_name = PORTAL_NAMES.get(challenge.portal, "Ontract")
    minutes = max(1, int(settings.OTP_VALIDITY_SECONDS / 60))
    subject = f"Your Ontract {portal_name} verification code"
    message = (
        f"Your Ontract {portal_name} portal verification code is {otp}.\n\n"
        f"This code expires in {minutes} minutes and can only be used once.\n"
        "If you did not request this code, ignore this email and change your password."
    )
    send_email(subject, message, challenge.email)


@transaction.atomic
def create_challenge(user, portal):
    if not user or not user.is_active:
        raise ValueError("Account is not eligible for sign-in.")
    user = get_user_model().objects.select_for_update().get(pk=user.pk)
    if not user.is_active:
        raise ValueError("Account is not eligible for sign-in.")
    recipient = (user.email or "").strip()
    if not recipient:
        raise ValueError("This account does not have an email address.")

    now = timezone.now()
    LoginOTPChallenge.objects.filter(
        user=user,
        portal=portal,
    ).delete()

    challenge = LoginOTPChallenge(user=user, portal=portal, email=recipient)
    return _issue_code(challenge, now)


def _issue_code(challenge, now):
    otp = generate_otp()
    challenge.expires_at = now + timedelta(seconds=settings.OTP_VALIDITY_SECONDS)
    challenge.resend_available_at = now + timedelta(seconds=settings.OTP_RESEND_COOLDOWN_SECONDS)
    challenge.attempts = 0
    try:
        _send_challenge(challenge, otp)
    except EmailDeliveryError:
        logger.warning("OTP email delivery failed (challenge_id=%s)", challenge.id)
        # Keep retry metadata, never a usable code for failed mail.
        challenge.email_sent = False
        challenge.otp_hash = ""
    else:
        challenge.email_sent = True
        challenge.otp_hash = otp_hash(otp)
    challenge.otp_code = otp if challenge.email_sent and settings.DEBUG and settings.STORE_DEBUG_OTP else None
    challenge.save()
    return challenge


def challenge_data(challenge):
    now = timezone.now()
    resend_in = max(
        0,
        int((challenge.resend_available_at - now).total_seconds()),
    )
    expires_in = max(
        0,
        int((challenge.expires_at - now).total_seconds()),
    )
    data = {
        "challengeId": str(challenge.id),
        "expiresIn": expires_in,
        "otpLength": max(4, min(settings.OTP_LENGTH, 10)),
        "resendIn": resend_in,
        "maskedEmail": masked_email(challenge.email),
        "emailSent": challenge.email_sent,
        "detail": (
            "Verification code submitted to the mail server."
            if challenge.email_sent
            else "Email delivery failed. Please try again later."
        ),
    }
    return data


def _invalid(challenge, now):
    return (
        challenge.expires_at <= now
        or not challenge.user.is_active
        or challenge.email != challenge.user.email.strip()
    )


def verify_challenge(challenge_id, submitted_otp):
    error = None
    with transaction.atomic():
        challenge = (
            LoginOTPChallenge.objects.select_for_update(of=("self",))
            .select_related("user")
            .filter(id=challenge_id)
            .first()
        )
        if not challenge:
            error = "invalid_or_expired"
        elif _invalid(challenge, timezone.now()):
            challenge.delete()
            error = "invalid_or_expired"
        elif challenge.attempts >= settings.OTP_MAX_ATTEMPTS:
            challenge.delete()
            error = "too_many_attempts"
        elif not challenge.email_sent:
            error = "delivery_failed"
        else:
            expected = otp_hash(str(submitted_otp or "").strip())
            if not hmac.compare_digest(challenge.otp_hash, expected):
                challenge.attempts += 1
                if challenge.attempts >= settings.OTP_MAX_ATTEMPTS:
                    challenge.delete()
                    error = "too_many_attempts"
                else:
                    challenge.save(update_fields=["attempts"])
                    error = "invalid"
            else:
                challenge.delete()

    if error:
        raise ValueError(error)
    return challenge


def resend_challenge(challenge_id):
    with transaction.atomic():
        challenge = _resend_locked(challenge_id)
    if challenge is None:
        raise ValueError("invalid_or_expired")
    return challenge


def _resend_locked(challenge_id):
    challenge = (
        LoginOTPChallenge.objects.select_for_update(of=("self",))
        .select_related("user")
        .filter(id=challenge_id)
        .first()
    )
    if not challenge:
        raise ValueError("invalid_or_expired")
    now = timezone.now()
    if _invalid(challenge, now):
        challenge.delete()
        return None
    if challenge.resend_available_at > now:
        raise ValueError("resend_cooldown")

    return _issue_code(challenge, now)


def purge_expired_challenges():
    deleted, _ = LoginOTPChallenge.objects.filter(
        expires_at__lte=timezone.now(),
    ).delete()
    return deleted
