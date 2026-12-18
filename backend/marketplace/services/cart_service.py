"""Atomic, customer-scoped and retry-safe multi-service booking checkout."""
import hashlib
import json

from django.db import transaction

from ..models import BookingOrder, Service
from . import booking_service, availability_service
from .service_errors import WorkflowError


def request_hash(data):
    payload = {
        "address": data["address"],
        "phone": data["phone"],
        "items": [
            {
                "service": item["service"],
                "scheduled_date": item["scheduled_date"].isoformat(),
                "scheduled_time": item["scheduled_time"].isoformat(),
                "expected_price": str(item["expected_price"]),
            }
            for item in data["items"]
        ],
    }
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def assert_non_overlapping(rows):
    """One appointment at a time for all services at this order's address."""
    appointments = sorted(
        (
            availability_service.window(
                row["scheduled_date"],
                row["scheduled_time"],
                row["service"].duration_minutes,
            ),
            row["service"].name,
        )
        for row in rows
    )
    for (previous, previous_name), (current, current_name) in zip(
        appointments, appointments[1:]
    ):
        if availability_service.overlaps(previous, current):
            raise WorkflowError(
                f"{current_name} overlaps with {previous_name} "
                f"({previous[0].strftime('%d %b, %I:%M %p')} to "
                f"{previous[1].strftime('%I:%M %p')}). "
                "Please choose a different time so the services do not overlap.",
                status_code=409,
            )


@transaction.atomic
def checkout(customer, data):
    digest = request_hash(data)
    order, created = BookingOrder.objects.get_or_create(
        customer=customer,
        request_id=data["request_id"],
        defaults={"request_hash": digest},
    )
    if not created:
        if order.request_hash != digest:
            raise WorkflowError(
                "This checkout token was already used for different details.",
                status_code=409,
            )
        return order, list(order.bookings.select_related("service").order_by("id")), False

    items = data["items"]
    service_ids = [item["service"] for item in items]
    if not 1 <= len(items) <= 10 or len(set(service_ids)) != len(service_ids):
        raise WorkflowError("Choose between 1 and 10 different services.")

    # Lock prices and availability while all bookings are being created.
    services = {
        service.pk: service
        for service in Service.objects.select_for_update()
        .filter(pk__in=service_ids, active=True).order_by("pk")
    }

    validated_rows = []
    for item in items:
        service = services.get(item["service"])
        if service is None:
            raise WorkflowError("A service is unavailable. Refresh the catalog.")
        if service.price != item["expected_price"]:
            raise WorkflowError(
                f"The price of {service.name} has changed. Refresh the catalog.",
                status_code=409,
            )
        row = {
            "service": service,
            "scheduled_date": item["scheduled_date"],
            "scheduled_time": item["scheduled_time"],
            "address": data["address"],
            "phone": data["phone"],
            "customer": customer,
            "order": order,
        }
        booking_service.validate_booking(row)
        validated_rows.append(row)

    # Different contractors/categories must not overlap in the same order.
    # Run inside the transaction; failure rolls back the order and every booking.
    assert_non_overlapping(validated_rows)
    availability_service.assert_cart_available(validated_rows)

    # Existing service/repository calculate the commission and price snapshot.
    bookings = [booking_service.create_booking(row) for row in validated_rows]
    return order, bookings, True
