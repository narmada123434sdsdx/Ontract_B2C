import logging
from decimal import Decimal
from uuid import UUID

from django.conf import settings
from django.db import transaction

from ..repositories import (
    booking_repository,
    payment_repository,
)

from ..models import (
    Booking,
    PaymentOrder,
    PaymentAttempt,
)

from ..exceptions import (
    RecordNotFound,
    WorkflowError,
    PaymentGatewayError,
    PaymentGatewayUnavailable,
    PaymentVerificationError,
    PaymentConflictError,
)

from . import razorpay_service


logger = logging.getLogger(__name__)


# =========================================================
# PAYMENT CONFIGURATION
# =========================================================

def _ensure_gateway_enabled():

    if not settings.RAZORPAY_ENABLED:
        raise PaymentGatewayUnavailable(
            "Online payments are currently disabled."
        )


# =========================================================
# AMOUNT CONVERSION
# =========================================================

def _amount_in_minor_units(amount):

    if not isinstance(amount, Decimal):
        raise PaymentVerificationError(
            "Invalid booking amount."
        )

    if not amount.is_finite() or amount <= 0:
        raise PaymentVerificationError(
            "Payment amount must be positive."
        )

    minor_amount = amount * Decimal("100")

    if minor_amount != minor_amount.to_integral_value():
        raise PaymentVerificationError(
            "Invalid payment amount precision."
        )

    return int(minor_amount)


# =========================================================
# PAYMENT ELIGIBILITY
# =========================================================

def _validate_payment_eligibility(booking):

    if payment_repository.payment_for_booking(booking):
        raise PaymentConflictError(
            "Payment has already been completed."
        )

    if (
        booking.status
        != Booking.Status.SERVICE_COMPLETED
        or not booking.contractor_id
    ):
        raise WorkflowError(
            "Payment is available after the provider "
            "completes the service."
        )


# =========================================================
# IDEMPOTENCY KEY VALIDATION
# =========================================================

def _validate_idempotency_key(idempotency_key):

    try:
        return UUID(str(idempotency_key))

    except (ValueError, TypeError, AttributeError) as exc:
        raise PaymentVerificationError(
            "Invalid idempotency key."
        ) from exc


# =========================================================
# EXISTING PAYMENT ORDER VALIDATION
# =========================================================

def _validate_existing_order(
    order,
    amount_minor,
):

    if (
        order.gateway != "RAZORPAY"
        or order.gateway_mode != settings.PAYMENT_MODE
        or order.currency != settings.PAYMENT_CURRENCY
        or order.amount_minor != amount_minor
    ):
        raise PaymentConflictError(
            "Existing payment order does not match "
            "the current payment configuration."
        )

    if order.status in (
        PaymentOrder.Status.CREATING,
        PaymentOrder.Status.UNKNOWN,
    ):
        raise PaymentConflictError(
            "Payment order is being processed or "
            "requires reconciliation. Please try later."
        )

    if order.status == PaymentOrder.Status.PAID:
        raise PaymentConflictError(
            "Payment has already been completed."
        )

    if order.status == PaymentOrder.Status.FAILED:
        raise PaymentConflictError(
            "This payment request has failed. "
            "Use a new payment request."
        )

    if order.status not in (
        PaymentOrder.Status.CREATED,
        PaymentOrder.Status.ATTEMPTED,
    ):
        raise PaymentConflictError(
            "Payment order is not available."
        )

    if not order.gateway_order_id:
        raise PaymentConflictError(
            "Payment order requires reconciliation."
        )


# =========================================================
# CHECKOUT RESPONSE
# =========================================================

def _checkout_response(order):

    return {
        "payment_order_id": str(order.pk),
        "gateway_order_id": order.gateway_order_id,
        "booking_id": order.booking_id,
        "amount": order.amount_minor,
        "currency": order.currency,
        "key_id": settings.RAZORPAY_KEY_ID,
        "gateway_mode": order.gateway_mode,
        "status": order.status,
    }


# =========================================================
# CREATE PAYMENT ORDER
# =========================================================

