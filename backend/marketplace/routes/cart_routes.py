from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..services import cart_service, customer_service
from ..services.service_errors import WorkflowError
from .request_helpers import IsCustomer


class CartItemSerializer(serializers.Serializer):
    service = serializers.IntegerField(min_value=1)
    scheduled_date = serializers.DateField()
    scheduled_time = serializers.TimeField()
    expected_price = serializers.DecimalField(
        max_digits=10, decimal_places=2, min_value=0
    )


class CartCheckoutSerializer(serializers.Serializer):
    request_id = serializers.UUIDField()
    address = serializers.CharField(min_length=10, max_length=300)
    phone = serializers.RegexField(r"^[0-9]{10}$")
    items = CartItemSerializer(many=True, allow_empty=False, max_length=10)

    def validate_items(self, items):
        if len({item["service"] for item in items}) != len(items):
            raise serializers.ValidationError("Select each service only once.")
        return items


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
