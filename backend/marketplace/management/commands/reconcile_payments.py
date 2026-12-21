import logging

from collections import Counter
from uuid import UUID

from django.conf import settings

from django.core.management.base import (
    BaseCommand,
    CommandError,
)

from marketplace.repositories import (
    payment_repository,
)

from marketplace.services import (
    payment_reconciliation_service,
)


logger = logging.getLogger(__name__)


class Command(BaseCommand):

    help = (
        "Reconcile uncertain Razorpay payment orders."
    )

    def add_arguments(self, parser):

        parser.add_argument(
            "--limit",
            type=int,
            default=100,
        )

        parser.add_argument(
            "--order-id",
            type=UUID,
            default=None,
        )

        parser.add_argument(
            "--dry-run",
            action="store_true",
        )

    def handle(self, *args, **options):

        limit = options["limit"]

        order_id = options["order_id"]

        dry_run = options["dry_run"]

        if not 1 <= limit <= 1000:

            raise CommandError(
                "Limit must be between 1 and 1000."
            )

        if not dry_run and not settings.RAZORPAY_ENABLED:

            raise CommandError(
                "Razorpay integration is disabled."
            )

        if order_id:

            order = (
                payment_repository
                .payment_order_for_reconciliation(
                    order_id
                )
            )

            if order is None:

                raise CommandError(
                    "Payment order not found for current mode."
                )

            order_ids = [order.pk]

        else:

            order_ids = (
                payment_repository
                .payment_orders_for_reconciliation(
                    limit=limit,
                )
            )

        self.stdout.write(
            f"Gateway mode: {settings.PAYMENT_MODE}"
        )

        self.stdout.write(
            f"Selected payment orders: {len(order_ids)}"
        )

        if dry_run:

            for current_order_id in order_ids:

                self.stdout.write(
                    f"Candidate: {current_order_id}"
                )

            self.stdout.write(
                self.style.SUCCESS(
                    "Dry run completed. No gateway calls "
                    "or database changes were performed."
                )
            )

            return

        results = Counter()

        for current_order_id in order_ids:

            try:

                result = (
                    payment_reconciliation_service
                    .reconcile_payment_order(
                        current_order_id
                    )
                )

                status = result["status"]

                results[status] += 1

                self.stdout.write(
                    f"{current_order_id}: {status}"
                )

            except Exception as error:

                results["failed"] += 1

                logger.error(
                    "Payment reconciliation failed "
                    "payment_order_id=%s error_type=%s",
                    current_order_id,
                    type(error).__name__,
                )

                self.stderr.write(
                    f"{current_order_id}: "
                    f"{type(error).__name__}"
                )

        self.stdout.write(
            "\nReconciliation summary:"
        )

        for status, count in sorted(results.items()):

            self.stdout.write(
                f"{status}: {count}"
            )

        if results["failed"]:

            raise CommandError(
                "Some payment orders require investigation."
            )

        self.stdout.write(
            self.style.SUCCESS(
                "Reconciliation completed."
            )
        )