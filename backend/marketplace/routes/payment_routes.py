import logging

from django.conf import settings

from rest_framework.decorators import (
    api_view,
    permission_classes,
    authentication_classes,
)

from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from ..request_serializers import (
    ReviewInput,
    PaymentOrderInput,
    PaymentVerificationInput,
)

from ..serializers import BookingSerializer

from ..services import (
    account_service,
    payment_service,
    payment_webhook_service,
)

from ..exceptions import (
    RecordNotFound,
    WorkflowError,
)

from .request_helpers import (
    IsCustomer,
    IsMarketplaceAdmin,
    service_error_response,
)


logger = logging.getLogger(__name__)


# =========================================================
# CREATE PAYMENT ORDER
# =========================================================

@api_view(["POST"])
@permission_classes([IsCustomer])
def create_payment_order(request, pk):

    serializer = PaymentOrderInput(
        data=request.data
    )

    serializer.is_valid(raise_exception=True)

    try:

        customer = account_service.customer_profile(
            request.user
        )

        result = payment_service.create_payment_order(
            pk=pk,
            customer=customer,
            idempotency_key=serializer.validated_data[
                "idempotency_key"
            ],
        )

    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)

    return Response(result, status=200)


# =========================================================
# VERIFY CUSTOMER PAYMENT
# =========================================================

@api_view(["POST"])
@permission_classes([IsCustomer])
def verify_payment(request, pk):

    serializer = PaymentVerificationInput(
        data=request.data
    )

    serializer.is_valid(raise_exception=True)

    try:

        customer = account_service.customer_profile(
            request.user
        )

        booking = payment_service.verify_customer_payment(
            pk=pk,
            customer=customer,
            **serializer.validated_data,
        )

    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)

    return Response(
        BookingSerializer(booking).data,
        status=200,
    )


# =========================================================
# RAZORPAY WEBHOOK
# =========================================================

@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
def razorpay_webhook(request):

    try:

        result = (
            payment_webhook_service.receive_webhook(
                raw_body=request.body,
                signature=request.headers.get(
                    "X-Razorpay-Signature", ""
                ),
                event_id=request.headers.get(
                    "X-Razorpay-Event-Id", ""
                ),
            )
        )

    except WorkflowError as error:
        return service_error_response(error)

    return Response(result, status=200)


# =========================================================
# EXISTING DEMO PAYMENT
# =========================================================

@api_view(["POST"])
@permission_classes([IsCustomer])
def demo_payment(request, pk):

    if not settings.DEMO_PAYMENTS_ENABLED:
        return Response(
            {"detail": "Demo payments are disabled."},
            status=403,
        )

    try:

        booking = payment_service.record_demo_payment(
            pk,
            account_service.customer_profile(
                request.user
            ),
        )

    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)

    return Response(
        BookingSerializer(booking).data
    )


# =========================================================
# EXISTING DEMO SETTLEMENT
# =========================================================

@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def demo_settlement(request, pk):

    if not settings.DEMO_PAYMENTS_ENABLED:
        return Response(
            {"detail": "Demo settlements are disabled."},
            status=403,
        )

    try:

        booking = payment_service.record_demo_settlement(
            pk
        )

    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)

    return Response(
        BookingSerializer(booking).data
    )


# =========================================================
# EXISTING CUSTOMER REVIEW
# =========================================================

@api_view(["POST"])
@permission_classes([IsCustomer])
def review_booking(request, pk):

    serializer = ReviewInput(data=request.data)
    serializer.is_valid(raise_exception=True)

    try:

        booking = payment_service.submit_review(
            pk,
            account_service.customer_profile(
                request.user
            ),
            serializer.validated_data,
        )

    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)

    return Response(
        BookingSerializer(booking).data,
        status=201,
    )