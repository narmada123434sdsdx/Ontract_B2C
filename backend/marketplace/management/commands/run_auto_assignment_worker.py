import logging
import time

from django.conf import settings
from django.db import close_old_connections
from django.core.management.base import BaseCommand, CommandError

from marketplace.services.auto_assignment_service import (
    process_expired_offers,
    record_worker_heartbeat,
)

logger = logging.getLogger(__name__)


class Command(BaseCommand):
    help = "Process expired automatic contractor assignment offers."

    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true")
        parser.add_argument("--limit", type=int, default=100)

    def handle(self, *args, **options):
        limit = options["limit"]
        if not 1 <= limit <= 1000:
            raise CommandError("Limit must be between 1 and 1000.")

        poll_seconds = settings.AUTO_ASSIGN_WORKER_POLL_SECONDS
        self.stdout.write(
            f"Automatic assignment worker started (polling every {poll_seconds}s)."
        )

        while True:
            close_old_connections()
            try:
                record_worker_heartbeat()
                processed = process_expired_offers(limit=limit)
                if options["verbosity"] > 1 and processed:
                    self.stdout.write(
                        f"Processed {processed} expired contractor offer(s)."
                    )
            except Exception:
                logger.exception("Automatic assignment worker cycle failed")
                if options["once"]:
                    raise CommandError("Automatic assignment processing failed.")
            finally:
                close_old_connections()

            if options["once"]:
                return
            time.sleep(poll_seconds)
