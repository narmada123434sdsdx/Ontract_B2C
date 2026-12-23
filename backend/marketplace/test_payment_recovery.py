
from datetime import time, timedelta
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.test import TransactionTestCase, override_settings
from django.utils import timezone

from .exceptions import (
    RecordNotFound,
    PaymentGatewayTimeout,
    PaymentGatewayUnavailable,
)

from .models import (
    Booking,
    Category,
    Service,
    Customer,
    Contractor,
    Payment,
    PaymentOrder,
    PaymentAttempt,
    OutboxEvent,
)

from .services import (
    payment_service,
    payment_recovery_service,
    razorpay_service,
)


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
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
)
class PaymentRecoveryTests(TransactionTestCase):

    # =====================================================
    # TEST FIXTURES
    # =====================================================

    def setUp(self):

        User = get_user_model()

        customer_user = User.objects.create_user(
            username="recovery-customer",
            email="recovery-customer@example.com",
        )

        self.customer = Customer.objects.create(
            user=customer_user,
            full_name="Recovery Customer",
            email=customer_user.email,
        )

        other_user = User.objects.create_user(
            username="other-recovery-customer",
            email="other-recovery@example.com",
        )

        self.other_customer = Customer.objects.create(
            user=other_user,
            full_name="Other Customer",
            email=other_user.email,
        )

        contractor_user = User.objects.create_user(
            username="recovery-contractor",
            email="recovery-contractor@example.com",
        )

        category = Category.objects.create(
            name="Recovery Test Cleaning",
            icon="clean",
        )

        self.contractor = Contractor.objects.create(
            user=contractor_user,
            category=category,
            phone="9876543210",
        )

        self.service = Service.objects.create(
            category=category,
            name="Recovery Test Service",
            price=Decimal("500.00"),
            description="Payment recovery testing",
            commission_percent=Decimal("20.00"),
        )

        self.booking = Booking.objects.create(
            customer=self.customer,
            contractor=self.contractor,
            service=self.service,
            price=Decimal("500.00"),
            commission_percent=Decimal("20.00"),
            commission_amount=Decimal("100.00"),
            provider_amount=Decimal("400.00"),
            scheduled_date=(
                timezone.localdate()
                + timedelta(days=1)
            ),
            scheduled_time=time(10),
            address="Recovery Test Address",
            phone="9876543210",
            status=Booking.Status.SERVICE_COMPLETED,
        )

        self.gateway_order_id = "order_Recovery123"
        self.gateway_payment_id = "pay_Recovery123"
        self.idempotency_key = uuid4()

        # Prevent unexpected external gateway calls.
        for method in (
            "create_order",
            "fetch_order",
            "fetch_order_payments",
            "fetch_payment",
        ):
            guard = patch.object(
                razorpay_service,
                method,
                side_effect=AssertionError(
                    f"Unexpected gateway call: {method}"
                ),
            )

            guard.start()
            self.addCleanup(guard.stop)

    # =====================================================
    # TEST HELPERS
    # =====================================================

    def create_order(self):

        def gateway_response(**kwargs):

            return {
                "id": self.gateway_order_id,
                "amount": kwargs["amount_minor"],
                "currency": "INR",
                "receipt": kwargs["receipt"],
                "status": "created",
            }

        with patch.object(
            razorpay_service,
            "create_order",
            side_effect=gateway_response,
        ) as gateway:

            payment_service.create_payment_order(
                pk=self.booking.pk,
                customer=self.customer,
                idempotency_key=self.idempotency_key,
            )

        gateway.assert_called_once()

        return PaymentOrder.objects.get(
            booking=self.booking
        )

    def gateway_order(self, **overrides):

        order = PaymentOrder.objects.get(
            booking=self.booking
        )

        payload = {
            "id": order.gateway_order_id,
            "amount": order.amount_minor,
            "currency": order.currency,
            "receipt": order.receipt,
            "status": "created",
            "amount_paid": 0,
            "amount_due": order.amount_minor,
            "attempts": 0,
        }

        payload.update(overrides)

        return payload

    def gateway_payment(self, **overrides):

        payload = {
            "id": self.gateway_payment_id,
            "order_id": self.gateway_order_id,
            "amount": 50000,
            "currency": "INR",
            "status": "captured",
            "captured": True,
            "method": "netbanking",
            "amount_refunded": 0,
        }

        payload.update(overrides)

        return payload

    def recover(
        self,
        *,
        gateway_order=None,
        payments=None,
        latest_payment=None,
    ):

        if gateway_order is None:
            gateway_order = self.gateway_order()

        if payments is None:
            payments = []

        with (
            patch.object(
                razorpay_service,
                "fetch_order",
                return_value=gateway_order,
            ) as fetch_order,

            patch.object(
                razorpay_service,
                "fetch_order_payments",
                return_value=payments,
            ) as fetch_payments,

            patch.object(
                razorpay_service,
                "fetch_payment",
                return_value=latest_payment,
            ) as fetch_payment,
        ):

            result = (
                payment_recovery_service
                .recover_customer_payment(
                    pk=self.booking.pk,
                    customer=self.customer,
                )
            )

        fetch_order.assert_called_once_with(
            self.gateway_order_id
        )

        if result["status"] in (
            "PAID",
            "RETRY_ALLOWED",
            "PROCESSING",
        ):
            fetch_payments.assert_called_once_with(
                self.gateway_order_id
            )

        if latest_payment is not None:

            fetch_payment.assert_called_once_with(
                latest_payment["id"]
            )

        else:

            fetch_payment.assert_not_called()

        return result

    def assert_recovery_status(
        self,
        result,
        expected_status,
    ):

        self.assertEqual(
            result["booking_id"],
            self.booking.pk,
        )

        self.assertEqual(
            result["status"],
            expected_status,
        )

        self.assertEqual(
            result["retry_allowed"],
            expected_status == "RETRY_ALLOWED",
        )

        self.assertTrue(result["message"])

    def assert_unpaid(self):

        self.booking.refresh_from_db()

        self.assertEqual(
            self.booking.status,
            Booking.Status.SERVICE_COMPLETED,
        )

        self.assertFalse(
            Payment.objects.exists()
        )

        self.assertFalse(
            PaymentAttempt.objects.exists()
        )

        self.assertFalse(
            OutboxEvent.objects.exists()
        )

    def assert_paid_once(self):

        self.booking.refresh_from_db()

        self.assertEqual(
            self.booking.status,
            Booking.Status.PAID,
        )

        self.assertEqual(
            PaymentOrder.objects.count(),
            1,
        )

        order = PaymentOrder.objects.get(
            booking=self.booking
        )

        self.assertEqual(
            order.status,
            PaymentOrder.Status.PAID,
        )

        self.assertEqual(
            Payment.objects.count(),
            1,
        )

        payment = Payment.objects.get(
            booking=self.booking
        )

        self.assertEqual(
            payment.amount,
            Decimal("500.00"),
        )

        self.assertEqual(
            payment.mode,
            "RAZORPAY",
        )

        self.assertEqual(
            payment.gateway_mode,
            "test",
        )

        self.assertEqual(
            PaymentAttempt.objects.count(),
            1,
        )

        attempt = PaymentAttempt.objects.get(
            gateway_payment_id=self.gateway_payment_id
        )

        self.assertEqual(
            attempt.status,
            PaymentAttempt.Status.CAPTURED,
        )

        self.assertEqual(
            attempt.amount_minor,
            50000,
        )

        self.assertEqual(
            attempt.method,
            "netbanking",
        )

        self.assertEqual(
            OutboxEvent.objects.count(),
            1,
        )

        event = OutboxEvent.objects.get(
            event_type="payment.captured"
        )

        self.assertEqual(
            event.status,
            OutboxEvent.Status.PENDING,
        )

        self.assertEqual(
            event.payload["booking_id"],
            self.booking.pk,
        )

        self.assertEqual(
            event.payload["amount_minor"],
            50000,
        )

    # =====================================================
    # RETRY ELIGIBILITY TESTS
    # =====================================================

    def test_cancelled_checkout_allows_retry(self):

        self.create_order()

        result = self.recover()

        self.assert_recovery_status(
            result,
            "RETRY_ALLOWED",
        )

        self.assert_unpaid()

        self.assertEqual(
            PaymentOrder.objects.count(),
            1,
        )

    def test_failed_payment_allows_retry(self):

        self.create_order()

        failed_payment = self.gateway_payment(
            status="failed",
            captured=False,
        )

        result = self.recover(
            gateway_order=self.gateway_order(
                status="attempted",
                attempts=1,
            ),
            payments=[failed_payment],
        )

        self.assert_recovery_status(
            result,
            "RETRY_ALLOWED",
        )

        self.assert_unpaid()

    # =====================================================
    # PROCESSING PAYMENT TESTS
    # =====================================================

    def test_authorized_payment_blocks_retry(self):

        self.create_order()

        result = self.recover(
            gateway_order=self.gateway_order(
                status="attempted",
                attempts=1,
            ),
            payments=[
                self.gateway_payment(
                    status="authorized",
                    captured=False,
                )
            ],
        )

        self.assert_recovery_status(
            result,
            "PROCESSING",
        )

        self.assert_unpaid()

    def test_created_payment_blocks_retry(self):

        self.create_order()

        result = self.recover(
            gateway_order=self.gateway_order(
                status="attempted",
                attempts=1,
            ),
            payments=[
                self.gateway_payment(
                    status="created",
                    captured=False,
                )
            ],
        )

        self.assert_recovery_status(
            result,
            "PROCESSING",
        )

        self.assert_unpaid()

    # =====================================================
    # CAPTURED PAYMENT RECOVERY TESTS
    # =====================================================

    def test_captured_payment_is_recovered(self):

        self.create_order()

        captured = self.gateway_payment()

        result = self.recover(
            gateway_order=self.gateway_order(
                status="paid",
                amount_paid=50000,
                amount_due=0,
                attempts=1,
            ),
            payments=[captured],
            latest_payment=captured,
        )

        self.assert_recovery_status(
            result,
            "PAID",
        )

        self.assert_paid_once()

    def test_failed_then_captured_payment_is_recovered(self):

        self.create_order()

        failed = self.gateway_payment(
            id="pay_Failed123",
            status="failed",
            captured=False,
        )

        captured = self.gateway_payment()

        result = self.recover(
            gateway_order=self.gateway_order(
                status="paid",
                amount_paid=50000,
                amount_due=0,
                attempts=2,
            ),
            payments=[failed, captured],
            latest_payment=captured,
        )

        self.assert_recovery_status(
            result,
            "PAID",
        )

        self.assert_paid_once()

    def test_repeated_recovery_does_not_duplicate_payment(self):

        self.create_order()

        captured = self.gateway_payment()

        first = self.recover(
            gateway_order=self.gateway_order(
                status="paid",
                amount_paid=50000,
                amount_due=0,
                attempts=1,
            ),
            payments=[captured],
            latest_payment=captured,
        )

        second = (
            payment_recovery_service
            .recover_customer_payment(
                pk=self.booking.pk,
                customer=self.customer,
            )
        )

        self.assert_recovery_status(
            first,
            "PAID",
        )

        self.assert_recovery_status(
            second,
            "PAID",
        )

        self.assert_paid_once()

    def test_existing_local_payment_returns_paid(self):

        self.create_order()

        captured = self.gateway_payment()

        payment_service._record_captured_payment(
            booking_id=self.booking.pk,
            payment_order_id=PaymentOrder.objects.get(
                booking=self.booking
            ).pk,
            gateway_payment=captured,
        )

        result = (
            payment_recovery_service
            .recover_customer_payment(
                pk=self.booking.pk,
                customer=self.customer,
            )
        )

        self.assert_recovery_status(
            result,
            "PAID",
        )

        self.assert_paid_once()

    # =====================================================
    # GATEWAY FAILURE TESTS
    # =====================================================

    def test_gateway_timeout_blocks_retry(self):

        self.create_order()

        with patch.object(
            razorpay_service,
            "fetch_order",
            side_effect=PaymentGatewayTimeout(
                "Simulated gateway timeout."
            ),
        ):

            result = (
                payment_recovery_service
                .recover_customer_payment(
                    pk=self.booking.pk,
                    customer=self.customer,
                )
            )

        self.assert_recovery_status(
            result,
            "PROCESSING",
        )

        self.assert_unpaid()

    # =====================================================
    # GATEWAY DATA VALIDATION TESTS
    # =====================================================

    def test_gateway_order_amount_mismatch(self):

        self.create_order()

        result = self.recover(
            gateway_order=self.gateway_order(
                amount=100,
            ),
        )

        self.assert_recovery_status(
            result,
            "REVIEW_REQUIRED",
        )

        self.assert_unpaid()

    def test_gateway_payment_amount_mismatch(self):

        self.create_order()

        result = self.recover(
            gateway_order=self.gateway_order(
                status="attempted",
                attempts=1,
            ),
            payments=[
                self.gateway_payment(
                    amount=100,
                )
            ],
        )

        self.assert_recovery_status(
            result,
            "REVIEW_REQUIRED",
        )

        self.assert_unpaid()

    def test_gateway_payment_currency_mismatch(self):

        self.create_order()

        result = self.recover(
            gateway_order=self.gateway_order(
                status="attempted",
                attempts=1,
            ),
            payments=[
                self.gateway_payment(
                    currency="USD",
                )
            ],
        )

        self.assert_recovery_status(
            result,
            "REVIEW_REQUIRED",
        )

        self.assert_unpaid()

    def test_gateway_payment_order_mismatch(self):

        self.create_order()

        result = self.recover(
            gateway_order=self.gateway_order(
                status="attempted",
                attempts=1,
            ),
            payments=[
                self.gateway_payment(
                    order_id="order_Wrong123",
                )
            ],
        )

        self.assert_recovery_status(
            result,
            "REVIEW_REQUIRED",
        )

        self.assert_unpaid()

    def test_multiple_captured_payments_require_review(self):

        self.create_order()

        result = self.recover(
            gateway_order=self.gateway_order(
                status="paid",
                amount_paid=50000,
                amount_due=0,
                attempts=2,
            ),
            payments=[
                self.gateway_payment(),
                self.gateway_payment(
                    id="pay_Second123",
                ),
            ],
        )

        self.assert_recovery_status(
            result,
            "REVIEW_REQUIRED",
        )

        self.assert_unpaid()

    def test_paid_gateway_without_capture_blocks_retry(self):

        self.create_order()

        result = self.recover(
            gateway_order=self.gateway_order(
                status="paid",
                amount_paid=50000,
                amount_due=0,
                attempts=1,
            ),
            payments=[],
        )

        self.assert_recovery_status(
            result,
            "PROCESSING",
        )

        self.assert_unpaid()

    def test_inconsistent_attempt_count_requires_review(self):

        self.create_order()

        result = self.recover(
            gateway_order=self.gateway_order(
                status="attempted",
                attempts=2,
            ),
            payments=[],
        )

        self.assert_recovery_status(
            result,
            "REVIEW_REQUIRED",
        )

        self.assert_unpaid()

    # =====================================================
    # OWNERSHIP AND LOCAL STATE TESTS
    # =====================================================

    def test_other_customer_cannot_recover_payment(self):

        self.create_order()

        with self.assertRaises(RecordNotFound):

            payment_recovery_service.recover_customer_payment(
                pk=self.booking.pk,
                customer=self.other_customer,
            )

        self.assert_unpaid()

    def test_missing_active_order_requires_review(self):

        result = (
            payment_recovery_service
            .recover_customer_payment(
                pk=self.booking.pk,
                customer=self.customer,
            )
        )

        self.assert_recovery_status(
            result,
            "REVIEW_REQUIRED",
        )

        self.assert_unpaid()

    def test_unknown_payment_order_blocks_retry(self):

        order = self.create_order()

        order.status = PaymentOrder.Status.UNKNOWN

        order.save(
            update_fields=["status"]
        )

        result = (
            payment_recovery_service
            .recover_customer_payment(
                pk=self.booking.pk,
                customer=self.customer,
            )
        )

        self.assert_recovery_status(
            result,
            "PROCESSING",
        )

        self.assert_unpaid()

    @override_settings(RAZORPAY_ENABLED=False)
    def test_disabled_gateway_rejects_recovery(self):

        with self.assertRaises(
            PaymentGatewayUnavailable
        ):

            payment_recovery_service.recover_customer_payment(
                pk=self.booking.pk,
                customer=self.customer,
            )

        self.assert_unpaid()
