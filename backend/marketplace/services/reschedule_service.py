"""Customer rescheduling for unassigned, unpaid Ontract bookings.

Availability remains an estimate: no contractor is reserved until assignment.
Only the appointment date and time are changed; price, status, original order,
request hash, and payment data are not modified.
"""
from datetime import time, timedelta

from django.db import transaction
from django.utils import timezone

from ..exceptions import RecordNotFound, WorkflowError
from ..models import Booking, Customer
from ..repositories import booking_repository
from . import availability_service as availability
from .email_service import notify_booking_rescheduled


RESCHEDULABLE_STATUSES = (Booking.Status.PENDING, Booking.Status.CONFIRMED)
OVERLAP_STATUSES = (
    Booking.Status.PENDING,
    Booking.Status.CONFIRMED,
    Booking.Status.ASSIGNED,
    Booking.Status.IN_PROGRESS,
)


def check_reschedulable(booking):
    if booking is None:
        raise RecordNotFound
    if (
        booking.status not in RESCHEDULABLE_STATUSES
        or booking.contractor_id is not None
        or getattr(booking, "payment", None) is not None
        or booking.assignment_history.filter(
            status__in=("ASSIGNED", "IN_PROGRESS"),
        ).exists()
    ):
        raise WorkflowError(
            "You can reschedule only before a contractor is assigned and payment is made.",
            status_code=409,
        )
    if not booking.service.active:
        raise WorkflowError(
            "This service is currently unavailable for rescheduling.",
            status_code=409,
        )


def customer_busy_windows(booking, day):
    # Normal appointments start and finish on the same local day. Include
    # previous active appointments too, in case of older duration snapshots.
    rows = (
        Booking.objects.filter(
            customer_id=booking.customer_id,
            status__in=OVERLAP_STATUSES,
            scheduled_date__lte=day,
        )
        .exclude(pk=booking.pk)
        .select_related("service")
    )
    return [
        availability.window(
            row.scheduled_date,
            row.scheduled_time,
            availability.booking_duration(row),
        )
        for row in rows
    ]


def availability_context(booking, day):
    # The old booking's duration is authoritative, even if the catalog
    # duration or price was changed later. Exclude previously rejecting
    # professionals using the existing assignment eligibility rules.
    contractors = list(
        availability.eligible_queryset(booking.service.category_id, booking)
    )
    occupied = availability.busy_windows(
        [contractor.pk for contractor in contractors],
        exclude_booking_id=booking.pk,
    )
    return contractors, occupied, customer_busy_windows(booking, day)


def check_new_slot(booking, day, start, context):
    if (day, start) == (booking.scheduled_date, booking.scheduled_time):
        raise WorkflowError("Choose a different appointment date or time.")
    interval = availability.validate_slot(
        day, start, availability.booking_duration(booking),
    )
    contractors, occupied, customer_windows = context
    if any(availability.overlaps(interval, busy) for busy in customer_windows):
        raise WorkflowError(
            "This time overlaps another active booking. Choose a different slot.",
            status_code=409,
        )
    if not availability.available_ids(contractors, interval, occupied):
        raise WorkflowError(
            "No matching contractor is free for this slot. Choose another time.",
            status_code=409,
        )


def reschedule_slots(pk, customer, day):
    booking = (
        Booking.objects.filter(pk=pk, customer=customer)
        .select_related("service")
        .first()
    )
    check_reschedulable(booking)
    today = timezone.localdate()
    if day < today or day > today + timedelta(days=availability.MAX_DAYS):
        raise WorkflowError("Choose a date within the next 30 days.")

    context = availability_context(booking, day)
    slots = []
    for minute in range(
        availability.OPEN_MINUTE,
        availability.LAST_START_MINUTE + 1,
        availability.STEP_MINUTES,
    ):
        start = time(minute // 60, minute % 60)
        try:
            check_new_slot(booking, day, start, context)
        except WorkflowError:
            available = False
        else:
            available = True
        slots.append({"time": start.strftime("%H:%M"), "available": available})

    return {
        "booking_id": booking.pk,
        "date": day.isoformat(),
        "scheduled_date": booking.scheduled_date.isoformat(),
        "scheduled_time": booking.scheduled_time.isoformat(),
        "duration_minutes": availability.booking_duration(booking),
        "reserved": False,
        "slots": slots,
    }


@transaction.atomic
def reschedule_booking(pk, customer, day, start, expected_day, expected_start):
    # Serialize this customer's reschedule requests, then lock the booking
    # with the same repository method used by cancellation/admin changes.
    Customer.objects.select_for_update().get(pk=customer.pk)
    booking = booking_repository.lock_customer_booking(pk, customer)
    check_reschedulable(booking)

    # Do not overwrite a newer appointment from another browser tab.
    if (booking.scheduled_date, booking.scheduled_time) != (expected_day, expected_start):
        raise WorkflowError(
            "Your booking time has changed. Refresh your bookings and try again.",
            status_code=409,
        )

    # Recheck the current booking snapshot and availability at submission
    # time; choices displayed in the browser are not trusted.
    context = availability_context(booking, day)
    check_new_slot(booking, day, start, context)

    previous_date = booking.scheduled_date
    previous_time = booking.scheduled_time
    booking.scheduled_date = day
    booking.scheduled_time = start
    booking_repository.save_booking(booking, ["scheduled_date", "scheduled_time"])
    notify_booking_rescheduled(booking, previous_date, previous_time)
    return booking
