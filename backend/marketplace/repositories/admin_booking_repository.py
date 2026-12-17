from django.db.models import Prefetch

from ..models import Booking, BookingAssignment


def get_booking_details(pk):
    return (
        Booking.objects.select_related(
            "customer",
            "service__category",
            "contractor",
            "payment",
            "settlement",
            "review",
        )
        .prefetch_related(
            Prefetch(
                "assignment_history",
                queryset=BookingAssignment.objects
                .select_related("contractor")
                .order_by("created_at", "pk"),
            )
        )
        .filter(pk=pk)
        .first()
    )