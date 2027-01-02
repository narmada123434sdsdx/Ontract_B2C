import hashlib
import json
import uuid

from django.db import transaction
from django.db.models import (
    Avg,
    Count,
    FloatField,
    IntegerField,
    OuterRef,
    Prefetch,
    Subquery,
)

from ..models import (
    AutoAssignmentRun,
    Booking,
    BookingAssignment,
    BookingOrder,
    Review,
    calculate_commission,
)


CATEGORY_PREFIXES = {
    "electrician": "ELE",
    "electrical": "ELE",
    "cleaning": "CLN",
    "plumbing": "PLB",
    "plumber": "PLB",
    "ac repair": "ACR",
    "carpentry": "CAR",
    "carpenter": "CAR",
    "painting": "PNT",
    "painter": "PNT",
}


def category_prefix(service):
    name = service.category.name.strip().casefold()
    return CATEGORY_PREFIXES.get(name, f"CAT{service.category_id}")


def contractor_reviews():
    """Reviews attributable to the contractor who fulfilled a paid/closed booking."""
    return Review.objects.filter(
        booking__status__in=(
            Booking.Status.PAID,
            Booking.Status.COMPLETED,
        ),
        rating__gte=1,
        rating__lte=5,
    )


def customer_bookings(customer):
    # Compute actual professional-level ratings in the bookings query, not
    # by issuing a separate review query for every row during serialization.
    ratings = (
        contractor_reviews()
        .filter(booking__contractor_id=OuterRef("contractor_id"))
        .order_by()
        .values("booking__contractor_id")
        .annotate(average=Avg("rating"), review_count=Count("pk"))
    )
    return (
        Booking.objects
        .filter(customer=customer)
        .select_related("service", "service__category", "contractor__user", "payment", "settlement", "review", "customer__user", "order")
        .prefetch_related(
            "assignment_history",
            Prefetch(
                "auto_assignment_runs",
                queryset=AutoAssignmentRun.objects.prefetch_related(
                    Prefetch(
                        "attempts",
                        queryset=BookingAssignment.objects.select_related(
                            "contractor__user",
                        ).order_by("attempt_number", "pk"),
                    ),
                ),
                to_attr="customer_auto_assignment_runs",
            ),
        )
        .annotate(
            contractor_average_rating=Subquery(
                ratings.values("average")[:1],
                output_field=FloatField(),
            ),
            contractor_rating_count=Subquery(
                ratings.values("review_count")[:1],
                output_field=IntegerField(),
            ),
        )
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


def _single_booking_order(data, service):
    # Compatibility for the old direct single-booking endpoint.
    # Cart checkout already creates its order and supplies it to create_booking.
    payload = {
        "address": data["address"],
        "phone": data["phone"],
        "items": [{
            "service": service.pk,
            "scheduled_date": data["scheduled_date"].isoformat(),
            "scheduled_time": data["scheduled_time"].isoformat(),
            "expected_price": str(service.price),
        }],
    }
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return BookingOrder.objects.create(
        customer=data["customer"],
        request_id=uuid.uuid4(),
        request_hash=hashlib.sha256(canonical.encode("utf-8")).hexdigest(),
    )


@transaction.atomic
def create_booking(validated_data):
    data = dict(validated_data)
    service = data["service"]

    # A single service also has an order ID. For a multi-service
    # checkout every service receives the same existing BookingOrder.
    if data.get("order") is None:
        data["order"] = _single_booking_order(data, service)

    commission = calculate_commission(
        service.price,
        service.commission_percent
    )

    return Booking.objects.create(
        reference_prefix=category_prefix(service),
        price=service.price,
        specifications=service.specifications or service.description,
        commission_percent=service.commission_percent,
        commission_amount=commission,
        provider_amount=service.price - commission,
        booked_duration_minutes=service.duration_minutes,
        **data,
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
