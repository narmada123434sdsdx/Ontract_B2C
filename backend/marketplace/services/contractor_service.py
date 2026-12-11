from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from ..repositories import account_repository, booking_repository, contractor_repository
from ..models import Booking, Contractor, ContractorApplication
from .service_errors import RecordNotFound, WorkflowError


def validate_contractor(attrs):
    email = attrs["email"].lower()
    if account_repository.username_exists(email, case_insensitive=True):
        raise ValidationError("Email already registered.")
    user = get_user_model()(username=email, email=email, first_name=attrs["name"])
    try:
        validate_password(attrs["password"], user)
    except ValidationError as error:
        raise ValidationError({"password": error.messages})


def create_contractor(attrs):
    return contractor_repository.create_contractor(
        attrs["name"],
        attrs["email"].lower(),
        attrs["password"],
        attrs["phone"],
        attrs["category"],
    )


def submit_contractor_application(attrs):
    validate_contractor(attrs)
    return contractor_repository.create_contractor_application(
        attrs["name"],
        attrs["email"].strip().lower(),
        attrs["password"],
        attrs["phone"],
        attrs["category"],
    )


def contractor_applications():
    return contractor_repository.contractor_applications()


def review_contractor_application(pk, action, reviewer):
    with transaction.atomic():
        application = contractor_repository.lock_contractor_application(pk)
        if application is None:
            raise RecordNotFound
        if application.status != ContractorApplication.Status.PENDING:
            raise WorkflowError("This application has already been reviewed.", status_code=409)

        if action == "approve":
            Contractor.objects.create(
                user=application.user,
                category=application.category,
                phone=application.phone,
            )
            application.user.is_active = True
            application.user.save(update_fields=["is_active"])
            application.status = ContractorApplication.Status.APPROVED
        elif action == "deny":
            application.status = ContractorApplication.Status.DENIED
        else:
            raise WorkflowError("Choose approve or deny.")

        application.reviewed_at = timezone.now()
        application.reviewed_by = reviewer
        application.save(update_fields=["status", "reviewed_at", "reviewed_by"])
    return application


def booking_jobs(contractor):
    return contractor_repository.contractor_bookings(contractor)


def assign_booking(pk, contractor_id=None):
    with transaction.atomic():
        booking = booking_repository.lock_booking(pk)
        if booking is None:
            raise RecordNotFound
        if booking.status != Booking.Status.CONFIRMED:
            raise WorkflowError("Confirm the booking before assigning a contractor.")
        contractor = contractor_repository.lock_eligible_contractor(booking, contractor_id)
        if contractor is None:
            if contractor_id is not None:
                raise RecordNotFound
            raise WorkflowError("No matching active contractor found.")
        if contractor_repository.contractor_has_booking_at_time(contractor, booking):
            raise WorkflowError(
                "Contractor already has a booking at this start time. Select another contractor.",
                status_code=409,
            )
        contractor_repository.create_booking_assignment(booking, contractor)
    return booking


def perform_job_action(pk, contractor, action):
    with transaction.atomic():
        booking = contractor_repository.lock_contractor_booking(pk, contractor)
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
        booking_repository.save_booking(booking, ["status", "contractor"])
        booking_repository.change_assignment_statuses(
            booking,
            ["ASSIGNED", "IN_PROGRESS"],
            {"accept": "IN_PROGRESS", "reject": "REJECTED", "complete": "SERVICE_COMPLETED"}[action],
            contractor=contractor,
        )
    return booking
