import logging

from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from ..exceptions import (
    RecordNotFound,
    PaymentConflictError,
    PaymentVerificationError,
    PaymentGatewayUnavailable,
)

from ..models import (
    PaymentOrder,
)

from ..repositories import (
    booking_repository,
    payment_repository,
)

from . import (
    razorpay_service,
    payment_service,
)


logger = logging.getLogger(__name__)


# =========================================================
# RECONCILIATION CONFIGURATION
# =========================================================

ORDER_PAGE_SIZE = 100

MAX_ORDER_PAGES = 20

STALE_ORDER_MINUTES = 5

ORDER_SEARCH_BEFORE_MINUTES = 5

ORDER_SEARCH_AFTER_MINUTES = 60


# =========================================================
# GATEWAY AVAILABILITY
# =========================================================

def _ensure_gateway_enabled():

    if not settings.RAZORPAY_ENABLED:

        raise PaymentGatewayUnavailable(
            "Payment reconciliation is disabled."
        )


# =========================================================
# VALIDATE GATEWAY ORDER
# =========================================================

def _validate_gateway_order(
    *,
    local_order,
    gateway_order,
):

    gateway_order_id = gateway_order.get("id")

    if (
        not isinstance(gateway_order_id, str)
        or not gateway_order_id.startswith("order_")
        or len(gateway_order_id) > 100
        or not gateway_order_id[6:].isalnum()
    ):

        raise PaymentVerificationError(
            "Invalid recovered gateway order."
        )

    if (
        local_order.gateway_order_id
        and local_order.gateway_order_id != gateway_order_id
    ):

        raise PaymentVerificationError(
            "Gateway order identifier mismatch."
        )

    if gateway_order.get("receipt") != local_order.receipt:

        raise PaymentVerificationError(
            "Gateway order receipt mismatch."
        )

    amount = gateway_order.get("amount")

    if (
        type(amount) is not int
        or amount != local_order.amount_minor
    ):

        raise PaymentVerificationError(
            "Gateway order amount mismatch."
        )

    if gateway_order.get("currency") != local_order.currency:

        raise PaymentVerificationError(
            "Gateway order currency mismatch."
        )

    return gateway_order_id


# =========================================================
# FIND GATEWAY ORDER USING UNIQUE LOCAL RECEIPT
# =========================================================

def _find_gateway_order(local_order):

    search_from = (
        local_order.created_at
        - timedelta(
            minutes=ORDER_SEARCH_BEFORE_MINUTES
        )
    )

    search_to = min(
        timezone.now(),
        local_order.created_at
        + timedelta(
            minutes=ORDER_SEARCH_AFTER_MINUTES
        ),
    )

    from_timestamp = int(
        search_from.timestamp()
    )

    to_timestamp = int(
        search_to.timestamp()
    )

    matches = {}

    for page in range(MAX_ORDER_PAGES):

        items = razorpay_service.list_orders(
            from_timestamp=from_timestamp,
            to_timestamp=to_timestamp,
            count=ORDER_PAGE_SIZE,
            skip=page * ORDER_PAGE_SIZE,
        )

        for item in items:

            if item.get("receipt") != local_order.receipt:
                continue

            gateway_order_id = _validate_gateway_order(
                local_order=local_order,
                gateway_order=item,
            )

            matches[gateway_order_id] = item

            if len(matches) > 1:

                raise PaymentConflictError(
                    "Multiple gateway orders match the receipt."
                )

        if len(items) < ORDER_PAGE_SIZE:

            if not matches:
                return None

            return next(
                iter(matches.values())
            )

    raise PaymentConflictError(
        "Gateway order search limit reached."
    )


# =========================================================
# RECOVER MISSING GATEWAY ORDER IDENTIFIER
# =========================================================

def _attach_recovered_order(
    *,
    local_order,
    gateway_order,
):

    gateway_order_id = _validate_gateway_order(
        local_order=local_order,
        gateway_order=gateway_order,
    )

    with transaction.atomic():

        booking = booking_repository.lock_booking(
            local_order.booking_id
        )

        if booking is None:
            raise RecordNotFound

        current_order = payment_repository.lock_payment_order(
            local_order.pk
        )

        if current_order is None:
            raise RecordNotFound

        if (
            current_order.booking_id != booking.pk
            or current_order.gateway != "RAZORPAY"
            or current_order.gateway_mode != settings.PAYMENT_MODE
        ):

            raise PaymentConflictError(
                "Payment order configuration changed."
            )

        _validate_gateway_order(
            local_order=current_order,
            gateway_order=gateway_order,
        )

        if current_order.status == PaymentOrder.Status.PAID:

            return current_order

        if current_order.gateway_order_id:

            if (
                current_order.gateway_order_id
                != gateway_order_id
            ):

                raise PaymentConflictError(
                    "A different gateway order is already recorded."
                )

            return current_order

        if current_order.status not in (
            PaymentOrder.Status.CREATING,
            PaymentOrder.Status.UNKNOWN,
        ):

            raise PaymentConflictError(
                "Payment order cannot be recovered."
            )

        existing_order = (
            payment_repository.payment_order_by_gateway_id(
                gateway_order_id
            )
        )

        if (
            existing_order is not None
            and existing_order.pk != current_order.pk
        ):

            raise PaymentConflictError(
                "Gateway order belongs to another payment order."
            )

        payment_repository.mark_order_created(
            current_order,
            gateway_order_id,
        )

    logger.info(
        "Payment order recovered payment_order_id=%s",
        local_order.pk,
    )

    return current_order


