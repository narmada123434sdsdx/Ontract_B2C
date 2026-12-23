import logging

from django.conf import settings
from django.db import transaction

from ..exceptions import (
    RecordNotFound,
    PaymentConflictError,
    PaymentGatewayError,
    PaymentVerificationError,
)

from ..models import Booking, PaymentOrder

from ..repositories import (
    booking_repository,
    payment_repository,
)

from . import (
    payment_service,
    razorpay_service,
    payment_reconciliation_service,
)


logger = logging.getLogger(__name__)


def _response(status, message, booking_id):

    return {
        "booking_id": booking_id,
        "status": status,
        "retry_allowed": status == "RETRY_ALLOWED",
        "message": message,
    }


def inspect_gateway_payment_order(order):

    gateway_order = razorpay_service.fetch_order(
        order.gateway_order_id
    )

    payment_reconciliation_service._validate_gateway_order(
        local_order=order,
        gateway_order=gateway_order,
    )

    payments = razorpay_service.fetch_order_payments(
        order.gateway_order_id
    )

    captured_payments = {}
    processing = False

    for payment in payments:

        payment_id = payment.get("id")

        if (
            not isinstance(payment_id, str)
            or not payment_id.startswith("pay_")
            or payment.get("order_id")
            != order.gateway_order_id
            or type(payment.get("amount")) is not int
            or payment.get("amount") != order.amount_minor
            or payment.get("currency") != order.currency
            or payment.get("amount_refunded", 0) != 0
        ):
            raise PaymentVerificationError(
                "Payment details require investigation."
            )

        status = payment.get("status")

        if status == "captured":

            payment_service._validate_captured_payment(
                payment,
                order,
                payment_id,
            )

            captured_payments[payment_id] = payment

        elif status in ("created", "authorized"):

            processing = True

        elif (
            status != "failed"
            or payment.get("captured") is not False
        ):

            raise PaymentConflictError(
                "Unexpected gateway payment state."
            )

    if len(captured_payments) > 1:

        raise PaymentConflictError(
            "Multiple captured payments require investigation."
        )

    if captured_payments:

        payment_id = next(iter(captured_payments))

        gateway_payment = razorpay_service.fetch_payment(
            payment_id
        )

        payment_service._validate_captured_payment(
            gateway_payment,
            order,
            payment_id,
        )

        payment_service._record_captured_payment(
            booking_id=order.booking_id,
            payment_order_id=order.pk,
            gateway_payment=gateway_payment,
        )

        return "PAID"

    if processing:
        return "PROCESSING"

    if gateway_order.get("status") == "paid":
        return "PROCESSING"

    amount_paid = gateway_order.get("amount_paid")
    amount_due = gateway_order.get("amount_due")
    attempts = gateway_order.get("attempts")

    if (
        gateway_order.get("status")
        in ("created", "attempted")
        and type(amount_paid) is int
        and amount_paid == 0
        and type(amount_due) is int
        and amount_due == order.amount_minor
        and type(attempts) is int
        and attempts == len(payments)
    ):
        return "RETRY_ALLOWED"

    return "REVIEW_REQUIRED"


def recover_customer_payment(pk, customer):

    payment_service._ensure_gateway_enabled()

    if transaction.get_connection().in_atomic_block:

        raise RuntimeError(
            "Payment recovery requires an independent "
            "transaction boundary."
        )

    # Phase 1: Validate customer ownership and local state.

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

            return _response(
                "PAID",
                "Payment has already been recorded.",
                pk,
            )

        payment_service._validate_payment_eligibility(
            booking
        )

        order = payment_repository.active_payment_order(
            booking.pk
        )

        if order is None:

            return _response(
                "REVIEW_REQUIRED",
                "No active payment order is available "
                "for recovery.",
                pk,
            )

        if (
            order.gateway != "RAZORPAY"
            or order.gateway_mode != settings.PAYMENT_MODE
            or order.currency != settings.PAYMENT_CURRENCY
            or order.amount_minor
            != payment_service._amount_in_minor_units(
                booking.price
            )
        ):

            return _response(
                "REVIEW_REQUIRED",
                "Payment configuration requires review.",
                pk,
            )

        if (
            order.status in (
                PaymentOrder.Status.CREATING,
                PaymentOrder.Status.UNKNOWN,
            )
            or not order.gateway_order_id
        ):

            return _response(
                "PROCESSING",
                "Payment order is awaiting reconciliation. "
                "Please check again later.",
                pk,
            )

    # Phase 2: Contact Razorpay outside the transaction.

    try:

        status = inspect_gateway_payment_order(order)

    except PaymentGatewayError:

        logger.warning(
            "Payment gateway unavailable during recovery "
            "booking_id=%s",
            pk,
        )

        return _response(
            "PROCESSING",
            "Payment status could not be confirmed. "
            "Please check again later.",
            pk,
        )

    except (
        PaymentConflictError,
        PaymentVerificationError,
    ):

        logger.warning(
            "Payment recovery requires review "
            "booking_id=%s",
            pk,
        )

        return _response(
            "REVIEW_REQUIRED",
            "Payment details require verification. "
            "Please do not pay again.",
            pk,
        )

    # Phase 3: Recheck local state after the gateway call.

    with transaction.atomic():

        booking = booking_repository.lock_customer_booking(
            pk,
            customer,
        )

        if booking is None:
            raise RecordNotFound

        if payment_repository.payment_for_booking(booking):

            return _response(
                "PAID",
                "Payment verified successfully.",
                pk,
            )

        current_order = (
            payment_repository.lock_payment_order(
                order.pk
            )
        )

        if (
            current_order is None
            or current_order.gateway_order_id
            != order.gateway_order_id
            or current_order.gateway_mode
            != settings.PAYMENT_MODE
            or current_order.currency
            != settings.PAYMENT_CURRENCY
            or current_order.amount_minor
            != order.amount_minor
            or current_order.status not in (
                PaymentOrder.Status.CREATED,
                PaymentOrder.Status.ATTEMPTED,
            )
            or booking.status
            != Booking.Status.SERVICE_COMPLETED
            or not booking.contractor_id
            or booking.price * 100
            != current_order.amount_minor
        ):

            return _response(
                "REVIEW_REQUIRED",
                "Payment state has changed. "
                "Please check again.",
                pk,
            )

    if status == "RETRY_ALLOWED":

        return _response(
            status,
            "No successful or processing payment was found. "
            "You may retry using the existing payment order.",
            pk,
        )

    if status == "PROCESSING":

        return _response(
            status,
            "Payment confirmation is pending. "
            "Please do not pay again.",
            pk,
        )

    return _response(
        "REVIEW_REQUIRED",
        "Payment status requires further verification.",
        pk,
    )