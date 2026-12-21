class RecordNotFound(Exception):
    """Requested database record does not exist."""

    pass


class WorkflowError(Exception):
    """Business workflow validation failure."""

    def __init__(self, detail, status_code=400):
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


class PaymentGatewayError(WorkflowError):
    """Base exception for payment gateway failures."""

    def __init__(
        self,
        detail="Payment gateway request failed.",
        status_code=502,
    ):
        super().__init__(detail, status_code)


class PaymentGatewayUnavailable(PaymentGatewayError):
    """Payment gateway is unavailable or disabled."""

    def __init__(
        self,
        detail="Payment gateway is temporarily unavailable.",
    ):
        super().__init__(
            detail=detail,
            status_code=503,
        )


class PaymentGatewayTimeout(PaymentGatewayError):
    """Gateway request timed out; outcome may be unknown."""

    def __init__(
        self,
        detail="Payment gateway response timed out.",
    ):
        super().__init__(
            detail=detail,
            status_code=504,
        )


class PaymentVerificationError(WorkflowError):
    """Payment authenticity or transaction validation failed."""

    def __init__(
        self,
        detail="Payment verification failed.",
    ):
        super().__init__(
            detail=detail,
            status_code=400,
        )


class PaymentConflictError(WorkflowError):
    """Payment conflicts with the current transaction state."""

    def __init__(
        self,
        detail="Payment transaction conflict.",
    ):
        super().__init__(
            detail=detail,
            status_code=409,
        )