def create_payment_order(
    pk,
    customer,
    idempotency_key,
):

    _ensure_gateway_enabled()

    idempotency_key = _validate_idempotency_key(
        idempotency_key
    )

    # External network calls must not run inside
    # a surrounding database transaction.
    if transaction.get_connection().in_atomic_block:
        raise RuntimeError(
            "Payment order creation requires "
            "an independent transaction boundary."
        )

    # -----------------------------------------------------
    # PHASE 1: RESERVE ORDER IN POSTGRESQL
    # -----------------------------------------------------

    with transaction.atomic():

        booking = booking_repository.lock_customer_booking(
            pk,
            customer,
        )

        if booking is None:
            raise RecordNotFound

        _validate_payment_eligibility(booking)

        amount_minor = _amount_in_minor_units(
            booking.price
        )

        existing_order = (
            payment_repository.order_by_idempotency_key(
                booking.pk,
                idempotency_key,
            )
        )

        if existing_order is None:
            existing_order = (
                payment_repository.active_payment_order(
                    booking.pk
                )
            )

        if existing_order is not None:

            _validate_existing_order(
                existing_order,
                amount_minor,
            )

            return _checkout_response(existing_order)

        payment_order = (
            payment_repository.reserve_payment_order(
                booking=booking,
                idempotency_key=idempotency_key,
                amount_minor=amount_minor,
                currency=settings.PAYMENT_CURRENCY,
                gateway_mode=settings.PAYMENT_MODE,
            )
        )

        order_id = payment_order.pk
        receipt = payment_order.receipt
        booking_reference = booking.booking_reference

    # -----------------------------------------------------
    # PHASE 2: CALL RAZORPAY OUTSIDE DATABASE TRANSACTION
    # -----------------------------------------------------

    try:
        gateway_response = razorpay_service.create_order(
            amount_minor=amount_minor,
            receipt=receipt,
            booking_reference=booking_reference,
        )

    except PaymentGatewayError as exc:

        with transaction.atomic():

            order = payment_repository.lock_payment_order(
                order_id
            )

            if (
                order is not None
                and order.status
                == PaymentOrder.Status.CREATING
            ):
                payment_repository.mark_order_unknown(
                    order,
                    type(exc).__name__,
                )

        logger.warning(
            "Payment order requires reconciliation "
            "booking_id=%s payment_order_id=%s",
            pk,
            order_id,
        )

        raise

    # -----------------------------------------------------
    # PHASE 3: PERSIST GATEWAY RESPONSE
    # -----------------------------------------------------

    with transaction.atomic():

        order = payment_repository.lock_payment_order(
            order_id
        )

        if order is None:
            raise PaymentConflictError(
                "Payment order requires reconciliation."
            )

        if order.status != PaymentOrder.Status.CREATING:
            raise PaymentConflictError(
                "Payment order state has changed."
            )

        payment_repository.mark_order_created(
            order,
            gateway_response["id"],
        )

    logger.info(
        "Payment order created booking_id=%s "
        "payment_order_id=%s",
        pk,
        order_id,
    )

    return _checkout_response(order)


# =========================================================
# GATEWAY PAYMENT VALIDATION
# =========================================================

def _validate_captured_payment(
    gateway_payment,
    payment_order,
    gateway_payment_id,
):

    if gateway_payment.get("id") != gateway_payment_id:
        raise PaymentVerificationError(
            "Payment identifier mismatch."
        )

    if (
        gateway_payment.get("order_id")
        != payment_order.gateway_order_id
    ):
        raise PaymentVerificationError(
            "Payment does not belong to this order."
        )

    amount = gateway_payment.get("amount")

    if (
        type(amount) is not int
        or amount != payment_order.amount_minor
    ):
        raise PaymentVerificationError(
            "Payment amount mismatch."
        )

    if (
        gateway_payment.get("currency")
        != payment_order.currency
    ):
        raise PaymentVerificationError(
            "Payment currency mismatch."
        )

    if (
        gateway_payment.get("status") != "captured"
        or gateway_payment.get("captured") is not True
    ):
        raise PaymentConflictError(
            "Payment has not been captured yet."
        )

    if gateway_payment.get("amount_refunded", 0) != 0:
        raise PaymentConflictError(
            "Refunded payment requires reconciliation."
        )


# =========================================================
# VERIFY CUSTOMER PAYMENT
# =========================================================

