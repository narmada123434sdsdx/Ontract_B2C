import logging

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal
from io import StringIO
from threading import Barrier, Event
from unittest.mock import patch
from uuid import uuid4

from django.core.management import call_command
from django.db import close_old_connections, connections
from django.test import TransactionTestCase, override_settings
from django.utils import timezone

from .exceptions import (
    RecordNotFound,
    PaymentConflictError,
    PaymentVerificationError,
    PaymentGatewayUnavailable,
)

from .models import (
    Booking,
    Customer,
    Payment,
    PaymentOrder,
    PaymentAttempt,
    PaymentWebhookEvent,
    OutboxEvent,
)

from .repositories import payment_repository

from .serializers import BookingSerializer

from .services import (
    payment_service,
    payment_webhook_service,
    payment_reconciliation_service,
)

from .test_payments import (
    RazorpayPaymentTests as ExistingPaymentTests,
)


logger = logging.getLogger(__name__)


# =========================================================
# SHARED PAYMENT TEST HELPERS
# =========================================================

class PaymentRecoveryTestHelpers:

    setUp = ExistingPaymentTests.setUp

    create_order = ExistingPaymentTests.create_order

    captured_payment = ExistingPaymentTests.captured_payment

    payment_signature = ExistingPaymentTests.payment_signature

    verify_payment = ExistingPaymentTests.verify_payment

    webhook_body = ExistingPaymentTests.webhook_body

    webhook_signature = ExistingPaymentTests.webhook_signature

    send_webhook = ExistingPaymentTests.send_webhook

    # =====================================================
    # CREATE STALE PAYMENT ORDER
    # =====================================================

    def create_stale_order(
        self,
        status=PaymentOrder.Status.UNKNOWN,
        gateway_order_id=None,
    ):

        order = PaymentOrder.objects.create(
            booking=self.booking,
            idempotency_key=uuid4(),
            gateway="RAZORPAY",
            gateway_mode="test",
            gateway_order_id=gateway_order_id,
            receipt=f"ON-{uuid4().hex}",
            amount_minor=50000,
            currency="INR",
            status=status,
        )

        stale_time = (
            timezone.now()
            - timedelta(minutes=15)
        )

        PaymentOrder.objects.filter(
            pk=order.pk
        ).update(
            created_at=stale_time,
            updated_at=stale_time,
        )

        order.refresh_from_db()

        return order

    # =====================================================
    # MOCK GATEWAY ORDER
    # =====================================================

    def gateway_order(self, order, **overrides):

        payload = {
            "id": self.gateway_order_id,
            "receipt": order.receipt,
            "amount": order.amount_minor,
            "currency": order.currency,
            "status": "created",
        }

        payload.update(overrides)

        return payload

    # =====================================================
    # ASSERT NO SUCCESSFUL PAYMENT
    # =====================================================

    def assert_unpaid(self):

        self.booking.refresh_from_db()

        self.assertEqual(
            self.booking.status,
            Booking.Status.SERVICE_COMPLETED,
        )

        self.assertFalse(
            Payment.objects.filter(
                booking=self.booking
            ).exists()
        )

        self.assertFalse(
            PaymentAttempt.objects.exists()
        )

        self.assertFalse(
            OutboxEvent.objects.exists()
        )

    # =====================================================
    # ASSERT EXACTLY ONE SUCCESSFUL PAYMENT
    # =====================================================

    def assert_single_payment(self):

        self.booking.refresh_from_db()

        self.assertEqual(
            self.booking.status,
            Booking.Status.PAID,
        )

        self.assertEqual(
            Payment.objects.count(),
            1,
        )

        self.assertEqual(
            PaymentAttempt.objects.count(),
            1,
        )

        self.assertEqual(
            OutboxEvent.objects.filter(
                event_type="payment.captured"
            ).count(),
            1,
        )

        order = PaymentOrder.objects.get(
            booking=self.booking
        )

        self.assertEqual(
            order.status,
            PaymentOrder.Status.PAID,
        )

    # =====================================================
    # CREATE FAILED WEBHOOK EVENT
    # =====================================================

    def create_failed_webhook(self):

        with self.assertRaises(
            PaymentGatewayUnavailable
        ):

            self.send_webhook()

        return PaymentWebhookEvent.objects.get()

    # =====================================================
    # THREAD DATABASE CONNECTION MANAGEMENT
    # =====================================================

    @staticmethod
    def execute_in_thread(callback):

        close_old_connections()

        try:

            return callback()

        finally:

            connections.close_all()


