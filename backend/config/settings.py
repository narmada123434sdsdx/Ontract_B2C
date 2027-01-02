from django.core.exceptions import ImproperlyConfigured
import os
from pathlib import Path
from dotenv import load_dotenv
from marketplace import constants

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")
DEBUG = os.environ.get("DJANGO_DEBUG", "true").lower() == "true"
SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY") or ("local-demo-only-not-for-production" if DEBUG else "")
JWT_SIGNING_KEY = os.environ.get("JWT_SIGNING_KEY") or ("local-jwt-signing-key-not-for-production" if DEBUG else "")
if not DEBUG and (
    len(SECRET_KEY) < 50 or len(JWT_SIGNING_KEY.encode()) < 32 or JWT_SIGNING_KEY == SECRET_KEY
):
    raise ImproperlyConfigured("Set a Django secret of at least 50 characters and a separate JWT signing key of at least 32 bytes.")


def env_list(name, default=""):
    return [value.strip() for value in os.environ.get(name, default).split(",") if value.strip()]


ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1" if DEBUG else "")
CSRF_TRUSTED_ORIGINS = env_list(
    "DJANGO_CSRF_TRUSTED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173" if DEBUG else ""
)
JWT_ISSUER = os.environ.get("JWT_ISSUER", "ontract")
JWT_AUDIENCE = "ontract-api"
JWT_ACCESS_SECONDS = 5 * 60
JWT_SESSION_SECONDS = 7 * 24 * 60 * 60
CSRF_COOKIE_SECURE = SESSION_COOKIE_SECURE = SECURE_SSL_REDIRECT = not DEBUG
if os.environ.get("DJANGO_TRUST_PROXY_HTTPS", "false").lower() == "true":
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

INSTALLED_APPS = ["daphne", "django.contrib.admin", "django.contrib.auth", "django.contrib.contenttypes", "django.contrib.sessions", "django.contrib.messages", "django.contrib.staticfiles", "channels", "rest_framework", "marketplace"]
MIDDLEWARE = ["django.middleware.security.SecurityMiddleware", "django.contrib.sessions.middleware.SessionMiddleware", "django.middleware.common.CommonMiddleware", "django.middleware.csrf.CsrfViewMiddleware", "django.contrib.auth.middleware.AuthenticationMiddleware", "django.contrib.messages.middleware.MessageMiddleware", "django.middleware.clickjacking.XFrameOptionsMiddleware", "marketplace.realtime.RealtimeWriteMiddleware"]
ROOT_URLCONF = "config.urls"
TEMPLATES = [{"BACKEND": "django.template.backends.django.DjangoTemplates", "APP_DIRS": True, "OPTIONS": {"context_processors": ["django.template.context_processors.request", "django.contrib.auth.context_processors.auth", "django.contrib.messages.context_processors.messages"]}}]
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"
REDIS_URL = os.environ.get("REDIS_URL", "").strip()
if REDIS_URL:
    CHANNEL_LAYERS = {
        "default": {
            "BACKEND": "channels_redis.core.RedisChannelLayer",
            "CONFIG": {"hosts": [REDIS_URL]},
        },
    }
elif DEBUG:
    CHANNEL_LAYERS = {
        "default": {"BACKEND": "channels.layers.InMemoryChannelLayer"},
    }
else:
    raise ImproperlyConfigured("REDIS_URL is required when DJANGO_DEBUG=false.")
