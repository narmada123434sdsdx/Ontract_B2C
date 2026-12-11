from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import transaction

from .. import repositories
from ..models import Booking
from .service_errors import RecordNotFound, WorkflowError


def validate_contractor(attrs):
    email = attrs["email"].lower()
    if repositories.username_exists(email, case_insensitive=True):
        raise ValidationError("Email already registered.")
    user = get_user_model()(username=email, email=email, first_name=attrs["name"])
    try:
        validate_password(attrs["password"], user)
    except ValidationError as error:
        raise ValidationError({"password": error.messages})


def create_contractor(attrs):
    return repositories.create_contractor(
        attrs["name"],
        attrs["email"].lower(),
        attrs["password"],
        attrs["phone"],
        attrs["category"],
    )


def booking_jobs(contractor):
    return repositories.contractor_bookings(contractor)


def assign_booking(pk, contractor_id=None):
    with transaction.atomic():
        booking = repositories.lock_booking(pk)
        if booking is None:
            raise RecordNotFound
        if booking.status != Booking.Status.CONFIRMED:
            raise WorkflowError("Confirm the booking before assigning a contractor.")
        contractor = repositories.lock_eligible_contractor(booking, contractor_id)
        if contractor is None:
            if contractor_id is not None:
                raise RecordNotFound
            raise WorkflowError("No matching active contractor found.")
        if repositories.contractor_has_booking_at_time(contractor, booking):
            raise WorkflowError(
                "Contractor already has a booking at this start time. Select another contractor.",
                status_code=409,
            )
        repositories.create_booking_assignment(booking, contractor)
    return booking


def perform_job_action(pk, contractor, action):
    with transaction.atomic():
        booking = repositories.lock_contractor_booking(pk, contractor)
        if booking is None:
            raise RecordNotFound
        if booking.status == Booking.Status.ASSIGNED and action == "accept":
            booking.status = Booking.Status.IN_PROGRESS
        elif booking.status == Booking.Status.ASSIGNED and action == "reject":
            booking.status = Booking.Status.CONFIRMED
            booking.contractor = None
        elif booking.status == Booking.Status.IN_PROGRESS and action == "complete":
            booking.status = Booking.Status.SERVICE_COMPLETED
        else:
            raise WorkflowError("Invalid job action.")
        repositories.save_booking(booking, ["status", "contractor"])
        repositories.change_assignment_statuses(
            booking,
            ["ASSIGNED", "IN_PROGRESS"],
            {"accept": "IN_PROGRESS", "reject": "REJECTED", "complete": "SERVICE_COMPLETED"}[action],
            contractor=contractor,
        )
    return booking
