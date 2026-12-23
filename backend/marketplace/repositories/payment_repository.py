from uuid import uuid4

from django.db import connection
from django.utils import timezone

from datetime import timedelta

from django.conf import settings
from django.db.models import Q

from ..models import (
    Booking,
    Payment,
    PaymentOrder,
    PaymentAttempt,
    ProviderSettlement,
    Review,
    OutboxEvent,
)

from ..models import (
    Booking,
    Payment,
    PaymentOrder,
    PaymentAttempt,
    PaymentWebhookEvent,
    ProviderSettlement,
    Review,
    OutboxEvent,
)


# =========================================================
# EXISTING PAYMENT OPERATIONS
# =========================================================

def payment_for_booking(booking):
    return Payment.objects.filter(
        booking=booking,
    ).first()


def create_payment(booking):
    return Payment.objects.create(
        booking=booking,
        amount=booking.price,
        reference=uuid4(),
        mode="DEMO",
    )


# =========================================================
# PROVIDER SETTLEMENT
# =========================================================

def settlement_for_booking(booking):
    return ProviderSettlement.objects.filter(
        booking=booking,
    ).first()


def create_settlement(
    booking,
    *,
    mode="DEMO",
    payout_reference="",
    settled_by=None,
):
    return ProviderSettlement.objects.create(
        booking=booking,
        contractor_id=booking.contractor_id,
        amount=booking.provider_amount,
        commission=booking.commission_amount,
        mode=mode,
        payout_reference=payout_reference,
        settled_by=settled_by,
    )


# =========================================================
# CUSTOMER REVIEW
# =========================================================

def review_for_booking(booking):
    return Review.objects.filter(
        booking=booking,
    ).first()


def create_review(booking, validated_data):
    return Review.objects.create(
        booking=booking,
        **validated_data,
    )


def booking_with_payment_data(pk):
    return Booking.objects.select_related(
        "service",
        "payment",
        "settlement",
        "review",
    ).get(pk=pk)


# =========================================================
# PAYMENT ORDER LOOKUP
# =========================================================

def order_by_idempotency_key(
    booking_id,
    idempotency_key,
):
    with connection.cursor() as cursor:
        cursor.execute(
            """
            SELECT id
            FROM marketplace_paymentorder
            WHERE booking_id = %s
              AND idempotency_key = %s
            LIMIT 1
            """,
            [booking_id, idempotency_key],
        )

        row = cursor.fetchone()

    if row is None:
        return None

    return PaymentOrder.objects.get(pk=row[0])


def active_payment_order(booking_id):

    active_statuses = [
        PaymentOrder.Status.CREATING,
        PaymentOrder.Status.CREATED,
        PaymentOrder.Status.ATTEMPTED,
        PaymentOrder.Status.UNKNOWN,
    ]

    return PaymentOrder.objects.filter(
        booking_id=booking_id,
        status__in=active_statuses,
    ).first()


def payment_order_by_gateway_id(gateway_order_id):
    return PaymentOrder.objects.filter(
        gateway_order_id=gateway_order_id,
    ).first()


def lock_payment_order(order_id):
    return PaymentOrder.objects.select_for_update().filter(
        pk=order_id,
    ).first()


# =========================================================
# PAYMENT ORDER RESERVATION
# =========================================================

def reserve_payment_order(
    *,
    booking,
    idempotency_key,
    amount_minor,
    currency,
    gateway_mode,
):
    order_id = uuid4()

    return PaymentOrder.objects.create(
        id=order_id,
        booking=booking,
        idempotency_key=idempotency_key,
        gateway="RAZORPAY",
        gateway_mode=gateway_mode,
        receipt=f"ON-{order_id.hex}",
        amount_minor=amount_minor,
        currency=currency,
        status=PaymentOrder.Status.CREATING,
    )


# =========================================================
# PAYMENT ORDER STATUS
# =========================================================

def mark_order_created(order, gateway_order_id):

    order.gateway_order_id = gateway_order_id
    order.status = PaymentOrder.Status.CREATED
    order.failure_code = ""

    order.save(
        update_fields=[
            "gateway_order_id",
            "status",
            "failure_code",
            "updated_at",
        ]
    )

    return order


def mark_order_unknown(order, failure_code):

    order.status = PaymentOrder.Status.UNKNOWN
    order.failure_code = failure_code[:100]

    order.save(
        update_fields=[
            "status",
            "failure_code",
            "updated_at",
        ]
    )

    return order


def mark_order_paid(order):

    order.status = PaymentOrder.Status.PAID
    order.failure_code = ""

    order.save(
        update_fields=[
            "status",
            "failure_code",
            "updated_at",
        ]
    )

    return order


# =========================================================
# PAYMENT ATTEMPTS
# =========================================================

def payment_attempt_by_gateway_id(gateway_payment_id):
    return PaymentAttempt.objects.filter(
        gateway_payment_id=gateway_payment_id,
    ).first()


def create_captured_attempt(
    *,
    payment_order,
    gateway_payment_id,
    amount_minor,
    currency,
    method,
    captured_at,
):
    return PaymentAttempt.objects.create(
        payment_order=payment_order,
        gateway_payment_id=gateway_payment_id,
        amount_minor=amount_minor,
        currency=currency,
        status=PaymentAttempt.Status.CAPTURED,
        method=method,
        captured_at=captured_at,
    )


