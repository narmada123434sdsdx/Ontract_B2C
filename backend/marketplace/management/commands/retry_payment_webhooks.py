import logging

from collections import Counter

from django.conf import settings

from django.core.management.base import (
    BaseCommand,
    CommandError,
)

from marketplace.repositories import (
    payment_repository,
)

from marketplace.services import (
    payment_webhook_service,
)


logger = logging.getLogger(__name__)


class Command(BaseCommand):

    help = (
        "Retry pending and failed Razorpay webhook events."
    )

    def add_arguments(self, parser):

        parser.add_argument(
            "--limit",
            type=int,
            default=100,
        )

        parser.add_argument(
            "--max-attempts",
            type=int,
            default=10,
        )

        parser.add_argument(
            "--dry-run",
            action="store_true",
        )

    def handle(self, *args, **options):

        limit = options["limit"]

        max_attempts = options["max_attempts"]

        dry_run = options["dry_run"]

        if not 1 <= limit <= 1000:

            raise CommandError(
                "Limit must be between 1 and 1000."
            )

        if not 1 <= max_attempts <= 100:

            raise CommandError(
                "Max attempts must be between 1 and 100."
            )

        if not dry_run and not settings.RAZORPAY_ENABLED:

            raise CommandError(
                "Razorpay integration is disabled."
            )

        event_ids = (
            payment_repository.webhook_events_for_retry(
                limit=limit,
                max_attempts=max_attempts,
            )
        )

        self.stdout.write(
            f"Gateway mode: {settings.PAYMENT_MODE}"
        )

        self.stdout.write(
            f"Selected webhook events: {len(event_ids)}"
        )

        if dry_run:

            for event_id in event_ids:

                self.stdout.write(
                    f"Candidate: {event_id}"
                )

            self.stdout.write(
                self.style.SUCCESS(
                    "Dry run completed. "
                    "No webhook events were modified."
                )
            )

            return

        results = Counter()

        for event_id in event_ids:

            try:

                result = (
                    payment_webhook_service
                    .process_webhook_event(
                        event_id
                    )
                )

                status = result["status"]

                results[status] += 1

                self.stdout.write(
                    f"Webhook {event_id}: {status}"
                )

            except Exception as error:

                results["failed"] += 1

                logger.error(
                    "Webhook retry failed "
                    "event_pk=%s error_type=%s",
                    event_id,
                    type(error).__name__,
                )

                self.stderr.write(
                    f"Webhook {event_id}: "
                    f"{type(error).__name__}"
                )

        self.stdout.write(
            "\nWebhook retry summary:"
        )

        for status, count in sorted(results.items()):

            self.stdout.write(
                f"{status}: {count}"
            )

        if results["failed"]:

            raise CommandError(
                "Some webhook events remain unresolved."
            )

        self.stdout.write(
            self.style.SUCCESS(
                "Webhook retry completed."
            )
        )