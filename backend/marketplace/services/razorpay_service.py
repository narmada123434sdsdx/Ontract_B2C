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


def create_payment_transfer(*, payment_id, account_id, amount_minor, reference):
    """Create a Route transfer from a captured customer payment."""
    if not payment_id.startswith("pay_") or not account_id.startswith("acc_"):
        raise PaymentVerificationError("Invalid Razorpay payment or linked account identifier.")
    if isinstance(amount_minor, bool) or not isinstance(amount_minor, int) or amount_minor <= 0:
        raise PaymentVerificationError("Invalid contractor transfer amount.")
    payload = {
        "transfers": [{
            "account": account_id,
            "amount": amount_minor,
            "currency": settings.PAYMENT_CURRENCY,
            "notes": {"ontract_reference": str(reference)[:80]},
        }],
    }
    response = _execute(
        "create_route_transfer",
        lambda client: client.payment.transfer(payment_id, payload),
    )
    transfers = response.get("items") or response.get("transfers") or []
    if not transfers and isinstance(response.get("id"), str):
        transfers = [response]
    if not transfers or not isinstance(transfers[0], dict):
        raise PaymentGatewayError("Razorpay did not return a transfer record.")
    transfer = transfers[0]
    transfer_id = transfer.get("id")
    if not isinstance(transfer_id, str) or not transfer_id.startswith("trf_"):
        raise PaymentGatewayError("Razorpay returned an invalid transfer reference.")
    return transfer


def create_route_linked_account(*, contractor, beneficiary_name, account_number, ifsc, idempotency_key):
    """Submit bank settlement details directly to Razorpay Route; do not persist them locally."""
    if settings.PAYOUT_PROVIDER == "mock":
        return {
            "id": f"mock_acc_{contractor.pk}_{str(idempotency_key).replace('-', '')[:8]}",
            "status": "ACTIVATED",
            "last4": account_number[-4:],
            "ifsc": ifsc.upper(),
        }
    if not settings.RAZORPAY_ENABLED:
        raise PaymentGatewayUnavailable("Razorpay Route is not configured.")
    payload = {
        "type": "route",
        "tnc_accepted": True,
        "reference_id": f"ontract-contractor-{contractor.pk}",
        "legal_business_name": beneficiary_name,
        "business_type": "individual",
        "email": contractor.user.email,
        "phone": contractor.phone,
        "settlement_accounts": [{
            "method": "bank_account",
            "bank_account": {
                "account_number": account_number,
                "beneficiary_name": beneficiary_name,
                "code_type": "ifsc",
                "code": ifsc,
                "currency": "INR",
                "is_default": True,
            },
        }],
    }
    try:
        response = requests.post(
            "https://api.razorpay.com/v2/accounts",
            auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET),
            headers={"Idempotency-Key": str(idempotency_key), "Content-Type": "application/json"},
            json=payload,
            timeout=settings.RAZORPAY_TIMEOUT_SECONDS,
        )
        if response.status_code >= 400:
            code = ""
            reason = ""
            try:
                gateway_error = response.json().get("error", {})
                code = str(gateway_error.get("code") or "")[:80]
                reason = str(gateway_error.get("description") or gateway_error.get("reason") or "")[:240]
                field = str(gateway_error.get("field") or "")[:80]
                if field:
                    reason = f"{reason} ({field})" if reason else f"Invalid field: {field}"
            except (ValueError, AttributeError):
                pass
            if account_number:
                reason = reason.replace(account_number, "[redacted]")
            logger.warning("Route linked account request rejected status=%s code=%s contractor_id=%s", response.status_code, code or "unknown", contractor.pk)
            if response.status_code == 403:
                detail = "Razorpay denied linked-account onboarding. Route may not be enabled or approved for this merchant account. Contact Razorpay support to confirm Route access in Test Mode."
            elif response.status_code == 401:
                detail = "Razorpay rejected the API credentials. Confirm that the configured Test Mode key ID and secret belong to the same account."
            else:
                detail = f"Razorpay rejected the linked account: {reason}" if reason else "Razorpay rejected the linked account. Check Route setup and bank details."
            raise PaymentGatewayError(detail[:320])
        data = response.json()
    except requests.exceptions.Timeout as error:
        raise PaymentGatewayTimeout("Razorpay onboarding timed out; check Route before resubmitting.") from error
    except requests.exceptions.RequestException as error:
        raise PaymentGatewayUnavailable("Razorpay onboarding is temporarily unavailable.") from error
    except ValueError as error:
        raise PaymentGatewayError("Razorpay returned an invalid onboarding response.") from error
    account_id = data.get("id")
    product = data.get("product_config") or {}
    accounts = (product.get("active_configuration") or {}).get("settlement_accounts") or []
    bank = (accounts[0].get("bank_account") or {}) if accounts else {}
    returned_account = str(bank.get("account_number") or "")
    status = "ACTIVATED" if product.get("activation_status") == "activated" and accounts and accounts[0].get("verification_status") == "verified" else "VERIFICATION_PENDING"
    if not isinstance(account_id, str) or not account_id.startswith("acc_"):
        raise PaymentGatewayError("Razorpay did not return a valid linked account reference.")
    return {"id": account_id, "status": status, "last4": returned_account[-4:] if returned_account else account_number[-4:], "ifsc": ifsc}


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