# =========================================================
# RECONCILE CAPTURED PAYMENT
# =========================================================

def _reconcile_order_payment(local_order):

    gateway_payments = (
        razorpay_service.fetch_order_payments(
            local_order.gateway_order_id
        )
    )

    captured_payments = {}

    for payment in gateway_payments:

        if payment.get("status") != "captured":
            continue

        if payment.get("captured") is not True:

            raise PaymentVerificationError(
                "Inconsistent gateway capture state."
            )

        gateway_payment_id = payment.get("id")

        if (
            not isinstance(gateway_payment_id, str)
            or not gateway_payment_id.startswith("pay_")
            or len(gateway_payment_id) > 100
            or not gateway_payment_id[4:].isalnum()
        ):

            raise PaymentVerificationError(
                "Invalid recovered payment identifier."
            )

        payment_service._validate_captured_payment(
            payment,
            local_order,
            gateway_payment_id,
        )

        captured_payments[gateway_payment_id] = payment

    if not captured_payments:

        return {
            "payment_order_id": str(local_order.pk),
            "status": "awaiting_capture",
        }

    if len(captured_payments) > 1:

        raise PaymentConflictError(
            "Multiple captured payments require investigation."
        )

    gateway_payment_id = next(
        iter(captured_payments)
    )

    # Fetch the latest payment state directly from Razorpay.
    # Do not rely exclusively on the earlier collection response.

    gateway_payment = razorpay_service.fetch_payment(
        gateway_payment_id
    )

    payment_service._validate_captured_payment(
        gateway_payment,
        local_order,
        gateway_payment_id,
    )

    booking = payment_service._record_captured_payment(
        booking_id=local_order.booking_id,
        payment_order_id=local_order.pk,
        gateway_payment=gateway_payment,
    )

    logger.info(
        "Payment reconciled payment_order_id=%s booking_id=%s",
        local_order.pk,
        booking.pk,
    )

    return {
        "payment_order_id": str(local_order.pk),
        "booking_id": booking.pk,
        "status": "payment_recovered",
    }


# =========================================================
# RECONCILE SINGLE PAYMENT ORDER
# =========================================================

def reconcile_payment_order(order_id):

    _ensure_gateway_enabled()

    if transaction.get_connection().in_atomic_block:

        raise RuntimeError(
            "Payment reconciliation must run outside "
            "an existing database transaction."
        )

    local_order = (
        payment_repository.payment_order_for_reconciliation(
            order_id
        )
    )

    if local_order is None:
        raise RecordNotFound

    if local_order.status == PaymentOrder.Status.PAID:

        return {
            "payment_order_id": str(local_order.pk),
            "status": "already_paid",
        }

    if local_order.status not in (
        PaymentOrder.Status.CREATING,
        PaymentOrder.Status.UNKNOWN,
        PaymentOrder.Status.CREATED,
        PaymentOrder.Status.ATTEMPTED,
    ):

        return {
            "payment_order_id": str(local_order.pk),
            "status": "skipped",
        }

    cutoff = timezone.now() - timedelta(
        minutes=STALE_ORDER_MINUTES
    )

    if local_order.updated_at > cutoff:

        return {
            "payment_order_id": str(local_order.pk),
            "status": "not_due",
        }

    if not local_order.gateway_order_id:

        gateway_order = _find_gateway_order(
            local_order
        )

        if gateway_order is None:

            logger.warning(
                "Gateway order remains unresolved "
                "payment_order_id=%s",
                local_order.pk,
            )

            return {
                "payment_order_id": str(local_order.pk),
                "status": "unresolved",
            }

        local_order = _attach_recovered_order(
            local_order=local_order,
            gateway_order=gateway_order,
        )

    else:

        gateway_order = razorpay_service.fetch_order(
            local_order.gateway_order_id
        )

        _validate_gateway_order(
            local_order=local_order,
            gateway_order=gateway_order,
        )

        if local_order.status in (
            PaymentOrder.Status.CREATING,
            PaymentOrder.Status.UNKNOWN,
        ):

            raise PaymentConflictError(
                "Inconsistent local payment order state."
            )

    if local_order.status == PaymentOrder.Status.PAID:

        return {
            "payment_order_id": str(local_order.pk),
            "status": "already_paid",
        }

    return _reconcile_order_payment(
        local_order
    )