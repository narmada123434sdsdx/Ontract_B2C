from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..request_serializers import CartCheckoutSerializer
from ..services import cart_service, customer_service
from ..exceptions import WorkflowError
from .request_helpers import IsCustomer


@api_view(["POST"])
@permission_classes([IsCustomer])
def checkout_cart(request):
    serializer = CartCheckoutSerializer(data=request.data)
    if not serializer.is_valid():
        return Response({
            "detail": "Please check the selected services, dates, times, address and phone.",
            "errors": serializer.errors,
        }, status=400)

    customer = customer_service.customer_profile(request.user)
    try:
        order, bookings, created = cart_service.checkout(
            customer, serializer.validated_data
        )
    except WorkflowError as error:
        return Response({"detail": error.detail}, status=error.status_code)

    return Response({
        "order_id": order.pk,
        "order_reference": f"ORD-{order.pk:05d}",
        "booking_ids": [booking.pk for booking in bookings],
        "total": str(sum(booking.price for booking in bookings)),
    }, status=201 if created else 200)