# PostgreSQL is the only database backend.
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.environ.get("DB_NAME", "ontract_b2c"),
        "USER": os.environ.get("DB_USER", "ontract_b2c"),
        "PASSWORD": os.environ.get("DB_PASSWORD", ""),
        "HOST": os.environ.get("DB_HOST", "127.0.0.1"),
        "PORT": os.environ.get("DB_PORT", "5432"),
        "OPTIONS": {"sslmode": os.environ.get("DB_SSLMODE", "prefer")},
    }
}
AUTH_PASSWORD_VALIDATORS = [{"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"}, {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"}, {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"}, {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"}]
LANGUAGE_CODE = "en-us"
TIME_ZONE = "Asia/Kolkata"
USE_I18N = True
USE_TZ = True
STATIC_URL = "/static/"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
REST_FRAMEWORK = {"DEFAULT_AUTHENTICATION_CLASSES": ["marketplace.authentication.CookieJWTAuthentication"], "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"]}
AUTHENTICATION_BACKENDS = ["marketplace.authentication.RoleModelBackend"]

# Local demonstration only; no real transactions are processed.
DEMO_PAYMENTS_ENABLED = DEBUG and os.environ.get("DEMO_PAYMENTS_ENABLED", "true").lower() == "true"

# Login notifications: console backend is safe for local demonstration.
# Configure SMTP in .env to enable real delivery; never commit credentials.
LOGIN_EMAIL_ENABLED = os.environ.get("LOGIN_EMAIL_ENABLED", "false").lower() == "true"
EMAIL_BACKEND = os.environ.get(
    "EMAIL_BACKEND",
    "marketplace.email_backend.VerifyingSMTPEmailBackend"
    if os.environ.get("SMTP_HOST")
    else "django.core.mail.backends.console.EmailBackend",
)
EMAIL_HOST = os.environ.get("SMTP_HOST") or os.environ.get("EMAIL_HOST", "localhost")
EMAIL_PORT = int(os.environ.get("SMTP_PORT") or os.environ.get("EMAIL_PORT", "587"))
EMAIL_HOST_USER = os.environ.get("SMTP_USER") or os.environ.get("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = os.environ.get("SMTP_PASSWORD") or os.environ.get("EMAIL_HOST_PASSWORD", "")
EMAIL_USE_TLS = os.environ.get("SMTP_USE_TLS", os.environ.get("EMAIL_USE_TLS", "true")).lower() == "true"
EMAIL_USE_SSL = os.environ.get("SMTP_USE_SSL", os.environ.get("EMAIL_USE_SSL", "false")).lower() == "true"
SMTP_SSL_VERIFY = os.environ.get("SMTP_SSL_VERIFY", "true").lower() == "true"
EMAIL_TIMEOUT = 5
DEFAULT_FROM_EMAIL = os.environ.get("FROM_EMAIL") or os.environ.get("DEFAULT_FROM_EMAIL") or EMAIL_HOST_USER or "ontract@localhost"
if EMAIL_USE_TLS and EMAIL_USE_SSL:
    raise ImproperlyConfigured("Enable either EMAIL_USE_TLS or EMAIL_USE_SSL, not both.")

# Login OTP
STORE_DEBUG_OTP = DEBUG and os.environ.get("STORE_DEBUG_OTP", "false").lower() == "true"
LOGIN_OTP_ENABLED = os.environ.get("LOGIN_OTP_ENABLED", "true").lower() == "true"
OTP_LENGTH = int(os.environ.get("OTP_LENGTH", constants.OTP_LENGTH))
OTP_VALIDITY_SECONDS = int(os.environ.get("OTP_VALIDITY_SECONDS", constants.OTP_VALIDITY_SECONDS))
OTP_MAX_ATTEMPTS = int(os.environ.get("OTP_MAX_ATTEMPTS", constants.OTP_MAX_ATTEMPTS))
OTP_RESEND_COOLDOWN_SECONDS = int(os.environ.get("OTP_RESEND_COOLDOWN_SECONDS", constants.OTP_RESEND_COOLDOWN_SECONDS))

try:
    AUTO_ASSIGN_RESPONSE_TIMEOUT_SECONDS = int(
        os.environ.get("AUTO_ASSIGN_RESPONSE_TIMEOUT_SECONDS", "60")
    )
    AUTO_ASSIGN_WORKER_POLL_SECONDS = int(
        os.environ.get("AUTO_ASSIGN_WORKER_POLL_SECONDS", "2")
    )
except ValueError as exc:
    raise ImproperlyConfigured(
        "Auto-assignment timeout and worker poll settings must be integers."
    ) from exc

if not 15 <= AUTO_ASSIGN_RESPONSE_TIMEOUT_SECONDS <= 86400:
    raise ImproperlyConfigured(
        "AUTO_ASSIGN_RESPONSE_TIMEOUT_SECONDS must be between 15 and 86400."
    )

if not 1 <= AUTO_ASSIGN_WORKER_POLL_SECONDS <= 60:
    raise ImproperlyConfigured(
        "AUTO_ASSIGN_WORKER_POLL_SECONDS must be between 1 and 60."
    )


# ---------------------------------------------------------
# Media storage configuration
# ---------------------------------------------------------

MEDIA_URL = "/media/"

MEDIA_ROOT = BASE_DIR / "media"

# Maximum permitted catalog image upload: 5 MB.
CATALOG_IMAGE_MAX_BYTES = 5 * 1024 * 1024

# Maximum decoded image size.
CATALOG_IMAGE_MAX_PIXELS = 25_000_000

# Supported image formats.
CATALOG_IMAGE_ALLOWED_FORMATS = (
    "JPEG",
    "PNG",
    "WEBP",
)

# Optimized image dimensions.
CATALOG_CATEGORY_IMAGE_SIZE = (480, 480)
CATALOG_SERVICE_IMAGE_SIZE = (1200, 800)
CATALOG_BANNER_IMAGE_SIZE = (1600, 1000)

CATALOG_IMAGE_WEBP_QUALITY = 85

# =========================================================
# PAYMENT GATEWAY CONFIGURATION
# =========================================================

PAYMENT_GATEWAY = os.getenv(
    "PAYMENT_GATEWAY", "razorpay"
).strip().lower()

PAYMENT_MODE = os.getenv(
    "PAYMENT_MODE", "test"
).strip().lower()

PAYMENT_CURRENCY = os.getenv(
    "PAYMENT_CURRENCY", "INR"
).strip().upper()

RAZORPAY_ENABLED = os.getenv(
    "RAZORPAY_ENABLED", "false"
).strip().lower() in ("true", "1", "yes")

PAYOUT_PROVIDER = os.getenv("PAYOUT_PROVIDER", "razorpay").strip().lower()

RAZORPAY_KEY_ID = os.getenv(
    "RAZORPAY_KEY_ID", ""
).strip()

RAZORPAY_KEY_SECRET = os.getenv(
    "RAZORPAY_KEY_SECRET", ""
).strip()

RAZORPAY_WEBHOOK_SECRET = os.getenv(
    "RAZORPAY_WEBHOOK_SECRET", ""
).strip()

try:
    RAZORPAY_TIMEOUT_SECONDS = int(
        os.getenv("RAZORPAY_TIMEOUT_SECONDS", "10")
    )
except ValueError as exc:
    raise ImproperlyConfigured(
        "RAZORPAY_TIMEOUT_SECONDS must be an integer."
    ) from exc


# =========================================================
# PAYMENT CONFIGURATION VALIDATION
# =========================================================

if PAYMENT_GATEWAY != "razorpay":
    raise ImproperlyConfigured(
        "Unsupported payment gateway."
    )

if PAYOUT_PROVIDER not in {"razorpay", "mock"}:
    raise ImproperlyConfigured("PAYOUT_PROVIDER must be razorpay or mock.")

if PAYOUT_PROVIDER == "mock" and not DEBUG:
    raise ImproperlyConfigured("PAYOUT_PROVIDER=mock is blocked when DJANGO_DEBUG is false.")

if PAYMENT_MODE not in {"test", "live"}:
    raise ImproperlyConfigured(
        "PAYMENT_MODE must be test or live."
    )

if PAYMENT_CURRENCY != "INR":
    raise ImproperlyConfigured(
        "Only INR payments are currently supported."
    )

if not 1 <= RAZORPAY_TIMEOUT_SECONDS <= 60:
    raise ImproperlyConfigured(
        "Razorpay timeout must be between 1 and 60 seconds."
    )

if RAZORPAY_ENABLED:

    if not RAZORPAY_KEY_ID or not RAZORPAY_KEY_SECRET:
        raise ImproperlyConfigured(
            "Razorpay credentials are required."
        )

    expected_prefix = (
        "rzp_test_" if PAYMENT_MODE == "test"
        else "rzp_live_"
    )

    if not RAZORPAY_KEY_ID.startswith(expected_prefix):
        raise ImproperlyConfigured(
            "Razorpay key does not match PAYMENT_MODE."
        )

    if not RAZORPAY_WEBHOOK_SECRET:
        raise ImproperlyConfigured(
            "Razorpay webhook secret is required."
        )

    if DEMO_PAYMENTS_ENABLED:
        raise ImproperlyConfigured(
            "Demo payments and Razorpay cannot be "
            "enabled simultaneously."
        )

    if not DEBUG and PAYMENT_MODE != "live":
        raise ImproperlyConfigured(
            "Production payments require live mode."
        )

    if DEBUG and PAYMENT_MODE == "live":
        raise ImproperlyConfigured(
            "Live payments cannot run in debug mode."
        )


# =========================================================
# SHARED CACHE INFRASTRUCTURE
# =========================================================