def verify_customer_payment(
    pk,
    customer,
    gateway_order_id,
    gateway_payment_id,
    signature,
):

    _ensure_gateway_enabled()

    # -----------------------------------------------------
    # PHASE 1: VALIDATE BOOKING AND STORED ORDER
    # -----------------------------------------------------

    with transaction.atomic():

        booking = booking_repository.lock_customer_booking(
            pk,
            customer,
        )

        if booking is None:
            raise RecordNotFound

        payment_order = (
            payment_repository.payment_order_by_gateway_id(
                gateway_order_id
            )
        )

        if (
            payment_order is None
            or payment_order.booking_id != booking.pk
        ):
            raise PaymentVerificationError(
                "Invalid payment order."
            )

        if (
            payment_order.gateway != "RAZORPAY"
            or payment_order.gateway_mode
            != settings.PAYMENT_MODE
        ):
            raise PaymentConflictError(
                "Payment gateway configuration mismatch."
            )

        stored_order_id = payment_order.gateway_order_id

    # -----------------------------------------------------
    # PHASE 2: VERIFY SIGNATURE
    # -----------------------------------------------------

    razorpay_service.verify_payment_signature(
        gateway_order_id=stored_order_id,
        gateway_payment_id=gateway_payment_id,
        signature=signature,
    )

    # -----------------------------------------------------
    # PHASE 3: FETCH ACTUAL PAYMENT FROM RAZORPAY
    # -----------------------------------------------------

    gateway_payment = razorpay_service.fetch_payment(
        gateway_payment_id
    )

    _validate_captured_payment(
        gateway_payment,
        payment_order,
        gateway_payment_id,
    )

    # -----------------------------------------------------
    # PHASE 4: RECORD SUCCESSFUL PAYMENT
    # -----------------------------------------------------

    return _record_captured_payment(
        booking_id=pk,
        payment_order_id=payment_order.pk,
        gateway_payment=gateway_payment,
    )


# =========================================================
# RECORD CAPTURED PAYMENT
# =========================================================

def _record_captured_payment(
    *,
    booking_id,
    payment_order_id,
    gateway_payment,
):

    gateway_payment_id = gateway_payment.get("id")

    with transaction.atomic():

        # Always acquire booking lock before order lock.
        booking = booking_repository.lock_booking(
            booking_id
        )

        if booking is None:
            raise RecordNotFound

        order = payment_repository.lock_payment_order(
            payment_order_id
        )

        if (
            order is None
            or order.booking_id != booking.pk
        ):
            raise PaymentVerificationError(
                "Invalid payment order."
            )

        if (
            order.gateway != "RAZORPAY"
            or order.gateway_mode != settings.PAYMENT_MODE
        ):
            raise PaymentConflictError(
                "Payment gateway configuration mismatch."
            )

        _validate_captured_payment(
            gateway_payment,
            order,
            gateway_payment_id,
        )

        existing_payment = (
            payment_repository.payment_for_booking(
                booking
            )
        )

        # Idempotent verification response.
        if existing_payment is not None:

            existing_attempt = (
                existing_payment.payment_attempt
            )

            if (
                existing_payment.mode == "RAZORPAY"
                and existing_attempt is not None
                and existing_attempt.payment_order_id
                == order.pk
                and existing_attempt.gateway_payment_id
                == gateway_payment_id
            ):
                return (
                    payment_repository
                    .booking_with_payment_data(
                        booking.pk
                    )
                )

            raise PaymentConflictError(
                "A different payment already exists "
                "for this booking."
            )

        _validate_payment_eligibility(booking)

        if order.status not in (
            PaymentOrder.Status.CREATED,
            PaymentOrder.Status.ATTEMPTED,
        ):
            raise PaymentConflictError(
                "Payment order requires reconciliation."
            )

        if (
            _amount_in_minor_units(booking.price)
            != order.amount_minor
        ):
            raise PaymentConflictError(
                "Booking amount has changed."
            )

        method = gateway_payment.get("method") or ""

        if not isinstance(method, str):
            raise PaymentVerificationError(
                "Invalid payment method."
            )

        method = method[:30]

        # Do not confuse payment creation time with
        # the actual capture timestamp.
        captured_at = None

        attempt = (
            payment_repository
            .payment_attempt_by_gateway_id(
                gateway_payment_id
            )
        )

        if attempt is None:

            attempt = (
                payment_repository.create_captured_attempt(
                    payment_order=order,
                    gateway_payment_id=gateway_payment_id,
                    amount_minor=order.amount_minor,
                    currency=order.currency,
                    method=method,
                    captured_at=captured_at,
                )
            )

        else:

            if (
                attempt.payment_order_id != order.pk
                or attempt.amount_minor != order.amount_minor
                or attempt.currency != order.currency
                or attempt.status
                == PaymentAttempt.Status.REFUNDED
            ):
                raise PaymentConflictError(
                    "Payment attempt requires reconciliation."
                )

            payment_repository.mark_attempt_captured(
                attempt,
                method=method,
                captured_at=attempt.captured_at,
            )

        payment = payment_repository.create_gateway_payment(
            booking=booking,
            payment_attempt=attempt,
            gateway_mode=order.gateway_mode,
            currency=order.currency,
            captured_at=attempt.captured_at,
        )

        payment_repository.mark_order_paid(order)

        booking.status = Booking.Status.PAID

        booking_repository.save_booking(
            booking,
            ["status"],
        )

        payment_repository.create_payment_captured_event(
            booking=booking,
            payment=payment,
            payment_order=order,
            payment_attempt=attempt,
        )

    logger.info(
        "Payment recorded successfully booking_id=%s",
        booking_id,
    )

    return payment_repository.booking_with_payment_data(
        booking_id
    )


