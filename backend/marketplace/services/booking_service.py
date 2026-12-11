from datetime import datetime, time

from django.db import transaction
from django.utils import timezone

from ..repositories import booking_repository
from ..models import Booking
from .service_errors import RecordNotFound, WorkflowError


def customer_bookings(customer):
    return booking_repository.customer_bookings(customer)


def create_booking(validated_data):
    return booking_repository.create_booking(validated_data)


def validate_booking(attrs):
    moment = timezone.make_aware(
        datetime.combine(attrs["scheduled_date"], attrs["scheduled_time"])
    )
    if moment <= timezone.now():
        raise WorkflowError("Choose a future date and time.")
    if attrs["scheduled_time"] not in [time(hour) for hour in range(9, 19)]:
        raise WorkflowError("Choose an hourly slot from 9 AM to 6 PM.")
    if len(attrs["address"].strip()) < 10:
        raise WorkflowError("Enter a complete service address.")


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
        if status == "CANCELLED":
            booking_repository.change_assignment_statuses(
                booking, ["ASSIGNED", "IN_PROGRESS"], "CANCELLED"
            )
    return booking
