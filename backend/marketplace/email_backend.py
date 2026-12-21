import ssl

from django.conf import settings
from django.core.mail.backends.smtp import EmailBackend


class VerifyingSMTPEmailBackend(EmailBackend):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        if not settings.SMTP_SSL_VERIFY:
            self.ssl_context = ssl._create_unverified_context()
