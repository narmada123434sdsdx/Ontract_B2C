import hashlib
import hmac
import secrets

from django.conf import settings


def otp_hash(value):
    secret = settings.JWT_SIGNING_KEY.encode("utf-8")
    return hmac.new(secret, value.encode("utf-8"), hashlib.sha256).hexdigest()


def generate_otp():
    length = max(4, min(settings.OTP_LENGTH, 10))
    upper_bound = 10 ** length
    return str(secrets.randbelow(upper_bound)).zfill(length)


def masked_email(email):
    local, _, domain = email.rpartition("@")
    if not local or not domain:
        return "***"
    visible = local[:1]
    return f"{visible}{'*' * max(3, min(6, len(local) - 1))}@{domain}"
