import hashlib
import json
import logging

from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from ..models import PaymentWebhookEvent, ProviderSettlement, Contractor

from ..repositories import payment_repository

from ..exceptions import (
    RecordNotFound,
    WorkflowError,
    PaymentConflictError,
    PaymentVerificationError,
    PaymentGatewayUnavailable,
)

from . import (
    razorpay_service,
    payment_service,
)


logger = logging.getLogger(__name__)

MAX_WEBHOOK_BODY_BYTES = 256 * 1024

SUPPORTED_EVENTS = {
    "payment.captured",
    "transfer.processed",
    "transfer.failed",
    "product.route.under_review",
    "product.route.needs_clarification",
    "product.route.activated",
}


# =========================================================
# WEBHOOK INPUT VALIDATION
# =========================================================

def _validate_request(raw_body, event_id):

    if not settings.RAZORPAY_ENABLED:
        raise PaymentGatewayUnavailable(
            "Online payments are currently disabled."
        )

    if (
        not isinstance(raw_body, bytes)
        or not raw_body
    ):
        raise PaymentVerificationError(
            "Invalid webhook request."
        )

    if len(raw_body) > MAX_WEBHOOK_BODY_BYTES:
        raise WorkflowError(
            "Webhook request is too large.",
            status_code=413,
        )

    if (
        not isinstance(event_id, str)
        or not event_id.strip()
        or len(event_id) > 150
    ):
        raise PaymentVerificationError(
            "Invalid webhook event identifier."
        )


# =========================================================
# PARSE VERIFIED WEBHOOK
# =========================================================

def _parse_webhook(raw_body):

    try:

        data = json.loads(
            raw_body.decode("utf-8")
        )

    except (
        ValueError,
        UnicodeDecodeError,
        RecursionError,
    ) as error:

        raise PaymentVerificationError(
            "Invalid webhook JSON."
        ) from error

    if not isinstance(data, dict):
        raise PaymentVerificationError(
            "Invalid webhook payload."
        )

    event_type = data.get("event")

    if (
        not isinstance(event_type, str)
        or not event_type
        or len(event_type) > 100
    ):
        raise PaymentVerificationError(
            "Invalid webhook event type."
        )

    return event_type, data


# =========================================================
# SANITIZE PAYMENT DATA
# =========================================================

def _sanitize_payment_payload(data):

    try:

        payment = data["payload"]["payment"]["entity"]

    except (KeyError, TypeError) as error:

        raise PaymentVerificationError(
            "Payment entity is missing."
        ) from error

    if not isinstance(payment, dict):
        raise PaymentVerificationError(
            "Invalid payment entity."
        )

    payment_id = payment.get("id")
    order_id = payment.get("order_id")
    amount = payment.get("amount")
    currency = payment.get("currency")
    method = payment.get("method") or ""
    refunded = payment.get("amount_refunded", 0)

    if (
        not isinstance(payment_id, str)
        or not payment_id.startswith("pay_")
        or len(payment_id) > 100
        or not payment_id[4:].isalnum()
    ):
        raise PaymentVerificationError(
            "Invalid gateway payment identifier."
        )

    if (
        not isinstance(order_id, str)
        or not order_id.startswith("order_")
        or len(order_id) > 100
        or not order_id[6:].isalnum()
    ):
        raise PaymentVerificationError(
            "Invalid gateway order identifier."
        )

    if (
        type(amount) is not int
        or amount <= 0
        or amount > 9223372036854775807
    ):
        raise PaymentVerificationError(
            "Invalid payment amount."
        )

    if currency != settings.PAYMENT_CURRENCY:
        raise PaymentVerificationError(
            "Invalid payment currency."
        )

    if (
        payment.get("status") != "captured"
        or payment.get("captured") is not True
    ):
        raise PaymentVerificationError(
            "Invalid captured payment state."
        )

    if (
        type(refunded) is not int
        or refunded < 0
        or refunded > amount
    ):
        raise PaymentVerificationError(
            "Invalid refunded amount."
        )

    if not isinstance(method, str):
        raise PaymentVerificationError(
            "Invalid payment method."
        )

    # Never persist card details, email, phone,
    # customer notes or the complete gateway payload.

    return {
        "id": payment_id,
        "order_id": order_id,
        "amount": amount,
        "currency": currency,
        "status": "captured",
        "captured": True,
        "method": method[:30],
        "amount_refunded": refunded,
    }


# =========================================================
# RECEIVE WEBHOOK
# =========================================================

