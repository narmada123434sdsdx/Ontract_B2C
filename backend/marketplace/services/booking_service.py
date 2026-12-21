from datetime import datetime, time

from django.db import transaction
from .email_service import notify_booking_customer
from django.utils import timezone
from . import availability_service

from ..repositories import booking_repository
from ..models import Booking
from ..exceptions import RecordNotFound, WorkflowError


def customer_bookings(customer):
    return booking_repository.customer_bookings(customer)


def create_booking(validated_data):

    service = validated_data["service"]

    availability_service.assert_service_available(
        service,
        validated_data["scheduled_date"],
        validated_data["scheduled_time"]
    )

    return booking_repository.create_booking(
        validated_data
    )


def validate_booking(attrs):
    availability_service.validate_slot(
        attrs["scheduled_date"],
        attrs["scheduled_time"],
        attrs["service"].duration_minutes
    )

    if len(attrs["address"].strip()) < 10:
        raise WorkflowError(
            "Enter a complete service address."
        )


def cancel_booking(pk, customer):
    with transaction.atomic():
        booking = booking_repository.lock_customer_booking(pk, customer)
        if booking is None:
            raise RecordNotFound
        if booking.status != Booking.Status.PENDING:
            raise WorkflowError("Only pending bookings can be cancelled.")
        booking.status = Booking.Status.CANCELLED
        booking_repository.save_booking(booking, ["status"])
    return booking


def set_admin_booking_status(pk, status):
    allowed = {
        "PENDING": {"CONFIRMED", "CANCELLED"},
        "CONFIRMED": {"CANCELLED"},
        "ASSIGNED": {"CANCELLED"},
        "IN_PROGRESS": {"CANCELLED"},
    }
    with transaction.atomic():
        booking = booking_repository.lock_booking(pk)
        if booking is None:
            raise RecordNotFound
        if not isinstance(status, str) or status not in allowed.get(booking.status, set()):
            raise WorkflowError("Invalid booking status transition.")
        booking.status = status
        booking_repository.save_booking(booking, ["status"])
        if status == "CONFIRMED":
            notify_booking_customer(booking)
        if status == "CANCELLED":
            booking_repository.change_assignment_statuses(
                booking, ["ASSIGNED", "IN_PROGRESS"], "CANCELLED"
            )
    return booking
