import hashlib
import hmac
import logging
from contextlib import contextmanager

import razorpay
import requests

from django.conf import settings

from razorpay.errors import (
    BadRequestError,
    GatewayError,
    ServerError,
)

from ..exceptions import (
    PaymentGatewayError,
    PaymentGatewayUnavailable,
    PaymentGatewayTimeout,
    PaymentVerificationError,
)


logger = logging.getLogger(__name__)


# =========================================================
# RAZORPAY CLIENT
# =========================================================

@contextmanager
def _gateway_client():

    if not settings.RAZORPAY_ENABLED:
        raise PaymentGatewayUnavailable(
            "Online payments are currently disabled."
        )

    with requests.Session() as session:

        client = razorpay.Client(
            session=session,
            auth=(
                settings.RAZORPAY_KEY_ID,
                settings.RAZORPAY_KEY_SECRET,
            ),
        )

        # Never blindly retry gateway order creation.
        client.retry_enabled = False

        yield client


# =========================================================
# GATEWAY REQUEST HANDLING
# =========================================================

def _execute(operation, callback):

    try:
        with _gateway_client() as client:
            response = callback(client)

        if not isinstance(response, dict):
            logger.error(
                "Invalid gateway response operation=%s",
                operation,
            )

            raise PaymentGatewayError(
                "Invalid payment gateway response."
            )

        return response

    except requests.exceptions.Timeout as exc:

        logger.warning(
            "Gateway timeout operation=%s",
            operation,
        )

        raise PaymentGatewayTimeout() from exc

    except requests.exceptions.ConnectionError as exc:

        logger.warning(
            "Gateway connection failure operation=%s",
            operation,
        )

        raise PaymentGatewayUnavailable() from exc

    except BadRequestError as exc:

        logger.warning(
            "Gateway rejected request operation=%s",
            operation,
        )

        raise PaymentGatewayError(
            "Payment gateway rejected the request."
        ) from exc

    except (GatewayError, ServerError) as exc:

        logger.error(
            "Gateway service failure operation=%s",
            operation,
        )

        raise PaymentGatewayError() from exc

    except (requests.exceptions.RequestException, ValueError) as exc:

        logger.error(
            "Gateway communication failure operation=%s",
            operation,
        )

        raise PaymentGatewayError() from exc


# =========================================================
# CREATE RAZORPAY ORDER
# =========================================================

def create_order(
    *,
    amount_minor,
    receipt,
    booking_reference,
):

    if (
        isinstance(amount_minor, bool)
        or not isinstance(amount_minor, int)
        or amount_minor <= 0
    ):
        raise PaymentVerificationError(
            "Invalid payment amount."
        )

    if not receipt or len(receipt) > 40:
        raise PaymentVerificationError(
            "Invalid payment receipt."
        )

    payload = {
        "amount": amount_minor,
        "currency": settings.PAYMENT_CURRENCY,
        "receipt": receipt,
        "partial_payment": False,
        "notes": {
            "booking_reference": str(booking_reference),
        },
    }

    response = _execute(
        "create_order",
        lambda client: client.order.create(
            data=payload,
            timeout=settings.RAZORPAY_TIMEOUT_SECONDS,
        ),
    )

    gateway_order_id = response.get("id")

    if (
        not isinstance(gateway_order_id, str)
        or not gateway_order_id.startswith("order_")
        or len(gateway_order_id) > 100
        or response.get("amount") != amount_minor
        or response.get("currency")
        != settings.PAYMENT_CURRENCY
        or response.get("receipt") != receipt
    ):
        logger.error(
            "Gateway order response validation failed"
        )

        raise PaymentGatewayError(
            "Gateway order details could not be validated."
        )

    logger.info(
        "Gateway order created booking_reference=%s",
        booking_reference,
    )

    return response


# =========================================================
# FETCH RAZORPAY ORDER
# =========================================================

def fetch_order(gateway_order_id):

    if (
        not isinstance(gateway_order_id, str)
        or not gateway_order_id.startswith("order_")
        or len(gateway_order_id) > 100
        or not gateway_order_id[6:].isalnum()
    ):
        raise PaymentVerificationError(
            "Invalid gateway order identifier."
        )

    return _execute(
        "fetch_order",
        lambda client: client.order.fetch(
            gateway_order_id,
            timeout=settings.RAZORPAY_TIMEOUT_SECONDS,
        ),
    )


# =========================================================
# FETCH RAZORPAY PAYMENT
# =========================================================

