from uuid import uuid4

from ..models import Booking, Payment, ProviderSettlement, Review


def payment_for_booking(booking):
    return Payment.objects.filter(booking=booking).first()


def create_payment(booking):
    return Payment.objects.create(booking=booking, amount=booking.price, reference=uuid4())


def settlement_for_booking(booking):
    return ProviderSettlement.objects.filter(booking=booking).first()


def create_settlement(booking):
    return ProviderSettlement.objects.create(
        booking=booking,
        contractor_id=booking.contractor_id,
        amount=booking.provider_amount,
        commission=booking.commission_amount,
    )


def review_for_booking(booking):
    return Review.objects.filter(booking=booking).first()


def create_review(booking, validated_data):
    return Review.objects.create(booking=booking, **validated_data)


def booking_with_payment_data(pk):
    return Booking.objects.select_related(
        "service", "payment", "settlement", "review"
    ).get(pk=pk)


