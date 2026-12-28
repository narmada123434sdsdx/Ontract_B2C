from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..exceptions import RecordNotFound, WorkflowError
from ..services import customer_service, reschedule_service
from .request_helpers import IsCustomer, service_error_response


class RescheduleSlotQuery(serializers.Serializer):
    date = serializers.DateField()


class RescheduleBookingRequest(serializers.Serializer):
    scheduled_date = serializers.DateField()
    scheduled_time = serializers.TimeField()
    expected_scheduled_date = serializers.DateField()
    expected_scheduled_time = serializers.TimeField()


@api_view(["GET", "POST"])
@permission_classes([IsCustomer])
def reschedule_booking(request, pk):
    customer = customer_service.customer_profile(request.user)

    try:
        if request.method == "GET":
            query = RescheduleSlotQuery(data=request.query_params)
            query.is_valid(raise_exception=True)
            return Response(
                reschedule_service.reschedule_slots(
                    pk, customer, query.validated_data["date"],
                )
            )

        serializer = RescheduleBookingRequest(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        booking = reschedule_service.reschedule_booking(
            pk,
            customer,
            data["scheduled_date"],
            data["scheduled_time"],
            data["expected_scheduled_date"],
            data["expected_scheduled_time"],
        )
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)

    return Response({
        "booking_id": booking.pk,
        "booking_reference": booking.booking_reference,
        "scheduled_date": booking.scheduled_date.isoformat(),
        "scheduled_time": booking.scheduled_time.isoformat(),
        "status": booking.status,
        "detail": "Booking rescheduled successfully.",
    })