def fetch_payment(gateway_payment_id):

    if (
        not isinstance(gateway_payment_id, str)
        or not gateway_payment_id.startswith("pay_")
        or len(gateway_payment_id) > 100
        or not gateway_payment_id[4:].isalnum()
    ):
        raise PaymentVerificationError(
            "Invalid gateway payment identifier."
        )

    return _execute(
        "fetch_payment",
        lambda client: client.payment.fetch(
            gateway_payment_id,
            timeout=settings.RAZORPAY_TIMEOUT_SECONDS,
        ),
    )


# =========================================================
# SIGNATURE VALIDATION
# =========================================================

def _validate_signature(
    *,
    message,
    secret,
    signature,
):

    if not secret:
        raise PaymentGatewayUnavailable(
            "Payment verification is unavailable."
        )

    if (
        not isinstance(signature, str)
        or len(signature) != 64
        or any(
            char not in "0123456789abcdefABCDEF"
            for char in signature
        )
    ):
        raise PaymentVerificationError(
            "Invalid payment signature."
        )

    expected_signature = hmac.new(
        key=secret.encode("utf-8"),
        msg=message,
        digestmod=hashlib.sha256,
    ).hexdigest()

    if not hmac.compare_digest(
        expected_signature,
        signature.lower(),
    ):
        logger.warning(
            "Payment signature verification failed"
        )

        raise PaymentVerificationError(
            "Payment signature verification failed."
        )

    return True


# =========================================================
# VERIFY CHECKOUT SIGNATURE
# =========================================================

def verify_payment_signature(
    *,
    gateway_order_id,
    gateway_payment_id,
    signature,
):

    if not settings.RAZORPAY_ENABLED:
        raise PaymentGatewayUnavailable()

    if (
        not isinstance(gateway_order_id, str)
        or not gateway_order_id.startswith("order_")
        or not isinstance(gateway_payment_id, str)
        or not gateway_payment_id.startswith("pay_")
    ):
        raise PaymentVerificationError(
            "Invalid payment identifiers."
        )

    message = (
        f"{gateway_order_id}|{gateway_payment_id}"
    ).encode("utf-8")

    return _validate_signature(
        message=message,
        secret=settings.RAZORPAY_KEY_SECRET,
        signature=signature,
    )


# =========================================================
# VERIFY WEBHOOK SIGNATURE
# =========================================================

def verify_webhook_signature(
    *,
    raw_body,
    signature,
):

    if not settings.RAZORPAY_ENABLED:
        raise PaymentGatewayUnavailable()

    if not isinstance(raw_body, bytes):
        raise PaymentVerificationError(
            "Invalid webhook request body."
        )

    return _validate_signature(
        message=raw_body,
        secret=settings.RAZORPAY_WEBHOOK_SECRET,
        signature=signature,
    )
    
    
# =========================================================
# PAYMENT RECONCILIATION — FETCH ORDERS
# =========================================================

def list_orders(
    *,
    from_timestamp,
    to_timestamp,
    count=100,
    skip=0,
):

    if (
        type(from_timestamp) is not int
        or type(to_timestamp) is not int
        or from_timestamp < 0
        or to_timestamp < from_timestamp
    ):

        raise PaymentVerificationError(
            "Invalid gateway order search time range."
        )

    if (
        type(count) is not int
        or not 1 <= count <= 100
    ):

        raise PaymentVerificationError(
            "Order page size must be between 1 and 100."
        )

    if type(skip) is not int or skip < 0:

        raise PaymentVerificationError(
            "Invalid gateway order pagination offset."
        )

    payload = {
        "from": from_timestamp,
        "to": to_timestamp,
        "count": count,
        "skip": skip,
    }

    response = _execute(
        "list_orders",
        lambda client: client.order.all(
            data=payload,
            timeout=settings.RAZORPAY_TIMEOUT_SECONDS,
        ),
    )

    items = response.get("items")

    if (
        not isinstance(items, list)
        or not all(
            isinstance(item, dict)
            for item in items
        )
    ):

        raise PaymentGatewayError(
            "Invalid gateway order collection response."
        )

    return items
# =========================================================
# PAYMENT RECONCILIATION — FETCH ORDER PAYMENTS
# =========================================================

def fetch_order_payments(gateway_order_id):

    if (
        not isinstance(gateway_order_id, str)
        or not gateway_order_id.startswith("order_")
        or len(gateway_order_id) > 100
        or not gateway_order_id[6:].isalnum()
    ):

        raise PaymentVerificationError(
            "Invalid gateway order ID."
        )

    response = _execute(
        "fetch_order_payments",
        lambda client: client.order.payments(
            gateway_order_id,
            timeout=settings.RAZORPAY_TIMEOUT_SECONDS,
        ),
    )

    items = response.get("items")

    if (
        not isinstance(items, list)
        or not all(
            isinstance(item, dict)
            for item in items
        )
    ):

        raise PaymentGatewayError(
            "Invalid gateway payment collection response."
        )

    return items