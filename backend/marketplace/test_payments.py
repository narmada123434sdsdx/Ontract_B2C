import hashlib
import hmac
import json

from datetime import time, timedelta
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.test import TransactionTestCase, override_settings
from django.utils import timezone

from .exceptions import (
    RecordNotFound,
    WorkflowError,
    PaymentConflictError,
    PaymentVerificationError,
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
    PaymentWebhookEvent,
    OutboxEvent,
)

from .services import (
    payment_service,
    payment_webhook_service,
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
class RazorpayPaymentTests(TransactionTestCase):

    def setUp(self):

        User = get_user_model()

        customer_user = User.objects.create_user(
            username="payment-customer",
            email="payment-customer@example.com",
        )

        self.customer = Customer.objects.create(
            user=customer_user,
            full_name="Payment Customer",
            email=customer_user.email,
        )

        other_user = User.objects.create_user(
            username="other-payment-customer",
            email="other-payment@example.com",
        )

        self.other_customer = Customer.objects.create(
            user=other_user,
            full_name="Other Customer",
            email=other_user.email,
        )

        contractor_user = User.objects.create_user(
            username="payment-contractor",
            email="payment-contractor@example.com",
        )

        category = Category.objects.create(
            name="Payment Test Cleaning",
            icon="clean",
        )

        self.contractor = Contractor.objects.create(
            user=contractor_user,
            category=category,
            phone="9876543210",
        )

        self.service = Service.objects.create(
            category=category,
            name="Payment Test Service",
            price=Decimal("500.00"),
            description="Automated payment testing",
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
            address="House 12, Hyderabad",
            phone="9876543210",
            status=Booking.Status.SERVICE_COMPLETED,
        )

        self.gateway_order_id = "order_Test123456"
        self.gateway_payment_id = "pay_Test123456"

        self.idempotency_key = uuid4()

    # =====================================================
    # TEST HELPERS
    # =====================================================

    def create_order(self, idempotency_key=None):

        key = idempotency_key or self.idempotency_key

        def gateway_response(**kwargs):

            return {
                "id": self.gateway_order_id,
                "amount": kwargs["amount_minor"],
                "currency": "INR",
                "receipt": kwargs["receipt"],
                "status": "created",
            }

        def gateway_order_response(gateway_order_id):

            order = PaymentOrder.objects.get(
                gateway_order_id=gateway_order_id
            )

            return {
                "id": order.gateway_order_id,
                "amount": order.amount_minor,
                "currency": order.currency,
                "receipt": order.receipt,
                "status": "created",
                "amount_paid": 0,
                "amount_due": order.amount_minor,
                "attempts": 0,
            }

        with (
            patch(
                "marketplace.services.razorpay_service.create_order",
                side_effect=gateway_response,
            ) as gateway,

            patch(
                "marketplace.services.razorpay_service.fetch_order",
                side_effect=gateway_order_response,
            ),

            patch(
                "marketplace.services.razorpay_service.fetch_order_payments",
                return_value=[],
            ),
        ):

            result = payment_service.create_payment_order(
                pk=self.booking.pk,
                customer=self.customer,
                idempotency_key=key,
            )

        return result, gateway



    def captured_payment(self, **overrides):

        payload = {
            "id": self.gateway_payment_id,
            "order_id": self.gateway_order_id,
            "amount": 50000,
            "currency": "INR",
            "status": "captured",
            "captured": True,
            "method": "upi",
            "amount_refunded": 0,
        }

        payload.update(overrides)

        return payload

    def payment_signature(self):

        message = (
            f"{self.gateway_order_id}|"
            f"{self.gateway_payment_id}"
        ).encode("utf-8")

        return hmac.new(
            b"mock_payment_secret",
            message,
            hashlib.sha256,
        ).hexdigest()

    def verify_payment(self, payload=None, signature=None):

        if payload is None:
            payload = self.captured_payment()

        if signature is None:
            signature = self.payment_signature()

        with patch(
            "marketplace.services.razorpay_service.fetch_payment",
            return_value=payload,
        ):

            return payment_service.verify_customer_payment(
                pk=self.booking.pk,
                customer=self.customer,
                gateway_order_id=self.gateway_order_id,
                gateway_payment_id=self.gateway_payment_id,
                signature=signature,
            )

    def webhook_body(self, payment=None):

        if payment is None:
            payment = self.captured_payment()

        return json.dumps({
            "event": "payment.captured",
            "payload": {
                "payment": {
                    "entity": payment,
                },
            },
        }).encode("utf-8")

    def webhook_signature(self, raw_body):

        return hmac.new(
            b"mock_webhook_secret",
            raw_body,
            hashlib.sha256,
        ).hexdigest()

    def send_webhook(
        self,
        event_id="event_Test123",
        raw_body=None,
    ):

        if raw_body is None:
            raw_body = self.webhook_body()

        return payment_webhook_service.receive_webhook(
            raw_body=raw_body,
            signature=self.webhook_signature(raw_body),
            event_id=event_id,
        )

    # =====================================================
    # ORDER CREATION TESTS
    # =====================================================

    def test_create_payment_order(self):

        result, gateway = self.create_order()

        self.assertEqual(
            result["gateway_order_id"],
            self.gateway_order_id,
        )

        self.assertEqual(result["amount"], 50000)
        self.assertEqual(result["currency"], "INR")
        self.assertEqual(result["gateway_mode"], "test")

        gateway.assert_called_once()

        order = PaymentOrder.objects.get(
            booking=self.booking
        )

        self.assertEqual(
            order.status,
            PaymentOrder.Status.CREATED,
        )

        self.assertEqual(order.amount_minor, 50000)

        self.assertEqual(
            order.idempotency_key,
            self.idempotency_key,
        )

        self.assertFalse(Payment.objects.exists())

    def test_same_idempotency_key_reuses_order(self):

        first, first_gateway = self.create_order()
        second, second_gateway = self.create_order()

        self.assertEqual(
            first["payment_order_id"],
            second["payment_order_id"],
        )

        first_gateway.assert_called_once()
        second_gateway.assert_not_called()

        self.assertEqual(
            PaymentOrder.objects.count(),
            1,
        )

    def test_different_key_reuses_active_order(self):

        first, _ = self.create_order()

        second, gateway = self.create_order(
            idempotency_key=uuid4()
        )

        self.assertEqual(
            first["payment_order_id"],
            second["payment_order_id"],
        )

        gateway.assert_not_called()

        self.assertEqual(
            PaymentOrder.objects.count(),
            1,
        )

    def test_other_customer_cannot_create_order(self):

        with patch(
            "marketplace.services.razorpay_service.create_order"
        ) as gateway:

            with self.assertRaises(RecordNotFound):

                payment_service.create_payment_order(
                    pk=self.booking.pk,
                    customer=self.other_customer,
                    idempotency_key=uuid4(),
                )

        gateway.assert_not_called()

        self.assertFalse(
            PaymentOrder.objects.exists()
        )

    def test_incomplete_booking_cannot_be_paid(self):

        self.booking.status = Booking.Status.IN_PROGRESS

        self.booking.save(
            update_fields=["status"]
        )

        with self.assertRaises(WorkflowError):
            self.create_order()

        self.assertFalse(
            PaymentOrder.objects.exists()
        )

    @override_settings(RAZORPAY_ENABLED=False)
    def test_disabled_gateway_rejects_order(self):

        with self.assertRaises(
            PaymentGatewayUnavailable
        ):
            self.create_order()

        self.assertFalse(
            PaymentOrder.objects.exists()
        )

    def test_gateway_timeout_preserves_unknown_order(self):

        with patch(
            "marketplace.services.razorpay_service.create_order",
            side_effect=PaymentGatewayTimeout(
                "Simulated gateway timeout."
            ),
        ):

            with self.assertRaises(
                PaymentGatewayTimeout
            ):

                payment_service.create_payment_order(
                    pk=self.booking.pk,
                    customer=self.customer,
                    idempotency_key=self.idempotency_key,
                )

        order = PaymentOrder.objects.get(
            booking=self.booking
        )

        self.assertEqual(
            order.status,
            PaymentOrder.Status.UNKNOWN,
        )

        with patch(
            "marketplace.services.razorpay_service.create_order"
        ) as gateway:

            with self.assertRaises(
                PaymentConflictError
            ):

                payment_service.create_payment_order(
                    pk=self.booking.pk,
                    customer=self.customer,
                    idempotency_key=uuid4(),
                )

        gateway.assert_not_called()

        self.assertEqual(
            PaymentOrder.objects.count(),
            1,
        )

    # =====================================================
    # PAYMENT VERIFICATION TESTS
    # =====================================================

    def test_invalid_payment_signature_is_rejected(self):

        self.create_order()

        with patch(
            "marketplace.services.razorpay_service.fetch_payment"
        ) as gateway:

            with self.assertRaises(
                PaymentVerificationError
            ):

                payment_service.verify_customer_payment(
                    pk=self.booking.pk,
                    customer=self.customer,
                    gateway_order_id=self.gateway_order_id,
                    gateway_payment_id=self.gateway_payment_id,
                    signature="0" * 64,
                )

        gateway.assert_not_called()

        self.assertFalse(Payment.objects.exists())

    def test_payment_amount_mismatch_is_rejected(self):

        self.create_order()

        with self.assertRaises(
            PaymentVerificationError
        ):

            self.verify_payment(
                payload=self.captured_payment(amount=100)
            )

        self.booking.refresh_from_db()

        self.assertEqual(
            self.booking.status,
            Booking.Status.SERVICE_COMPLETED,
        )

        self.assertFalse(Payment.objects.exists())
        self.assertFalse(OutboxEvent.objects.exists())

    def test_payment_currency_mismatch_is_rejected(self):

        self.create_order()

        with self.assertRaises(
            PaymentVerificationError
        ):

            self.verify_payment(
                payload=self.captured_payment(
                    currency="USD"
                )
            )

        self.assertFalse(Payment.objects.exists())

    def test_wrong_gateway_order_is_rejected(self):

        self.create_order()

        with self.assertRaises(
            PaymentVerificationError
        ):

            self.verify_payment(
                payload=self.captured_payment(
                    order_id="order_Wrong123"
                )
            )

        self.assertFalse(Payment.objects.exists())

    def test_authorized_payment_is_not_treated_as_captured(self):
    
        self.create_order()
    
        with self.assertRaisesMessage(
            PaymentConflictError,
            "Payment has not been captured yet.",
        ):
    
            self.verify_payment(
                payload=self.captured_payment(
                    status="authorized",
                    captured=False,
                )
            )
    
        self.booking.refresh_from_db()
    
        order = PaymentOrder.objects.get(
            booking=self.booking
        )
    
        self.assertEqual(
            self.booking.status,
            Booking.Status.SERVICE_COMPLETED,
        )
    
        self.assertEqual(
            order.status,
            PaymentOrder.Status.CREATED,
        )
    
        self.assertFalse(Payment.objects.exists())
        self.assertFalse(PaymentAttempt.objects.exists())
        self.assertFalse(OutboxEvent.objects.exists())
        
    
    
    def test_captured_payment_updates_booking_and_outbox(self):

        self.create_order()

        booking = self.verify_payment()

        self.assertEqual(
            booking.status,
            Booking.Status.PAID,
        )

        payment = Payment.objects.get(
            booking=self.booking
        )

        self.assertEqual(
            payment.amount,
            Decimal("500.00"),
        )

        self.assertEqual(payment.mode, "RAZORPAY")
        self.assertEqual(payment.gateway_mode, "test")

        attempt = PaymentAttempt.objects.get(
            gateway_payment_id=self.gateway_payment_id
        )

        self.assertEqual(
            attempt.status,
            PaymentAttempt.Status.CAPTURED,
        )

        order = PaymentOrder.objects.get(
            booking=self.booking
        )

        self.assertEqual(
            order.status,
            PaymentOrder.Status.PAID,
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

    def test_duplicate_payment_verification_is_idempotent(self):

        self.create_order()

        self.verify_payment()
        self.verify_payment()

        self.assertEqual(Payment.objects.count(), 1)
        self.assertEqual(PaymentAttempt.objects.count(), 1)
        self.assertEqual(OutboxEvent.objects.count(), 1)

    # =====================================================
    # TRANSACTION ROLLBACK TEST
    # =====================================================

    def test_outbox_failure_rolls_back_payment(self):

        self.create_order()

        with patch(
            "marketplace.repositories.payment_repository"
            ".create_payment_captured_event",
            side_effect=RuntimeError(
                "Simulated outbox insertion failure."
            ),
        ):

            with self.assertRaises(RuntimeError):
                self.verify_payment()

        self.booking.refresh_from_db()

        order = PaymentOrder.objects.get(
            booking=self.booking
        )

        self.assertEqual(
            self.booking.status,
            Booking.Status.SERVICE_COMPLETED,
        )

        self.assertEqual(
            order.status,
            PaymentOrder.Status.CREATED,
        )

        self.assertFalse(Payment.objects.exists())
        self.assertFalse(PaymentAttempt.objects.exists())
        self.assertFalse(OutboxEvent.objects.exists())

    # =====================================================
    # WEBHOOK TESTS
    # =====================================================

    def test_invalid_webhook_signature_is_rejected(self):

        self.create_order()

        with self.assertRaises(
            PaymentVerificationError
        ):

            payment_webhook_service.receive_webhook(
                raw_body=self.webhook_body(),
                signature="0" * 64,
                event_id="event_Invalid123",
            )

        self.assertFalse(
            PaymentWebhookEvent.objects.exists()
        )

        self.assertFalse(Payment.objects.exists())

    def test_webhook_records_payment_without_browser(self):

        self.create_order()

        result = self.send_webhook()

        self.assertEqual(
            result["status"],
            "processed",
        )

        self.booking.refresh_from_db()

        self.assertEqual(
            self.booking.status,
            Booking.Status.PAID,
        )

        self.assertEqual(Payment.objects.count(), 1)
        self.assertEqual(OutboxEvent.objects.count(), 1)

        event = PaymentWebhookEvent.objects.get()

        self.assertEqual(
            event.status,
            PaymentWebhookEvent.Status.PROCESSED,
        )

    def test_duplicate_webhook_event_is_idempotent(self):

        self.create_order()

        first = self.send_webhook()
        second = self.send_webhook()

        self.assertEqual(
            first["status"],
            "processed",
        )

        self.assertEqual(
            second["status"],
            "already_processed",
        )

        self.assertEqual(
            PaymentWebhookEvent.objects.count(),
            1,
        )

        self.assertEqual(Payment.objects.count(), 1)
        self.assertEqual(OutboxEvent.objects.count(), 1)

    def test_different_webhook_ids_do_not_duplicate_payment(self):

        self.create_order()

        self.send_webhook(event_id="event_First123")
        self.send_webhook(event_id="event_Second123")

        self.assertEqual(
            PaymentWebhookEvent.objects.count(),
            2,
        )

        self.assertEqual(Payment.objects.count(), 1)
        self.assertEqual(PaymentAttempt.objects.count(), 1)
        self.assertEqual(OutboxEvent.objects.count(), 1)

    def test_webhook_after_customer_verification(self):

        self.create_order()

        self.verify_payment()

        result = self.send_webhook()

        self.assertEqual(
            result["status"],
            "processed",
        )

        self.assertEqual(Payment.objects.count(), 1)
        self.assertEqual(OutboxEvent.objects.count(), 1)

    def test_webhook_does_not_store_sensitive_fields(self):

        self.create_order()

        payment = self.captured_payment(
            email="private@example.com",
            contact="9876543210",
            card={
                "last4": "1234",
            },
        )

        self.send_webhook(
            raw_body=self.webhook_body(payment)
        )

        event = PaymentWebhookEvent.objects.get()

        self.assertNotIn("email", event.payload)
        self.assertNotIn("contact", event.payload)
        self.assertNotIn("card", event.payload)

    def test_unknown_webhook_order_is_saved_for_retry(self):

        with self.assertRaises(
            PaymentGatewayUnavailable
        ):
            self.send_webhook()

        event = PaymentWebhookEvent.objects.get()

        self.assertEqual(
            event.status,
            PaymentWebhookEvent.Status.FAILED,
        )

        self.assertEqual(event.attempts, 1)

        self.assertIsNotNone(
            event.next_attempt_at
        )

        self.assertFalse(Payment.objects.exists())

    def test_failed_webhook_can_be_reprocessed(self):

        with self.assertRaises(
            PaymentGatewayUnavailable
        ):
            self.send_webhook()

        event = PaymentWebhookEvent.objects.get()

        self.create_order()

        result = (
            payment_webhook_service.process_webhook_event(
                event.pk
            )
        )

        event.refresh_from_db()

        self.assertEqual(
            result["status"],
            "processed",
        )

        self.assertEqual(
            event.status,
            PaymentWebhookEvent.Status.PROCESSED,
        )

        self.assertIsNone(event.next_attempt_at)

        self.assertEqual(Payment.objects.count(), 1)
        self.assertEqual(OutboxEvent.objects.count(), 1)