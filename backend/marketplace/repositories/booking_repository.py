from ..models import Booking, calculate_commission


def customer_bookings(customer):
    return (
        Booking.objects
        .filter(customer=customer)
        .select_related("service")
        .order_by("-created_at")
    )


def lock_customer_booking(pk, customer):
    return (
        Booking.objects
        .select_for_update()
        .filter(pk=pk, customer=customer)
        .first()
    )


def lock_booking(pk):
    return (
        Booking.objects
        .select_for_update()
        .select_related("service")
        .filter(pk=pk)
        .first()
    )


def save_booking(booking, fields):
    booking.save(update_fields=fields)


def create_booking(validated_data):
    service = validated_data["service"]

    commission = calculate_commission(
        service.price,
        service.commission_percent
    )

    return Booking.objects.create(
        price=service.price,
        specifications=(
            service.specifications or service.description
        ),
        commission_percent=service.commission_percent,
        commission_amount=commission,
        provider_amount=service.price - commission,
        **validated_data,
    )


def change_assignment_statuses(
    booking,
    statuses,
    new_status,
    contractor=None
):
    assignments = booking.assignment_history.filter(
        status__in=statuses
    )

    if contractor is not None:
        assignments = assignments.filter(
            contractor=contractor
        )

    assignments.update(status=new_status)