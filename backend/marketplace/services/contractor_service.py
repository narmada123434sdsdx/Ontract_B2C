from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone
from .email_service import (
    notify_assigned_contractor,
    notify_booking_customer,
    notify_contractor_approved,
    notify_customer_contractor_assigned,
    notify_customer_contractor_rejected,
    notify_service_completed,
)

from ..repositories import (
    account_repository,
    booking_repository,
    contractor_repository,
)

from ..models import (
    AutoAssignmentRun,
    Booking,
    BookingAssignment,
    ContractorApplication,
)

from . import availability_service
from . import auto_assignment_service
from . import complaint_service
from . import notification_service
from ..exceptions import RecordNotFound, WorkflowError


def validate_contractor(attrs):
    email = attrs["email"].strip().lower()

    if account_repository.contractor_email_exists(email):
        raise ValidationError("This email already has a contractor application or account.")

    user = get_user_model()(
        username=email,
        email=email,
        first_name=attrs["name"],
    )

    try:
        validate_password(attrs["password"], user)

    except ValidationError as error:
        raise ValidationError({
            "password": error.messages,
        })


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

        application = (
            contractor_repository.lock_contractor_application(pk)
        )

        if application is None:
            raise RecordNotFound

        if application.status != ContractorApplication.Status.PENDING:
            raise WorkflowError(
                "This application has already been reviewed.",
                status_code=409,
            )

        if action not in ("approve", "deny"):
            raise WorkflowError("Choose approve or deny.")

        contractor_repository.record_application_review(
            application,
            action,
            reviewer,
        )
        if action == "approve":
            notify_contractor_approved(application.user)

    return application


def booking_jobs(contractor):
    return contractor_repository.contractor_bookings(
        contractor
    )


# =========================================================
# CONTRACTOR ASSIGNMENT
# =========================================================

def assign_booking(pk, contractor_id=None):
    with transaction.atomic():

        booking = booking_repository.lock_booking(pk)

        if booking is None:
            raise RecordNotFound

        if booking.status != Booking.Status.CONFIRMED:
            raise WorkflowError(
                "Confirm the booking before assigning a contractor."
            )

        # Lock eligible contractors and recheck their
        # categories, active status and occupied time windows.

        contractor = (
            availability_service.locked_available_contractor(
                booking,
                contractor_id,
            )
        )

        if contractor is None:

            if contractor_id is not None:
                raise WorkflowError(
                    "The selected contractor is unavailable "
                    "or not eligible for this booking.",
                    status_code=409,
                )

            raise WorkflowError(
                "No matching contractor is available "
                "for the selected service time.",
                status_code=409,
            )

        contractor_repository.create_booking_assignment(
            booking,
            contractor,
        )
        notify_assigned_contractor(booking, contractor)
        notification_service.contractor_assigned(booking, contractor)
        notify_customer_contractor_assigned(booking)

    return booking


# =========================================================
# CONTRACTOR JOB ACTIONS
# =========================================================

def perform_job_action(pk, contractor, action):
    if contractor.profile_review_status != "APPROVED":
        raise WorkflowError(
            "Your profile changes are waiting for admin approval. Job actions will resume after review; Finance history remains available.",
            status_code=403,
        )
    if action == "correction_complete":
        return complaint_service.contractor_submit_correction(pk, contractor)

    expired = False
    with transaction.atomic():

        booking = (
            contractor_repository.lock_contractor_booking(
                pk,
                contractor,
            )
        )

        if booking is None:
            raise RecordNotFound

        now = timezone.now()
        assignment = BookingAssignment.objects.select_for_update().filter(
            booking=booking,
            contractor=contractor,
            status="ASSIGNED",
        ).order_by("-attempt_number", "-pk").first()
        auto_run = AutoAssignmentRun.objects.select_for_update().filter(
            booking=booking,
            status=AutoAssignmentRun.Status.RUNNING,
        ).first()

        if (
            action in ("accept", "reject")
            and auto_run is not None
            and assignment is not None
            and assignment.response_deadline is not None
            and assignment.response_deadline <= now
        ):
            auto_assignment_service.expire_offer_for_contractor_action(
                booking,
                auto_run,
                assignment,
                now,
            )
            expired = True

        elif (
            booking.status == Booking.Status.ASSIGNED
            and action == "accept"
        ):
            booking.status = Booking.Status.IN_PROGRESS
            notify_booking_customer(booking, contractor)
            if assignment is not None:
                auto_assignment_service.record_contractor_acceptance(
                    auto_run,
                    assignment,
                    now,
                )
            elif auto_run is not None:
                auto_run.status = AutoAssignmentRun.Status.ACCEPTED
                auto_run.finished_at = now
                auto_run.save(update_fields=["status", "finished_at"])

        elif (
            booking.status == Booking.Status.ASSIGNED
            and action == "reject"
        ):
            if assignment is not None:
                auto_assignment_service.record_contractor_rejection(
                    auto_run,
                    assignment,
                    booking,
                    now,
                )
            else:
                booking.status = Booking.Status.CONFIRMED
                booking.contractor = None
                contractor_repository.save_job_status(booking)

        elif (
            booking.status == Booking.Status.IN_PROGRESS
            and action == "complete"
        ):
            booking.status = Booking.Status.SERVICE_COMPLETED
            completed_assignment = BookingAssignment.objects.select_for_update().filter(
                booking=booking,
                contractor=contractor,
                status="IN_PROGRESS",
            ).order_by("-attempt_number", "-pk").first()
            if completed_assignment is not None:
                completed_assignment.status = "SERVICE_COMPLETED"
                completed_assignment.responded_at = now
                completed_assignment.save(update_fields=["status", "responded_at"])

        elif not expired:
            raise WorkflowError("Invalid job action.")

        if not expired and action != "reject":
            contractor_repository.save_job_status(booking)

        if action == "accept" and not expired:
            notification_service.contractor_accepted(booking)

        if action == "reject" and not expired:
            notification_service.contractor_rejected(
                booking,
                automated=auto_run is not None,
            )
            if auto_run is None:
                notify_customer_contractor_rejected(booking)
        elif action == "complete":
            notify_service_completed(booking)

    if expired:
        raise WorkflowError(
            "This offer expired before your response. The booking was offered to the next available contractor.",
            status_code=409,
        )

    return booking