# =========================================================
# PAYMENT RECOVERY TESTS
# =========================================================

@override_settings(
    RAZORPAY_ENABLED=True,
    RAZORPAY_KEY_ID="rzp_test_mock_key",
    RAZORPAY_KEY_SECRET="mock_payment_secret",
    RAZORPAY_WEBHOOK_SECRET="mock_webhook_secret",
    PAYMENT_GATEWAY="razorpay",
    PAYMENT_MODE="test",
    PAYMENT_CURRENCY="INR",
    DEMO_PAYMENTS_ENABLED=False,
    LOGIN_OTP_ENABLED=False,
    LOGIN_EMAIL_ENABLED=False,
    EMAIL_BACKEND=(
        "django.core.mail.backends.locmem.EmailBackend"
    ),
)
class PaymentReconciliationTests(
    PaymentRecoveryTestHelpers,
    TransactionTestCase,
):

    # =====================================================
    # 01 — RECOVER UNKNOWN PAYMENT ORDER
    # =====================================================

    def test_recover_unknown_payment_order(self):

        order = self.create_stale_order()

        with patch(
            "marketplace.services.razorpay_service.list_orders",
            return_value=[
                self.gateway_order(order)
            ],
        ), patch(
            "marketplace.services.razorpay_service"
            ".fetch_order_payments",
            return_value=[],
        ):

            result = (
                payment_reconciliation_service
                .reconcile_payment_order(order.pk)
            )

        order.refresh_from_db()

        self.assertEqual(
            result["status"],
            "awaiting_capture",
        )

        self.assertEqual(
            order.gateway_order_id,
            self.gateway_order_id,
        )

        self.assertEqual(
            order.status,
            PaymentOrder.Status.CREATED,
        )

        self.assert_unpaid()

    # =====================================================
    # 02 — RECOVER STALE CREATING ORDER
    # =====================================================

    def test_recover_stale_creating_order(self):

        order = self.create_stale_order(
            status=PaymentOrder.Status.CREATING,
        )

        with patch(
            "marketplace.services.razorpay_service.list_orders",
            return_value=[
                self.gateway_order(order)
            ],
        ), patch(
            "marketplace.services.razorpay_service"
            ".fetch_order_payments",
            return_value=[],
        ):

            result = (
                payment_reconciliation_service
                .reconcile_payment_order(order.pk)
            )

        order.refresh_from_db()

        self.assertEqual(
            result["status"],
            "awaiting_capture",
        )

        self.assertEqual(
            order.status,
            PaymentOrder.Status.CREATED,
        )

        self.assertEqual(
            order.gateway_order_id,
            self.gateway_order_id,
        )

    # =====================================================
    # 03 — MISSING GATEWAY ORDER
    # =====================================================

    def test_missing_gateway_order_remains_unresolved(self):

        order = self.create_stale_order()

        with patch(
            "marketplace.services.razorpay_service.list_orders",
            return_value=[],
        ), patch(
            "marketplace.services.razorpay_service.create_order"
        ) as create_gateway_order:

            result = (
                payment_reconciliation_service
                .reconcile_payment_order(order.pk)
            )

        order.refresh_from_db()

        self.assertEqual(
            result["status"],
            "unresolved",
        )

        self.assertEqual(
            order.status,
            PaymentOrder.Status.UNKNOWN,
        )

        self.assertIsNone(
            order.gateway_order_id
        )

        create_gateway_order.assert_not_called()

        self.assert_unpaid()

    # =====================================================
    # 04 — DUPLICATE GATEWAY RECEIPT
    # =====================================================

    def test_duplicate_gateway_receipt_is_rejected(self):

        order = self.create_stale_order()

        gateway_orders = [
            self.gateway_order(order),
            self.gateway_order(
                order,
                id="order_Duplicate123",
            ),
        ]

        with patch(
            "marketplace.services.razorpay_service.list_orders",
            return_value=gateway_orders,
        ):

            with self.assertRaises(
                PaymentConflictError
            ):

                payment_reconciliation_service.reconcile_payment_order(
                    order.pk
                )

        order.refresh_from_db()

        self.assertIsNone(
            order.gateway_order_id
        )

        self.assert_unpaid()

    # =====================================================
    # 05 — GATEWAY AMOUNT MISMATCH
    # =====================================================

    def test_gateway_order_amount_mismatch(self):

        order = self.create_stale_order()

        with patch(
            "marketplace.services.razorpay_service.list_orders",
            return_value=[
                self.gateway_order(
                    order,
                    amount=100,
                )
            ],
        ):

            with self.assertRaises(
                PaymentVerificationError
            ):

                payment_reconciliation_service.reconcile_payment_order(
                    order.pk
                )

        order.refresh_from_db()

        self.assertIsNone(
            order.gateway_order_id
        )

        self.assert_unpaid()

    # =====================================================
    # 06 — GATEWAY CURRENCY MISMATCH
    # =====================================================

    def test_gateway_order_currency_mismatch(self):

        order = self.create_stale_order()

        with patch(
            "marketplace.services.razorpay_service.list_orders",
            return_value=[
                self.gateway_order(
                    order,
                    currency="USD",
                )
            ],
        ):

            with self.assertRaises(
                PaymentVerificationError
            ):

                payment_reconciliation_service.reconcile_payment_order(
                    order.pk
                )

        self.assert_unpaid()

    # =====================================================
    # 07 — AUTHORIZED PAYMENT IS NOT CAPTURED
    # =====================================================

    def test_reconciliation_does_not_record_authorized_payment(self):

        order = self.create_stale_order(
            status=PaymentOrder.Status.CREATED,
            gateway_order_id=self.gateway_order_id,
        )

        authorized_payment = self.captured_payment(
            status="authorized",
            captured=False,
        )

        with patch(
            "marketplace.services.razorpay_service.fetch_order",
            return_value=self.gateway_order(order),
        ), patch(
            "marketplace.services.razorpay_service"
            ".fetch_order_payments",
            return_value=[authorized_payment],
        ), patch(
            "marketplace.services.razorpay_service.fetch_payment"
        ) as fetch_payment:

            result = (
                payment_reconciliation_service
                .reconcile_payment_order(order.pk)
            )

        self.assertEqual(
            result["status"],
            "awaiting_capture",
        )

        fetch_payment.assert_not_called()

        self.assert_unpaid()

    # =====================================================
    # 08 — RECOVER CAPTURED PAYMENT
    # =====================================================

    def test_reconciliation_recovers_captured_payment(self):

        order = self.create_stale_order(
            status=PaymentOrder.Status.CREATED,
            gateway_order_id=self.gateway_order_id,
        )

        captured = self.captured_payment()

        with patch(
            "marketplace.services.razorpay_service.fetch_order",
            return_value=self.gateway_order(order),
        ), patch(
            "marketplace.services.razorpay_service"
            ".fetch_order_payments",
            return_value=[captured],
        ), patch(
            "marketplace.services.razorpay_service.fetch_payment",
            return_value=captured,
        ):

            result = (
                payment_reconciliation_service
                .reconcile_payment_order(order.pk)
            )

        self.assertEqual(
            result["status"],
            "payment_recovered",
        )

        self.assert_single_payment()

    # =====================================================
    # 09 — RECOVER UNKNOWN ORDER AND CAPTURED PAYMENT
    # =====================================================

    def test_recover_unknown_order_with_captured_payment(self):

        order = self.create_stale_order()

        captured = self.captured_payment()

        with patch(
            "marketplace.services.razorpay_service.list_orders",
            return_value=[
                self.gateway_order(order)
            ],
        ), patch(
            "marketplace.services.razorpay_service"
            ".fetch_order_payments",
            return_value=[captured],
        ), patch(
            "marketplace.services.razorpay_service.fetch_payment",
            return_value=captured,
        ):

            result = (
                payment_reconciliation_service
                .reconcile_payment_order(order.pk)
            )

        order.refresh_from_db()

        self.assertEqual(
            result["status"],
            "payment_recovered",
        )

        self.assertEqual(
            order.gateway_order_id,
            self.gateway_order_id,
        )

        self.assert_single_payment()

    # =====================================================
    # 10 — REPEATED RECONCILIATION IS IDEMPOTENT
    # =====================================================

    def test_repeated_reconciliation_does_not_duplicate_payment(self):

        self.create_order()

        self.verify_payment()

        order = PaymentOrder.objects.get(
            booking=self.booking
        )

        with patch(
            "marketplace.services.razorpay_service.fetch_order"
        ) as fetch_order, patch(
            "marketplace.services.razorpay_service"
            ".fetch_order_payments"
        ) as fetch_payments:

            result = (
                payment_reconciliation_service
                .reconcile_payment_order(order.pk)
            )

        self.assertEqual(
            result["status"],
            "already_paid",
        )

        fetch_order.assert_not_called()

        fetch_payments.assert_not_called()

        self.assert_single_payment()

    # =====================================================
    # 11 — MULTIPLE CAPTURED PAYMENTS
    # =====================================================

    def test_multiple_captured_payments_require_investigation(self):

        order = self.create_stale_order(
            status=PaymentOrder.Status.CREATED,
            gateway_order_id=self.gateway_order_id,
        )

        captured_payments = [
            self.captured_payment(),
            self.captured_payment(
                id="pay_Duplicate123"
            ),
        ]

        with patch(
            "marketplace.services.razorpay_service.fetch_order",
            return_value=self.gateway_order(order),
        ), patch(
            "marketplace.services.razorpay_service"
            ".fetch_order_payments",
            return_value=captured_payments,
        ):

            with self.assertRaises(
                PaymentConflictError
            ):

                payment_reconciliation_service.reconcile_payment_order(
                    order.pk
                )

        self.assert_unpaid()

    # =====================================================
    # 12 — RECENT ORDER MUST NOT BE RECONCILED
    # =====================================================

    def test_recent_payment_order_is_not_due(self):

        self.create_order()

        order = PaymentOrder.objects.get(
            booking=self.booking
        )

        with patch(
            "marketplace.services.razorpay_service.fetch_order"
        ) as fetch_order:

            result = (
                payment_reconciliation_service
                .reconcile_payment_order(order.pk)
            )

        self.assertEqual(
            result["status"],
            "not_due",
        )

        fetch_order.assert_not_called()

        self.assert_unpaid()

    # =====================================================
    # 13 — TEST AND LIVE MODE ISOLATION
    # =====================================================

    def test_reconciliation_excludes_other_gateway_mode(self):

        order = self.create_stale_order()

        with override_settings(
            PAYMENT_MODE="live"
        ):

            candidates = (
                payment_repository
                .payment_orders_for_reconciliation()
            )

            self.assertNotIn(
                order.pk,
                candidates,
            )

            with patch(
                "marketplace.services.razorpay_service.list_orders"
            ) as gateway:

                with self.assertRaises(
                    RecordNotFound
                ):

                    payment_reconciliation_service.reconcile_payment_order(
                        order.pk
                    )

            gateway.assert_not_called()

    # =====================================================
    # 14 — DISABLED GATEWAY PROTECTION
    # =====================================================

    @override_settings(
        RAZORPAY_ENABLED=False
    )
    def test_disabled_gateway_blocks_reconciliation(self):

        order = self.create_stale_order()

        with patch(
            "marketplace.services.razorpay_service.list_orders"
        ) as gateway:

            with self.assertRaises(
                PaymentGatewayUnavailable
            ):

                payment_reconciliation_service.reconcile_payment_order(
                    order.pk
                )

        gateway.assert_not_called()

    # =====================================================
    # 15 — WEBHOOK RETRY COOLDOWN
    # =====================================================

    def test_webhook_retry_excludes_future_events(self):

        event = self.create_failed_webhook()

        PaymentWebhookEvent.objects.filter(
            pk=event.pk
        ).update(
            next_attempt_at=(
                timezone.now()
                + timedelta(minutes=10)
            )
        )

        candidates = (
            payment_repository
            .webhook_events_for_retry()
        )

        self.assertNotIn(
            event.pk,
            candidates,
        )

    # =====================================================
    # 16 — WEBHOOK RETRY LIMIT
    # =====================================================

    def test_webhook_retry_excludes_exhausted_events(self):

        event = self.create_failed_webhook()

        PaymentWebhookEvent.objects.filter(
            pk=event.pk
        ).update(
            attempts=10,
            next_attempt_at=(
                timezone.now()
                - timedelta(minutes=10)
            ),
        )

        candidates = (
            payment_repository
            .webhook_events_for_retry(
                max_attempts=10
            )
        )

        self.assertNotIn(
            event.pk,
            candidates,
        )

    # =====================================================
    # 17 — RECOVER FAILED WEBHOOK USING COMMAND
    # =====================================================

    def test_webhook_retry_command_recovers_payment(self):

        event = self.create_failed_webhook()

        self.create_order()

        PaymentWebhookEvent.objects.filter(
            pk=event.pk
        ).update(
            next_attempt_at=(
                timezone.now()
                - timedelta(minutes=10)
            )
        )

        output = StringIO()

        call_command(
            "retry_payment_webhooks",
            stdout=output,
        )

        event.refresh_from_db()

        self.assertEqual(
            event.status,
            PaymentWebhookEvent.Status.PROCESSED,
        )

        self.assertIsNone(
            event.next_attempt_at
        )

        self.assertIn(
            "processed: 1",
            output.getvalue(),
        )

        self.assert_single_payment()

    # =====================================================
    # 18 — RECONCILIATION DRY RUN
    # =====================================================

    def test_reconciliation_dry_run_does_not_modify_data(self):

        order = self.create_stale_order()

        output = StringIO()

        with patch(
            "marketplace.services.razorpay_service.list_orders"
        ) as gateway:

            call_command(
                "reconcile_payments",
                "--dry-run",
                stdout=output,
            )

        order.refresh_from_db()

        self.assertIn(
            str(order.pk),
            output.getvalue(),
        )

        self.assertEqual(
            order.status,
            PaymentOrder.Status.UNKNOWN,
        )

        gateway.assert_not_called()

        self.assert_unpaid()

    # =====================================================
    # 19 — DEMO PAYMENT RECEIPT
    # =====================================================

    @override_settings(
        RAZORPAY_ENABLED=False,
        DEMO_PAYMENTS_ENABLED=True,
    )
    def test_demo_receipt_preserves_backward_compatibility(self):

        booking = payment_service.record_demo_payment(
            pk=self.booking.pk,
            customer=self.customer,
        )

        data = BookingSerializer(
            booking
        ).data

        receipt = data["receipt"]

        self.assertEqual(
            data["payment_status"],
            "DEMO_PAID",
        )

        self.assertEqual(
            receipt["mode"],
            "DEMO",
        )

        self.assertEqual(
            receipt["amount"],
            "500.00",
        )

        self.assertTrue(
            receipt["is_test_payment"]
        )

        self.assertIsNotNone(
            receipt["paid_at"]
        )

        self.assertIsNone(
            receipt["gateway_payment_id"]
        )

    # =====================================================
    # 20 — RAZORPAY TEST PAYMENT RECEIPT
    # =====================================================

    def test_razorpay_test_receipt(self):

        self.create_order()

        booking = self.verify_payment()

        data = BookingSerializer(
            booking
        ).data

        receipt = data["receipt"]

        self.assertEqual(
            data["payment_status"],
            "TEST_PAID",
        )

        self.assertEqual(
            receipt["mode"],
            "RAZORPAY",
        )

        self.assertEqual(
            receipt["gateway_mode"],
            "test",
        )

        self.assertEqual(
            receipt["gateway_payment_id"],
            self.gateway_payment_id,
        )

        self.assertEqual(
            receipt["currency"],
            "INR",
        )

        self.assertEqual(
            receipt["amount"],
            "500.00",
        )

        self.assertTrue(
            receipt["is_test_payment"]
        )

        self.assertIsNotNone(
            receipt["recorded_at"]
        )

    # =====================================================
    # 21 — RAZORPAY LIVE PAYMENT RECEIPT
    # =====================================================

    @override_settings(
        PAYMENT_MODE="live",
        RAZORPAY_KEY_ID="rzp_live_mock_key",
    )
    def test_razorpay_live_receipt(self):

        self.create_order()

        booking = self.verify_payment()

        data = BookingSerializer(
            booking
        ).data

        receipt = data["receipt"]

        self.assertEqual(
            data["payment_status"],
            "PAID",
        )

        self.assertEqual(
            receipt["gateway_mode"],
            "live",
        )

        self.assertFalse(
            receipt["is_test_payment"]
        )

        self.assertEqual(
            receipt["gateway_payment_id"],
            self.gateway_payment_id,
        )

    # =====================================================
    # 22 — UNPAID BOOKING HAS NO RECEIPT
    # =====================================================

    def test_unpaid_booking_has_no_receipt(self):

        data = BookingSerializer(
            self.booking
        ).data

        self.assertEqual(
            data["payment_status"],
            "UNPAID",
        )

        self.assertIsNone(
            data["receipt"]
        )

    # =====================================================
    # 23 — CONCURRENT PAYMENT ORDER CREATION
    # =====================================================

    def test_concurrent_payment_order_creation(self):

        gateway_entered = Event()

        release_gateway = Event()

        booking_id = self.booking.pk

        customer_id = self.customer.pk

        first_key = uuid4()

        second_key = uuid4()

        def gateway_response(**kwargs):

            gateway_entered.set()

            if not release_gateway.wait(timeout=15):

                raise TimeoutError(
                    "Test gateway synchronization timed out."
                )

            return {
                "id": self.gateway_order_id,
                "receipt": kwargs["receipt"],
                "amount": kwargs["amount_minor"],
                "currency": "INR",
                "status": "created",
            }

        def create_payment(key):

            customer = Customer.objects.get(
                pk=customer_id
            )

            return payment_service.create_payment_order(
                pk=booking_id,
                customer=customer,
                idempotency_key=key,
            )

        with patch(
            "marketplace.services.razorpay_service.create_order",
            side_effect=gateway_response,
        ) as gateway:

            with ThreadPoolExecutor(
                max_workers=2
            ) as executor:

                first = executor.submit(
                    self.execute_in_thread,
                    lambda: create_payment(first_key),
                )

                try:

                    self.assertTrue(
                        gateway_entered.wait(timeout=10)
                    )

                    second = executor.submit(
                        self.execute_in_thread,
                        lambda: create_payment(second_key),
                    )

                    with self.assertRaises(
                        PaymentConflictError
                    ):

                        second.result(timeout=10)

                finally:

                    release_gateway.set()

                result = first.result(timeout=15)

        self.assertEqual(
            result["gateway_order_id"],
            self.gateway_order_id,
        )

        gateway.assert_called_once()

        self.assertEqual(
            PaymentOrder.objects.count(),
            1,
        )

        order = PaymentOrder.objects.get(
            booking=self.booking
        )

        self.assertEqual(
            order.status,
            PaymentOrder.Status.CREATED,
        )

        self.assert_unpaid()

    # =====================================================
    # 24 — CONCURRENT PAYMENT VERIFICATION
    # =====================================================

    def test_concurrent_payment_verification(self):

        self.create_order()

        barrier = Barrier(2)

        booking_id = self.booking.pk

        customer_id = self.customer.pk

        signature = self.payment_signature()

        captured = self.captured_payment()

        def fetch_payment(gateway_payment_id):

            barrier.wait(timeout=10)

            return dict(captured)

        def verify():

            customer = Customer.objects.get(
                pk=customer_id
            )

            booking = payment_service.verify_customer_payment(
                pk=booking_id,
                customer=customer,
                gateway_order_id=self.gateway_order_id,
                gateway_payment_id=self.gateway_payment_id,
                signature=signature,
            )

            return booking.status

        with patch(
            "marketplace.services.razorpay_service.fetch_payment",
            side_effect=fetch_payment,
        ):

            with ThreadPoolExecutor(
                max_workers=2
            ) as executor:

                first = executor.submit(
                    self.execute_in_thread,
                    verify,
                )

                second = executor.submit(
                    self.execute_in_thread,
                    verify,
                )

                first_status = first.result(
                    timeout=20
                )

                second_status = second.result(
                    timeout=20
                )

        self.assertEqual(
            first_status,
            Booking.Status.PAID,
        )

        self.assertEqual(
            second_status,
            Booking.Status.PAID,
        )

        self.assert_single_payment()

    # =====================================================
    # 25 — CONCURRENT WEBHOOK AND CUSTOMER VERIFICATION
    # =====================================================

    def test_concurrent_webhook_and_customer_verification(self):

        self.create_order()

        barrier = Barrier(2)

        booking_id = self.booking.pk

        customer_id = self.customer.pk

        signature = self.payment_signature()

        captured = self.captured_payment()

        raw_body = self.webhook_body()

        webhook_signature = self.webhook_signature(
            raw_body
        )

        def fetch_payment(gateway_payment_id):

            barrier.wait(timeout=10)

            return dict(captured)

        def verify():

            customer = Customer.objects.get(
                pk=customer_id
            )

            booking = payment_service.verify_customer_payment(
                pk=booking_id,
                customer=customer,
                gateway_order_id=self.gateway_order_id,
                gateway_payment_id=self.gateway_payment_id,
                signature=signature,
            )

            return booking.status

        def process_webhook():

            barrier.wait(timeout=10)

            return payment_webhook_service.receive_webhook(
                raw_body=raw_body,
                signature=webhook_signature,
                event_id="event_Concurrent123",
            )

        with patch(
            "marketplace.services.razorpay_service.fetch_payment",
            side_effect=fetch_payment,
        ):

            with ThreadPoolExecutor(
                max_workers=2
            ) as executor:

                verification = executor.submit(
                    self.execute_in_thread,
                    verify,
                )

                webhook = executor.submit(
                    self.execute_in_thread,
                    process_webhook,
                )

                verification_status = verification.result(
                    timeout=20
                )

                webhook_result = webhook.result(
                    timeout=20
                )

        self.assertEqual(
            verification_status,
            Booking.Status.PAID,
        )

        self.assertEqual(
            webhook_result["status"],
            "processed",
        )

        self.assertEqual(
            PaymentWebhookEvent.objects.filter(
                status=PaymentWebhookEvent.Status.PROCESSED
            ).count(),
            1,
        )

        self.assert_single_payment()


# Prevent unittest discovery from collecting the imported
# existing payment test class a second time in this module.

del ExistingPaymentTests