def receive_webhook(
    *,
    raw_body,
    signature,
    event_id,
):

    _validate_request(
        raw_body,
        event_id,
    )

    # Verify the original raw bytes before parsing JSON.

    razorpay_service.verify_webhook_signature(
        raw_body=raw_body,
        signature=signature,
    )

    event_type, data = _parse_webhook(raw_body)

    payload_hash = hashlib.sha256(
        raw_body
    ).hexdigest()

    if event_type in SUPPORTED_EVENTS:

        if event_type.startswith("transfer."):
            try:
                transfer = data["payload"]["transfer"]["entity"]
                transfer_id = transfer["id"]
                status = transfer["status"]
                if (not isinstance(transfer_id, str) or not transfer_id.startswith("trf_")
                        or status not in ("processed", "failed")):
                    raise ValueError
                payload = {"id": transfer_id, "status": status}
            except (KeyError, TypeError, ValueError) as error:
                raise PaymentVerificationError("Invalid Route transfer webhook payload.") from error
        elif event_type.startswith("product.route."):
            account_id = data.get("account_id")
            if not isinstance(account_id, str) or not account_id.startswith("acc_"):
                raise PaymentVerificationError("Invalid Route account webhook payload.")
            payload = {"account_id": account_id}
        else:
            payload = _sanitize_payment_payload(data)

        initial_status = (
            PaymentWebhookEvent.Status.PENDING
        )

    else:

        payload = {}

        initial_status = (
            PaymentWebhookEvent.Status.IGNORED
        )

    # Persist the event before processing it.

    with transaction.atomic():

        event, created = (
            payment_repository.store_webhook_event(
                gateway_mode=settings.PAYMENT_MODE,
                event_id=event_id,
                event_type=event_type,
                payload=payload,
                payload_hash=payload_hash,
                status=initial_status,
            )
        )

        if (
            not created
            and event.payload_hash != payload_hash
        ):
            logger.warning(
                "Webhook event payload mismatch "
                "event_pk=%s",
                event.pk,
            )

            raise PaymentConflictError(
                "Webhook event identifier conflict."
            )

        event_pk = event.pk

    if initial_status == (
        PaymentWebhookEvent.Status.IGNORED
    ):
        return {
            "received": True,
            "status": "ignored",
        }

    return process_webhook_event(event_pk)


# =========================================================
# PROCESS CAPTURED PAYMENT EVENT
# =========================================================

def process_webhook_event(event_pk):

    try:

        with transaction.atomic():

            event = (
                payment_repository.lock_webhook_event(
                    event_pk
                )
            )

            if event is None:
                raise RecordNotFound

            if event.status == (
                PaymentWebhookEvent.Status.PROCESSED
            ):
                return {
                    "received": True,
                    "status": "already_processed",
                }

            if event.status == (
                PaymentWebhookEvent.Status.IGNORED
            ):
                return {
                    "received": True,
                    "status": "ignored",
                }

            if (
                event.gateway != "RAZORPAY"
                or event.gateway_mode
                != settings.PAYMENT_MODE
            ):
                raise PaymentConflictError(
                    "Webhook gateway configuration mismatch."
                )

            if event.event_type in ("transfer.processed", "transfer.failed"):
                status = "CLEARED" if event.event_type == "transfer.processed" else "FAILED"
                updated = ProviderSettlement.objects.filter(
                    gateway_transfer_id=event.payload["id"], mode="RAZORPAY_ROUTE"
                ).update(transfer_status=status, transfer_error="" if status == "CLEARED" else "Razorpay marked this transfer failed.", updated_at=timezone.now())
                if not updated:
                    raise PaymentConflictError("Route transfer requires reconciliation.")
                event.status = PaymentWebhookEvent.Status.PROCESSED
                event.processed_at = timezone.now()
                event.save(update_fields=["status", "processed_at"])
                return {"received": True, "status": "processed"}

            if event.event_type.startswith("product.route."):
                status = {
                    "product.route.activated": "ACTIVATED",
                    "product.route.under_review": "VERIFICATION_PENDING",
                    "product.route.needs_clarification": "NEEDS_CLARIFICATION",
                }[event.event_type]
                updated = Contractor.objects.filter(razorpay_account_id=event.payload["account_id"]).update(razorpay_account_status=status)
                if not updated:
                    raise PaymentConflictError("Route account requires reconciliation.")
                event.status = PaymentWebhookEvent.Status.PROCESSED
                event.processed_at = timezone.now()
                event.save(update_fields=["status", "processed_at"])
                return {"received": True, "status": "processed"}

            if event.event_type != "payment.captured":
                raise PaymentConflictError(
                    "Unsupported payment event."
                )

            gateway_payment = event.payload

            order = (
                payment_repository
                .payment_order_by_gateway_id(
                    gateway_payment["order_id"]
                )
            )

            if order is None:
                raise PaymentConflictError(
                    "Payment order requires reconciliation."
                )

            payment_service._record_captured_payment(
                booking_id=order.booking_id,
                payment_order_id=order.pk,
                gateway_payment=gateway_payment,
            )

            payment_repository.mark_webhook_processed(
                event
            )

        logger.info(
            "Payment webhook processed event_pk=%s",
            event_pk,
        )

        return {
            "received": True,
            "status": "processed",
        }

    except Exception as error:

        # The processing transaction has rolled back.
        # Persist failure information separately.

        with transaction.atomic():

            event = (
                payment_repository.lock_webhook_event(
                    event_pk
                )
            )

            if event is not None and event.status not in (
                PaymentWebhookEvent.Status.PROCESSED,
                PaymentWebhookEvent.Status.IGNORED,
            ):

                retry_delay = min(
                    3600,
                    30 * (2 ** min(event.attempts, 7)),
                )

                payment_repository.mark_webhook_failed(
                    event,
                    error_code=type(error).__name__,
                    next_attempt_at=(
                        timezone.now()
                        + timedelta(seconds=retry_delay)
                    ),
                )

        logger.error(
            "Payment webhook processing failed "
            "event_pk=%s error_type=%s",
            event_pk,
            type(error).__name__,
        )

        # Return a non-2xx response so Razorpay can retry.

        raise PaymentGatewayUnavailable(
            "Webhook processing requires retry."
        ) from error
