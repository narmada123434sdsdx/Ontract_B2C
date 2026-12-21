from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..request_serializers import SlotQuery
from ..models import Booking, Service
from ..services import availability_service
from ..exceptions import WorkflowError
from .request_helpers import IsCustomer, IsMarketplaceAdmin, service_error_response


@api_view(["GET"])
@permission_classes([IsCustomer])
def available_slots(request, pk):
    query = SlotQuery(data=request.query_params)
    query.is_valid(raise_exception=True)
    service = Service.objects.filter(pk=pk, active=True).first()
    if service is None:
        return Response({"detail": "This service is unavailable."}, status=404)
    day = query.validated_data["date"]
    try:
        slots = availability_service.service_slots(service, day)
    except WorkflowError as error:
        return service_error_response(error)
    return Response({
        "service": service.pk,
        "date": day.isoformat(),
        "duration_minutes": service.duration_minutes,
        "reserved": False,
        "slots": slots,
    })


@api_view(["GET"])
@permission_classes([IsMarketplaceAdmin])
def available_contractors(request, pk):
    booking = Booking.objects.select_related("service").filter(pk=pk).first()
    if booking is None:
        return Response({"detail": "Booking not found."}, status=404)
    return Response([
        {"id": contractor.pk, "name": str(contractor)}
        for contractor in availability_service.booking_candidates(booking)
    ])
