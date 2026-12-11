from django.conf import settings
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..serializers import BookingSerializer
from ..services import account_service, payment_service
from ..services.service_errors import RecordNotFound, WorkflowError
from .request_helpers import IsCustomer, IsMarketplaceAdmin, service_error_response


@api_view(["POST"])
@permission_classes([IsCustomer])
def demo_payment(request, pk):
    if not settings.DEMO_PAYMENTS_ENABLED:
        return Response({"detail": "Demo payments are disabled."}, status=403)
    try:
        booking = payment_service.record_demo_payment(
            pk, account_service.customer_profile(request.user)
        )
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)
    return Response(BookingSerializer(booking).data)


@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def demo_settlement(request, pk):
    if not settings.DEMO_PAYMENTS_ENABLED:
        return Response({"detail": "Demo settlements are disabled."}, status=403)
    try:
        booking = payment_service.record_demo_settlement(pk)
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)
    return Response(BookingSerializer(booking).data)


class ReviewInput(serializers.Serializer):
    rating = serializers.IntegerField(min_value=1, max_value=5)
    comment = serializers.CharField(max_length=500, required=False, allow_blank=True)


@api_view(["POST"])
@permission_classes([IsCustomer])
def review_booking(request, pk):
    serializer = ReviewInput(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        booking = payment_service.submit_review(
            pk,
            account_service.customer_profile(request.user),
            serializer.validated_data,
        )
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)
    return Response(BookingSerializer(booking).data, status=201)
