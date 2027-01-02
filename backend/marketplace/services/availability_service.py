"""Availability estimates for the Ontract MVP (Asia/Kolkata local schedule).

No slot is reserved until an admin assigns a contractor. All assignment paths
must use locked_available_contractor() inside their booking transaction.
"""
from datetime import datetime, time, timedelta

from django.db.models import Q
from django.utils import timezone

from ..models import Booking, BookingAssignment, Contractor
from ..exceptions import WorkflowError

OPEN_MINUTE = 9 * 60
CLOSE_MINUTE = 19 * 60
LAST_START_MINUTE = 18 * 60
STEP_MINUTES = 60
MAX_DAYS = 30
BUSY_STATUSES = (Booking.Status.ASSIGNED, Booking.Status.IN_PROGRESS)


def local_now():
    return timezone.localtime().replace(tzinfo=None)


def window(day, start, duration):
    begin = datetime.combine(day, start)
    return begin, begin + timedelta(minutes=int(duration))


def overlaps(first, second):
    return first[0] < second[1] and second[0] < first[1]


def booking_duration(booking):
    # Old bookings have no recorded duration; use the current service as fallback.
    return booking.booked_duration_minutes or booking.service.duration_minutes


def validate_slot(day, start, duration):
    now = local_now()
    if day < now.date() or day > now.date() + timedelta(days=MAX_DAYS):
        raise WorkflowError("Choose a date within the next 30 days.")
    minutes = start.hour * 60 + start.minute
    if start.second or start.microsecond or minutes % STEP_MINUTES or not OPEN_MINUTE <= minutes <= LAST_START_MINUTE:
        raise WorkflowError("Choose an hourly start slot from 9 AM to 6 PM.")
    interval = window(day, start, duration)
    if duration <= 0 or interval[1] > datetime.combine(day, time(19)):
        raise WorkflowError("Choose a slot that finishes by 7 PM.")
    if interval[0] <= now:
        raise WorkflowError("Choose a future date and time.")
    return interval


def eligible_queryset(category_id, booking=None):
    skilled_ids = Contractor.objects.filter(
        categories__pk=category_id,
    ).values("pk")
    qs = Contractor.objects.filter(
        Q(category_id=category_id) | Q(pk__in=skilled_ids),
        user__is_active=True, user__is_staff=False,
        profile_review_status="APPROVED",
    )
    if booking is not None:
        qs = qs.exclude(pk__in=BookingAssignment.objects.filter(
            booking=booking, status="REJECTED",
        ).values("contractor_id"))
    return qs.order_by("pk")


def busy_windows(contractor_ids, exclude_booking_id=None):
    if not contractor_ids:
        return {}
    jobs = Booking.objects.filter(
        contractor_id__in=contractor_ids, status__in=BUSY_STATUSES,
    ).select_related("service")
    if exclude_booking_id is not None:
        jobs = jobs.exclude(pk=exclude_booking_id)
    result = {pk: [] for pk in contractor_ids}
    for job in jobs:
        result[job.contractor_id].append(
            window(job.scheduled_date, job.scheduled_time, booking_duration(job))
        )
    return result


def available_ids(contractors, interval, occupied):
    return [c.pk for c in contractors if not any(
        overlaps(interval, booking_window) for booking_window in occupied.get(c.pk, [])
    )]


def service_slots(service, day):
    if day < timezone.localdate() or day > timezone.localdate() + timedelta(days=MAX_DAYS):
        raise WorkflowError("Choose a date within the next 30 days.")
    contractors = list(eligible_queryset(service.category_id))
    occupied = busy_windows([c.pk for c in contractors])
    slots = []
    for minute in range(OPEN_MINUTE, LAST_START_MINUTE + 1, STEP_MINUTES):
        start = time(minute // 60, minute % 60)
        try:
            interval = validate_slot(day, start, service.duration_minutes)
        except WorkflowError:
            available = False
        else:
            available = bool(available_ids(contractors, interval, occupied))
        slots.append({"time": start.strftime("%H:%M"), "available": available})
    return slots


def assert_service_available(service, day, start):
    interval = validate_slot(day, start, service.duration_minutes)
    contractors = list(eligible_queryset(service.category_id))
    occupied = busy_windows([c.pk for c in contractors])
    if not available_ids(contractors, interval, occupied):
        raise WorkflowError("No matching contractor is free for this slot. Choose another time.", status_code=409)


def assert_cart_available(rows):
    """Conservatively check the cart's own overlapping services too.

    Allocate temporary candidates across all categories using a shared
    schedule for each contractor. These are estimates, not reservations.
    """
    requests = []
    all_ids = set()
    for row in rows:
        service = row["service"]
        interval = validate_slot(
            row["scheduled_date"], row["scheduled_time"], service.duration_minutes,
        )
        candidates = list(eligible_queryset(service.category_id).values_list("pk", flat=True))
        all_ids.update(candidates)
        requests.append((interval, candidates))
    occupied = busy_windows(sorted(all_ids))
    requests.sort(key=lambda item: (len(item[1]), item[0][0]))

    # A contractor with multiple skills is still one person. Share their
    # occupied intervals across every category in this checkout.
    def fit(index):
        if index == len(requests):
            return True
        interval, candidates = requests[index]
        for pk in candidates:
            if any(overlaps(interval, busy) for busy in occupied[pk]):
                continue
            occupied[pk].append(interval)
            if fit(index + 1):
                return True
            occupied[pk].pop()
        return False

    if not fit(0):
        raise WorkflowError(
            "Not enough available contractors for the selected times. Choose different slots.",
            status_code=409,
        )


def booking_candidates(booking, exclude_contractor_ids=()):
    if booking.status != Booking.Status.CONFIRMED:
        return []
    interval = window(booking.scheduled_date, booking.scheduled_time, booking_duration(booking))
    contractors = list(
        eligible_queryset(booking.service.category_id, booking)
        .exclude(pk__in=exclude_contractor_ids)
        .select_related("user")
    )
    occupied = busy_windows([c.pk for c in contractors], booking.pk)
    free = set(available_ids(contractors, interval, occupied))
    return [c for c in contractors if c.pk in free]


def locked_available_contractor(booking, contractor_id=None):
    """Called only while the booking is locked, inside transaction.atomic()."""
    qs = eligible_queryset(booking.service.category_id, booking)
    if contractor_id is not None:
        qs = qs.filter(pk=contractor_id)
    # PostgreSQL locks contractor rows in stable PK order. All assign requests
    # must take these same locks before checking/creating assignments.
    contractors = list(qs.select_for_update(of=("self",)))
    if not contractors:
        return None
    # An admin may have edited categories while we waited for row locks.
    # Recheck with a fresh statement before choosing a locked contractor.
    matching_ids = set(eligible_queryset(
        booking.service.category_id, booking,
    ).filter(pk__in=[c.pk for c in contractors]).values_list("pk", flat=True))
    contractors = [c for c in contractors if c.pk in matching_ids]
    interval = window(booking.scheduled_date, booking.scheduled_time, booking_duration(booking))
    occupied = busy_windows([c.pk for c in contractors], booking.pk)
    free = set(available_ids(contractors, interval, occupied))
    return next((c for c in contractors if c.pk in free), None)