def mark_attempt_captured(
    attempt,
    *,
    method,
    captured_at,
):
    attempt.status = PaymentAttempt.Status.CAPTURED
    attempt.method = method
    attempt.captured_at = captured_at
    attempt.failure_code = ""

    attempt.save(
        update_fields=[
            "status",
            "method",
            "captured_at",
            "failure_code",
            "updated_at",
        ]
    )

    return attempt


# =========================================================
# SUCCESSFUL GATEWAY PAYMENT
# =========================================================

def create_gateway_payment(
    *,
    booking,
    payment_attempt,
    gateway_mode,
    currency,
    captured_at,
):
    return Payment.objects.create(
        booking=booking,
        amount=booking.price,
        reference=uuid4(),
        mode="RAZORPAY",
        currency=currency,
        gateway_mode=gateway_mode,
        payment_attempt=payment_attempt,
        captured_at=captured_at,
    )
    
    
# =========================================================
# WEBHOOK EVENT PERSISTENCE
# =========================================================

def store_webhook_event(
    *,
    gateway_mode,
    event_id,
    event_type,
    payload,
    payload_hash,
    status,
):

    return PaymentWebhookEvent.objects.get_or_create(
        gateway="RAZORPAY",
        gateway_mode=gateway_mode,
        event_id=event_id,
        defaults={
            "event_type": event_type,
            "payload": payload,
            "payload_hash": payload_hash,
            "status": status,
        },
    )


def lock_webhook_event(event_pk):

    return (
        PaymentWebhookEvent.objects
        .select_for_update()
        .filter(pk=event_pk)
        .first()
    )


def mark_webhook_processed(event):

    event.status = (
        PaymentWebhookEvent.Status.PROCESSED
    )

    event.processed_at = timezone.now()
    event.processing_started_at = None
    event.next_attempt_at = None
    event.last_error = ""

    event.save(
        update_fields=[
            "status",
            "processed_at",
            "processing_started_at",
            "next_attempt_at",
            "last_error",
        ]
    )

    return event


def mark_webhook_failed(
    event,
    *,
    error_code,
    next_attempt_at,
):

    event.status = (
        PaymentWebhookEvent.Status.FAILED
    )

    event.attempts += 1
    event.last_error = error_code[:255]
    event.next_attempt_at = next_attempt_at
    event.processing_started_at = None

    event.save(
        update_fields=[
            "status",
            "attempts",
            "last_error",
            "next_attempt_at",
            "processing_started_at",
        ]
    )

    return event


# =========================================================
# TRANSACTIONAL OUTBOX
# =========================================================

def create_payment_captured_event(
    *,
    booking,
    payment,
    payment_order,
    payment_attempt,
):
    event, _ = OutboxEvent.objects.get_or_create(
        deduplication_key=(
            f"payment.captured:{payment.reference}"
        ),
        defaults={
            "event_type": "payment.captured",
            "event_version": 1,
            "aggregate_type": "Payment",
            "aggregate_id": str(payment.reference),
            "topic": "ontract.payment.events",
            "payload": {
                "booking_id": booking.pk,
                "booking_reference": (
                    booking.booking_reference
                ),
                "payment_reference": str(
                    payment.reference
                ),
                "payment_order_id": str(
                    payment_order.pk
                ),
                "gateway_order_id": (
                    payment_order.gateway_order_id
                ),
                "gateway_payment_id": (
                    payment_attempt.gateway_payment_id
                ),
                "amount_minor": (
                    payment_attempt.amount_minor
                ),
                "currency": payment.currency,
                "gateway": "RAZORPAY",
                "gateway_mode": payment.gateway_mode,
                "recorded_at": timezone.now().isoformat(),
            },
            "status": OutboxEvent.Status.PENDING,
        },
    )

    return event


# =========================================================
# PAYMENT RECONCILIATION QUERIES
# =========================================================

def payment_orders_for_reconciliation(
    *,
    limit=100,
    stale_minutes=5,
):

    cutoff = timezone.now() - timedelta(
        minutes=stale_minutes
    )

    return list(
        PaymentOrder.objects.filter(
            gateway="RAZORPAY",
            gateway_mode=settings.PAYMENT_MODE,
            status__in=[
                PaymentOrder.Status.CREATING,
                PaymentOrder.Status.UNKNOWN,
                PaymentOrder.Status.CREATED,
                PaymentOrder.Status.ATTEMPTED,
            ],
            updated_at__lte=cutoff,
        )
        .order_by("updated_at", "pk")
        .values_list("pk", flat=True)[:limit]
    )


def payment_order_for_reconciliation(order_id):

    return (
        PaymentOrder.objects.filter(
            pk=order_id,
            gateway="RAZORPAY",
            gateway_mode=settings.PAYMENT_MODE,
        )
        .first()
    )


# =========================================================
# WEBHOOK RETRY QUERIES
# =========================================================

def webhook_events_for_retry(
    *,
    limit=100,
    max_attempts=10,
):

    now = timezone.now()

    return list(
        PaymentWebhookEvent.objects.filter(
            gateway="RAZORPAY",
            gateway_mode=settings.PAYMENT_MODE,
            attempts__lt=max_attempts,
        )
        .filter(
            Q(
                status=PaymentWebhookEvent.Status.PENDING
            )
            |
            Q(
                status=PaymentWebhookEvent.Status.FAILED,
                next_attempt_at__lte=now,
            )
        )
        .order_by("received_at", "pk")
        .values_list("pk", flat=True)[:limit]
    )
