import sys

from django.core.management.base import BaseCommand

from marketplace.services.otp_service import purge_expired_challenges


class Command(BaseCommand):
    help = "Delete expired OTP challenges from the database."

    def handle(self, *args, **options):
        deleted = purge_expired_challenges()
        # Windows Task Scheduler can run pythonw without a console.
        if sys.stdout is None or not options["verbosity"]:
            return
        self.stdout.write(
            self.style.SUCCESS(f"Deleted {deleted} expired OTP challenge(s).")
        )