# =========================================================
# EXISTING DEMO PAYMENT
# =========================================================

def record_demo_payment(pk, customer):

    if (
        not settings.DEMO_PAYMENTS_ENABLED
        or settings.RAZORPAY_ENABLED
    ):
        raise WorkflowError(
            "Demo payments are disabled.",
            status_code=403,
        )

    with transaction.atomic():

        booking = booking_repository.lock_customer_booking(
            pk,
            customer,
        )

        if booking is None:
            raise RecordNotFound

        existing_payment = (
            payment_repository.payment_for_booking(
                booking
            )
        )

        if existing_payment is not None:

            if existing_payment.mode != "DEMO":
                raise PaymentConflictError(
                    "A gateway payment already exists."
                )

            return booking

        if payment_repository.active_payment_order(
            booking.pk
        ):
            raise PaymentConflictError(
                "An active gateway payment order exists."
            )

        _validate_payment_eligibility(booking)

        payment_repository.create_payment(booking)

        booking.status = Booking.Status.PAID

        booking_repository.save_booking(
            booking,
            ["status"],
        )

    return payment_repository.booking_with_payment_data(pk)


# =========================================================
# EXISTING DEMO SETTLEMENT
# =========================================================
# =========================================================
# EXISTING DEMO SETTLEMENT
# =========================================================

def record_demo_settlement(pk):

    if not settings.DEMO_PAYMENTS_ENABLED:
        raise WorkflowError(
            "Demo settlements are disabled.",
            status_code=403,
        )

    with transaction.atomic():

        booking = booking_repository.lock_booking(pk)

        if booking is None:
            raise RecordNotFound

        payment = payment_repository.payment_for_booking(
            booking
        )

        # Customer payment is required before settlement.
        if payment is None:
            raise WorkflowError(
                "A recorded customer payment is "
                "required before settlement."
            )

        # Gateway payments must not use demo settlement.
        if payment.mode != "DEMO":
            raise PaymentConflictError(
                "Demo settlement is only available "
                "for demo payments."
            )

        # Prevent duplicate settlement.
        if payment_repository.settlement_for_booking(
            booking
        ):
            return booking

        # Validate settlement eligibility.
        if (
            booking.status != Booking.Status.PAID
            or not booking.contractor_id
            or payment.amount != booking.price
        ):
            raise WorkflowError(
                "A recorded customer payment is "
                "required before settlement."
            )

        # Customer review is required before closure.
        if not payment_repository.review_for_booking(
            booking
        ):
            raise WorkflowError(
                "Customer rating is required before closure."
            )

        payment_repository.create_settlement(booking)

        booking.status = Booking.Status.COMPLETED

        booking_repository.save_booking(
            booking,
            ["status"],
        )

    return payment_repository.booking_with_payment_data(pk)
# =========================================================
# EXISTING CUSTOMER REVIEW
# =========================================================

def submit_review(pk, customer, validated_data):

    with transaction.atomic():

        booking = booking_repository.lock_customer_booking(
            pk,
            customer,
        )

        if booking is None:
            raise RecordNotFound

        if (
            booking.status not in (
                Booking.Status.PAID,
                Booking.Status.COMPLETED,
            )
            or not payment_repository.payment_for_booking(
                booking
            )
        ):
            raise WorkflowError(
                "Reviews are available after payment."
            )

        if payment_repository.review_for_booking(booking):
            raise WorkflowError(
                "Review already submitted.",
                status_code=409,
            )

        payment_repository.create_review(
            booking,
            validated_data,
        )

    return payment_repository.booking_with_payment_data(pk)