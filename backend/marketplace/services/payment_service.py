import logging
from decimal import Decimal
from uuid import UUID, uuid4

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from ..repositories import (
    booking_repository,
    payment_repository,
)

from ..models import (
    Booking,
    BookingComplaint,
    PaymentOrder,
    PaymentAttempt,
    ProviderSettlement,
    Contractor,
)

from ..exceptions import (
    RecordNotFound,
    WorkflowError,
    PaymentGatewayError,
    PaymentGatewayUnavailable,
    PaymentGatewayTimeout,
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

    complaint = getattr(booking, "complaint", None)
    if complaint is not None and complaint.status != BookingComplaint.Status.CLOSED:
        raise WorkflowError(
            "Resolve the service complaint and accept the corrected work before payment."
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
    from . import payment_recovery_service

    _ensure_gateway_enabled()

    idempotency_key = _validate_idempotency_key(
        idempotency_key
    )

    if transaction.get_connection().in_atomic_block:
        raise RuntimeError(
            "Payment order creation requires "
            "an independent transaction boundary."
        )

    # =====================================================
    # PHASE 1: VALIDATE AND RESERVE LOCAL PAYMENT ORDER
    # =====================================================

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

            order_id = existing_order.pk
            gateway_order_id = existing_order.gateway_order_id
            reuse_existing_order = True

        else:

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

            reuse_existing_order = False

    # =====================================================
    # PHASE 2A: VERIFY EXISTING ORDER BEFORE REUSE
    # =====================================================

    if reuse_existing_order:

        recovery = (
            payment_recovery_service.recover_customer_payment(
                pk=pk,
                customer=customer,
            )
        )

        recovery_status = recovery.get("status")

        if recovery_status == "PAID":

            raise PaymentConflictError(
                "Payment has already been completed. "
                "Refresh your booking to view the receipt."
            )

        if (
            recovery_status != "RETRY_ALLOWED"
            or recovery.get("retry_allowed") is not True
        ):

            raise PaymentConflictError(
                recovery.get("message")
                or "Payment status requires verification. "
                "Please do not pay again."
            )

        # Recheck local state after the gateway request.

        with transaction.atomic():

            booking = (
                booking_repository.lock_customer_booking(
                    pk,
                    customer,
                )
            )

            if booking is None:
                raise RecordNotFound

            _validate_payment_eligibility(booking)

            order = payment_repository.lock_payment_order(
                order_id
            )

            if (
                order is None
                or order.booking_id != booking.pk
                or order.gateway_order_id != gateway_order_id
            ):

                raise PaymentConflictError(
                    "Payment order state has changed. "
                    "Please check payment status again."
                )

            _validate_existing_order(
                order,
                _amount_in_minor_units(booking.price),
            )

            logger.info(
                "Existing payment order reused "
                "booking_id=%s payment_order_id=%s",
                pk,
                order_id,
            )

            return _checkout_response(order)

    # =====================================================
    # PHASE 2B: CREATE NEW RAZORPAY ORDER
    # =====================================================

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

    # =====================================================
    # PHASE 3: PERSIST GATEWAY RESPONSE
    # =====================================================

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


def transfer_contractor_pending(contractor_id, admin):
    """Submit all currently eligible captured payments for one contractor to Route."""
    from uuid import uuid4

    contractor = Contractor.objects.filter(pk=contractor_id).first()
    if contractor is None:
        raise RecordNotFound
    if not contractor.razorpay_admin_approved:
        raise WorkflowError("Admin approval of this contractor's bank account is required before payout.", status_code=409)
    if contractor.razorpay_account_status != "ACTIVATED" or not contractor.razorpay_account_id:
        raise WorkflowError("Razorpay is still verifying this contractor's linked bank account.", status_code=409)

    batch_id = uuid4()
    booking_ids = list(Booking.objects.filter(
        contractor=contractor,
        status=Booking.Status.PAID,
        payment__mode="RAZORPAY",
        payment__gateway_mode=settings.PAYMENT_MODE,
        payment__payment_attempt__status=PaymentAttempt.Status.CAPTURED,
        settlement__isnull=True,
    ).values_list("id", flat=True))
    submitted, failed = [], []
    for booking_id in booking_ids:
        with transaction.atomic():
            # Lock only the booking row. Locking joined nullable relations makes
            # PostgreSQL reject the query with FOR UPDATE on the outer join side.
            booking = Booking.objects.select_for_update().get(pk=booking_id)
            if ProviderSettlement.objects.filter(booking=booking).exists():
                continue
            payment = payment_repository.payment_for_booking(booking)
            complaint = getattr(booking, "complaint", None)
            if (booking.status != Booking.Status.PAID or payment is None
                    or payment.payment_attempt_id is None
                    or payment.payment_attempt.status != PaymentAttempt.Status.CAPTURED
                    or (complaint is not None and complaint.status != BookingComplaint.Status.CLOSED)
                    or payment.amount != booking.price
                    or booking.provider_amount + booking.commission_amount != booking.price):
                continue
            settlement = ProviderSettlement.objects.create(
                booking=booking, contractor=contractor,
                amount=booking.provider_amount, commission=booking.commission_amount,
                mode="MOCK" if settings.PAYOUT_PROVIDER == "mock" else "RAZORPAY_ROUTE", payout_batch_id=batch_id,
                transfer_status="INITIATING", settled_by=admin,
            )
        if settings.PAYOUT_PROVIDER == "mock":
            transfer_id = f"mock_trf_{settlement.pk}"
            ProviderSettlement.objects.filter(pk=settlement.pk).update(
                gateway_transfer_id=transfer_id, payout_reference=transfer_id,
                transfer_status="CLEARED", transfer_error="", updated_at=timezone.now(),
            )
            submitted.append(transfer_id)
            continue
        try:
            transfer = razorpay_service.create_payment_transfer(
                payment_id=payment.payment_attempt.gateway_payment_id,
                account_id=contractor.razorpay_account_id,
                amount_minor=int(settlement.amount * 100),
                reference=booking.booking_reference,
            )
            status = str(transfer.get("status") or "created").upper()
            mapped = "CLEARED" if status == "PROCESSED" else "FAILED" if status == "FAILED" else "PROCESSING"
            ProviderSettlement.objects.filter(pk=settlement.pk).update(
                gateway_transfer_id=transfer["id"], payout_reference=transfer["id"],
                transfer_status=mapped, transfer_error="", updated_at=timezone.now(),
            )
            submitted.append(transfer["id"])
        except PaymentGatewayTimeout as error:
            # A timeout can happen after Razorpay accepted the request. Keep this
            # locked from automatic retry and require reconciliation.
            ProviderSettlement.objects.filter(pk=settlement.pk).update(
                transfer_status="REVIEW", transfer_error="Gateway timed out; reconcile before retrying.", updated_at=timezone.now(),
            )
            failed.append(booking.booking_reference)
        except WorkflowError as error:
            ProviderSettlement.objects.filter(pk=settlement.pk).update(
                transfer_status="FAILED", transfer_error=str(error)[:240], updated_at=timezone.now(),
            )
            failed.append(booking.booking_reference)
    if not submitted and not failed:
        raise WorkflowError("No eligible unpaid contractor transfers were found.", status_code=409)
    return {"batch_id": str(batch_id), "submitted": len(submitted), "failed": len(failed),
            "transfer_ids": submitted, "failed_bookings": failed}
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
