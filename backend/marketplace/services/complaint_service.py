from django.core.exceptions import ValidationError
from django.db import transaction
from rest_framework.exceptions import ValidationError as APIValidationError

from ..exceptions import RecordNotFound, WorkflowError
from ..models import Booking, BookingComplaint, BookingComplaintPhoto
from ..repositories.booking_repository import lock_customer_booking
from ..utils.images import process_catalog_image
from .email_service import notify_contractor_correction, notify_customer_correction_submitted


MAX_COMPLAINT_PHOTOS = 5


def _image_files(files, existing_count=0):
    files = list(files or [])
    if existing_count + len(files) > MAX_COMPLAINT_PHOTOS:
        raise WorkflowError("Attach no more than five photos.")
    processed = []
    for upload in files:
        try:
            processed.append(process_catalog_image(upload, "service"))
        except APIValidationError as error:
            raise WorkflowError(str(error.detail)) from error
        except ValidationError as error:
            raise WorkflowError("One of the uploaded photos is invalid.") from error
    return processed


@transaction.atomic
def submit_complaint(pk, customer, description, files):
    description = (description or "").strip()
    if not description or len(description) > 2000:
        raise WorkflowError("Describe the issue in 1 to 2000 characters.")
    booking = lock_customer_booking(pk, customer)
    if booking is None:
        raise RecordNotFound
    if booking.status != Booking.Status.SERVICE_COMPLETED:
        raise WorkflowError("A complaint can be raised after the contractor marks the service complete.")
    if hasattr(booking, "payment"):
        raise WorkflowError("A complaint cannot be raised after payment.", status_code=409)
    complaint = getattr(booking, "complaint", None)
    processed = _image_files(files, complaint.photos.count() if complaint else 0)
    if complaint is None:
        complaint = BookingComplaint.objects.create(booking=booking, description=description)
    elif complaint.status in (
        BookingComplaint.Status.CORRECTION_SUBMITTED,
        BookingComplaint.Status.OPEN,
    ):
        complaint.description = description
        complaint.status = BookingComplaint.Status.OPEN
        complaint.admin_note = ""
        complaint.save(update_fields=["description", "status", "admin_note", "updated_at"])
    else:
        raise WorkflowError("This complaint is already being reviewed.", status_code=409)

    for image in processed:
        BookingComplaintPhoto.objects.create(complaint=complaint, image=image)
    return booking


@transaction.atomic
def customer_accept_correction(pk, customer):
    booking = lock_customer_booking(pk, customer)
    if booking is None:
        raise RecordNotFound
    complaint = getattr(booking, "complaint", None)
    if (
        booking.status != Booking.Status.SERVICE_COMPLETED
        or complaint is None
        or complaint.status != BookingComplaint.Status.CORRECTION_SUBMITTED
    ):
        raise WorkflowError("There is no corrected work awaiting your review.")
    complaint.status = BookingComplaint.Status.CLOSED
    complaint.save(update_fields=["status", "updated_at"])
    return booking


def complaints():
    return BookingComplaint.objects.select_related(
        "booking__customer", "booking__customer__user", "booking__service",
        "booking__contractor", "booking__contractor__user",
    ).prefetch_related("photos").order_by("-created_at", "-pk")


@transaction.atomic
def admin_request_correction(pk, admin_note):
    complaint = (
        BookingComplaint.objects.select_for_update()
        .select_related("booking")
        .filter(pk=pk)
        .first()
    )
    if complaint is None:
        raise RecordNotFound
    if complaint.status not in (BookingComplaint.Status.OPEN, BookingComplaint.Status.CORRECTION_SUBMITTED):
        raise WorkflowError("This complaint is not awaiting admin review.", status_code=409)
    if complaint.booking.status != Booking.Status.SERVICE_COMPLETED or not complaint.booking.contractor_id:
        raise WorkflowError("This booking cannot be sent for contractor correction.", status_code=409)
    note = (admin_note or "").strip()
    if not note or len(note) > 2000:
        raise WorkflowError("Add contractor instructions (1 to 2000 characters).")
    complaint.admin_note = note
    complaint.status = BookingComplaint.Status.SENT_TO_CONTRACTOR
    complaint.save(update_fields=["admin_note", "status", "updated_at"])
    notify_contractor_correction(complaint)
    return complaint


@transaction.atomic
def contractor_submit_correction(pk, contractor):
    complaint = (
        BookingComplaint.objects.select_for_update()
        .select_related("booking")
        .filter(booking_id=pk, booking__contractor=contractor)
        .first()
    )
    if complaint is None:
        raise RecordNotFound
    if complaint.status != BookingComplaint.Status.SENT_TO_CONTRACTOR:
        raise WorkflowError("There is no correction request for this job.")
    if complaint.booking.status != Booking.Status.SERVICE_COMPLETED:
        raise WorkflowError("This booking is no longer awaiting a correction.", status_code=409)
    complaint.status = BookingComplaint.Status.CORRECTION_SUBMITTED
    complaint.save(update_fields=["status", "updated_at"])
    notify_customer_correction_submitted(complaint.booking)
    return complaint.booking
