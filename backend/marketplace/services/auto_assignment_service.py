"""Durable, sequential contractor offers for admin-started auto assignment."""

import logging
import os
import socket
from datetime import timedelta

from django.conf import settings
from django.db import connection, transaction
from django.db.models import Avg, Count, Min, Q
from django.utils import timezone

from ..exceptions import RecordNotFound, WorkflowError
from ..models import (
    AutoAssignmentRun,
    AutoAssignmentWorkerHeartbeat,
    Booking,
    BookingAssignment,
    Contractor,
    Review,
)
from ..repositories import booking_repository
from . import availability_service
from .email_service import (
    notify_assigned_contractor,
    notify_customer_assignment_unavailable,
    notify_contractor_offer_update,
)
from . import notification_service

logger = logging.getLogger(__name__)

ACTIVE_BOOKING_STATUSES = (
    Booking.Status.ASSIGNED,
    Booking.Status.IN_PROGRESS,
)
ACCEPTED_ASSIGNMENT_STATUSES = (
    "IN_PROGRESS",
    "SERVICE_COMPLETED",
)
COMPLETED_BOOKING_STATUSES = (
    Booking.Status.SERVICE_COMPLETED,
    Booking.Status.PAID,
    Booking.Status.COMPLETED,
)
RATING_PRIOR = 3.5
RATING_PRIOR_WEIGHT = 5


def _rank_candidates(booking):
    previously_contacted_ids = BookingAssignment.objects.filter(
        booking=booking,
        auto_run__isnull=False,
    ).values_list("contractor_id", flat=True)
    candidates = availability_service.booking_candidates(
        booking,
        exclude_contractor_ids=previously_contacted_ids,
    )
    if not candidates:
        return []

    ids = [contractor.pk for contractor in candidates]
    reviews = {
        row["booking__contractor_id"]: row
        for row in Review.objects.filter(
            booking__contractor_id__in=ids,
        ).values("booking__contractor_id").annotate(
            average=Avg("rating"),
            count=Count("pk"),
        )
    }
    completions = {
        row["contractor_id"]: row["count"]
        for row in Booking.objects.filter(
            contractor_id__in=ids,
            status__in=COMPLETED_BOOKING_STATUSES,
        ).values("contractor_id").annotate(count=Count("pk"))
    }
    workloads = {
        row["contractor_id"]: row["count"]
        for row in Booking.objects.filter(
            contractor_id__in=ids,
            status__in=ACTIVE_BOOKING_STATUSES,
        ).values("contractor_id").annotate(count=Count("pk"))
    }
    response_history = {
        row["contractor_id"]: row
        for row in BookingAssignment.objects.filter(
            contractor_id__in=ids,
            auto_run__isnull=False,
        ).values("contractor_id").annotate(
            offers=Count(
                "pk",
                filter=Q(status__in=(
                    "ASSIGNED",
                    "IN_PROGRESS",
                    "SERVICE_COMPLETED",
                    "REJECTED",
                    "TIMED_OUT",
                )),
            ),
            accepted=Count(
                "pk",
                filter=Q(status__in=ACCEPTED_ASSIGNMENT_STATUSES),
            ),
        )
    }

    ranked = []
    for contractor in candidates:
        review = reviews.get(contractor.pk, {})
        review_count = review.get("count", 0)
        average = (
            float(review["average"])
            if review.get("average") is not None
            else RATING_PRIOR
        )
        adjusted_rating = (
            (average * review_count + RATING_PRIOR * RATING_PRIOR_WEIGHT)
            / (review_count + RATING_PRIOR_WEIGHT)
        )
        history = response_history.get(contractor.pk, {})
        offers = history.get("offers", 0)
        accepted = history.get("accepted", 0)
        # A neutral two-offer prior prevents one early answer from dominating.
        acceptance_rate = (accepted + 1) / (offers + 2)
        completed = completions.get(contractor.pk, 0)
        workload = workloads.get(contractor.pk, 0)
        snapshot = {
            "adjusted_rating": round(adjusted_rating, 3),
            "average_rating": round(average, 2) if review_count else None,
            "rating_count": review_count,
            "acceptance_rate": round(acceptance_rate, 3),
            "automatic_offers": offers,
            "accepted_offers": accepted,
            "completed_jobs": completed,
            "active_jobs": workload,
        }
        ranked.append((
            (
                adjusted_rating,
                acceptance_rate,
                completed,
                -workload,
                -contractor.pk,
            ),
            contractor.pk,
            snapshot,
        ))

    ranked.sort(key=lambda item: item[0], reverse=True)
    return [
        {
            "contractor_id": contractor_id,
            "rank": index,
            "score": score,
        }
        for index, (_, contractor_id, score) in enumerate(ranked, start=1)
    ]


def start_auto_assignment(booking_id, admin_user):
    with transaction.atomic():
        booking = booking_repository.lock_booking(booking_id)
        if booking is None:
            raise RecordNotFound
        if booking.status != Booking.Status.CONFIRMED or booking.contractor_id:
            raise WorkflowError(
                "Automatic assignment is available only for a confirmed, unassigned booking.",
                status_code=409,
            )
        if AutoAssignmentRun.objects.filter(
            booking=booking,
            status=AutoAssignmentRun.Status.RUNNING,
        ).exists():
            raise WorkflowError(
                "Automatic assignment is already running for this booking.",
                status_code=409,
            )

        queue = _rank_candidates(booking)
        run = AutoAssignmentRun.objects.create(
            booking=booking,
            started_by=admin_user,
            response_timeout_seconds=settings.AUTO_ASSIGN_RESPONSE_TIMEOUT_SECONDS,
            candidate_queue=queue,
        )
        attempt = _offer_next_locked(run, booking)
        if attempt is None:
            reason = (
                "No eligible contractor remained available when offers began."
                if run.attempts.count() == 0 else
                "No available contractor accepted the offer."
            )
            notification_service.auto_assignment_exhausted(booking, reason)
            notify_customer_assignment_unavailable(booking)

    return run


def _offer_next_locked(run, booking):
    """Offer the booking to the next still-eligible candidate.

    Caller must hold the booking row lock and an atomic transaction.
    """
    queue = run.candidate_queue
    attempt_number = run.attempts.count() + 1
    while run.next_candidate_index < len(queue):
        candidate = queue[run.next_candidate_index]
        run.next_candidate_index += 1
        contractor = availability_service.locked_available_contractor(
            booking,
            candidate["contractor_id"],
        )
        if contractor is None:
            unavailable = Contractor.objects.select_related("user").filter(
                pk=candidate["contractor_id"],
            ).first()
            if unavailable is not None:
                BookingAssignment.objects.create(
                    booking=booking,
                    contractor=unavailable,
                    auto_run=run,
                    attempt_number=attempt_number,
                    ranking_position=candidate["rank"],
                    ranking_snapshot=candidate["score"],
                    status="UNAVAILABLE",
                    responded_at=timezone.now(),
                )
                attempt_number += 1
            continue

        now = timezone.now()
        response_deadline = now + timedelta(
            seconds=run.response_timeout_seconds,
        )
        booking.contractor = contractor
        booking.status = Booking.Status.ASSIGNED
        booking_repository.save_booking(
            booking,
            ["contractor", "status"],
        )
        attempt = BookingAssignment.objects.create(
            booking=booking,
            contractor=contractor,
            auto_run=run,
            attempt_number=attempt_number,
            response_deadline=response_deadline,
            ranking_position=candidate["rank"],
            ranking_snapshot=candidate["score"],
            status="ASSIGNED",
        )
        run.save(update_fields=["next_candidate_index"])
        notify_assigned_contractor(
            booking,
            contractor,
            response_deadline=response_deadline,
        )
        notification_service.contractor_assigned(
            booking,
            contractor,
            response_deadline=response_deadline,
        )
        return attempt

    run.status = AutoAssignmentRun.Status.EXHAUSTED
    run.finished_at = timezone.now()
    run.save(update_fields=["next_candidate_index", "status", "finished_at"])
    if booking.contractor_id is not None or booking.status != Booking.Status.CONFIRMED:
        booking.contractor = None
        booking.status = Booking.Status.CONFIRMED
        booking_repository.save_booking(booking, ["contractor", "status"])
    return None


def _close_run_for_stale_booking(run, booking):
    if booking.status == Booking.Status.CANCELLED:
        run.status = AutoAssignmentRun.Status.CANCELLED
    else:
        run.status = AutoAssignmentRun.Status.OVERRIDDEN
    run.finished_at = timezone.now()
    run.save(update_fields=["status", "finished_at"])


def _expire_offer_locked(run, booking, attempt, now):
    """Expire the current offer and advance the queue under the booking lock."""
    if run.status != AutoAssignmentRun.Status.RUNNING:
        return False
    if attempt.status != "ASSIGNED" or not attempt.response_deadline:
        return False
    if attempt.response_deadline > now:
        return False
    if (
        booking.status != Booking.Status.ASSIGNED
        or booking.contractor_id != attempt.contractor_id
    ):
        _close_run_for_stale_booking(run, booking)
        return False

    attempt.status = "TIMED_OUT"
    attempt.responded_at = now
    attempt.save(update_fields=["status", "responded_at"])
    expired_contractor = attempt.contractor
    booking.contractor = None
    booking.status = Booking.Status.CONFIRMED
    booking_repository.save_booking(booking, ["contractor", "status"])
    notification_service.contractor_offer_expired(booking, expired_contractor)
    notify_contractor_offer_update(booking, expired_contractor, "expired")
    next_attempt = _offer_next_locked(run, booking)
    if next_attempt is None:
        notification_service.auto_assignment_exhausted(booking)
        notify_customer_assignment_unavailable(booking)
    return True


def expire_offer_for_contractor_action(booking, run, attempt, now=None):
    """Apply a deadline before accepting a contractor's late response."""
    return _expire_offer_locked(
        run,
        booking,
        attempt,
        now or timezone.now(),
    )


def stop_auto_assignment(booking_id):
    with transaction.atomic():
        booking = booking_repository.lock_booking(booking_id)
        if booking is None:
            raise RecordNotFound
        run = AutoAssignmentRun.objects.select_for_update().filter(
            booking=booking,
            status=AutoAssignmentRun.Status.RUNNING,
        ).first()
        if run is None:
            raise WorkflowError(
                "There is no automatic assignment run to stop.",
                status_code=409,
            )
        attempt = run.attempts.select_for_update().filter(
            status="ASSIGNED",
        ).order_by("-attempt_number", "-pk").first()
        if attempt is not None:
            attempt.status = "WITHDRAWN"
            attempt.responded_at = timezone.now()
            attempt.save(update_fields=["status", "responded_at"])
            notification_service.contractor_offer_withdrawn(
                booking,
                attempt.contractor,
            )
            notify_contractor_offer_update(
                booking,
                attempt.contractor,
                "withdrawn",
            )
        booking.contractor = None
        booking.status = Booking.Status.CONFIRMED
        booking_repository.save_booking(booking, ["contractor", "status"])
        run.status = AutoAssignmentRun.Status.OVERRIDDEN
        run.finished_at = timezone.now()
        run.save(update_fields=["status", "finished_at"])
    return run


def record_contractor_acceptance(run, attempt, now):
    attempt.status = "IN_PROGRESS"
    attempt.responded_at = now
    attempt.save(update_fields=["status", "responded_at"])
    if run is not None and run.status == AutoAssignmentRun.Status.RUNNING:
        run.status = AutoAssignmentRun.Status.ACCEPTED
        run.finished_at = now
        run.save(update_fields=["status", "finished_at"])


def record_contractor_rejection(run, attempt, booking, now):
    attempt.status = "REJECTED"
    attempt.responded_at = now
    attempt.save(update_fields=["status", "responded_at"])
    if run is None or run.status != AutoAssignmentRun.Status.RUNNING:
        booking.status = Booking.Status.CONFIRMED
        booking.contractor = None
        booking_repository.save_booking(booking, ["contractor", "status"])
        return None

    booking.status = Booking.Status.CONFIRMED
    booking.contractor = None
    booking_repository.save_booking(booking, ["contractor", "status"])
    next_attempt = _offer_next_locked(run, booking)
    if next_attempt is None:
        notification_service.auto_assignment_exhausted(booking)
        notify_customer_assignment_unavailable(booking)
    return next_attempt


def process_expired_offers(limit=100):
    now = timezone.now()
    booking_ids = list(
        BookingAssignment.objects.filter(
            auto_run__status=AutoAssignmentRun.Status.RUNNING,
            status="ASSIGNED",
            response_deadline__lte=now,
        ).values("booking_id").annotate(
            earliest_deadline=Min("response_deadline"),
        ).order_by("earliest_deadline")
        .values_list("booking_id", flat=True)[:limit]
    )
    processed = 0
    for booking_id in booking_ids:
        with transaction.atomic():
            booking = Booking.objects.select_for_update(
                skip_locked=True,
            ).filter(pk=booking_id).first()
            if booking is None:
                continue
            run = AutoAssignmentRun.objects.select_for_update().filter(
                booking=booking,
                status=AutoAssignmentRun.Status.RUNNING,
            ).first()
            if run is None:
                continue
            attempt = run.attempts.select_for_update().filter(
                status="ASSIGNED",
            ).order_by("-attempt_number", "-pk").first()
            if attempt is None:
                _close_run_for_stale_booking(run, booking)
                continue
            if _expire_offer_locked(run, booking, attempt, now):
                processed += 1
    return processed


def record_worker_heartbeat():
    with connection.cursor() as cursor:
        cursor.execute(
            """INSERT INTO marketplace_autoassignmentworkerheartbeat
                (id, last_seen_at, worker_id)
                VALUES (1, %s, %s)
                ON CONFLICT (id) DO UPDATE SET
                    last_seen_at = EXCLUDED.last_seen_at,
                    worker_id = EXCLUDED.worker_id""",
            [timezone.now(), f"{socket.gethostname()}:{os.getpid()}"],
        )


def auto_assignment_tracking(booking_id):
    booking = Booking.objects.filter(pk=booking_id).first()
    if booking is None:
        raise RecordNotFound
    run = booking.auto_assignment_runs.first()
    if run is None:
        return {
            "booking_id": booking.pk,
            "run": None,
            "worker": _worker_health(),
        }

    now = timezone.now()
    attempts = list(
        run.attempts.select_related("contractor__user")
        .order_by("attempt_number", "pk")
    )
    current = next((row for row in attempts if row.status == "ASSIGNED"), None)
    remaining = None
    if current and current.response_deadline:
        remaining = max(
            0,
            int((current.response_deadline - now).total_seconds() + 0.999),
        )
    return {
        "booking_id": booking.pk,
        "worker": _worker_health(),
        "booking_status": booking.status,
        "run": {
            "id": run.pk,
            "status": run.status,
            "started_at": run.started_at,
            "finished_at": run.finished_at,
            "response_timeout_seconds": run.response_timeout_seconds,
            "candidate_count": len(run.candidate_queue),
            "next_candidate_index": run.next_candidate_index,
            "current_contractor_id": current.contractor_id if current else None,
            "current_contractor_name": str(current.contractor) if current else None,
            "current_deadline": current.response_deadline if current else None,
            "seconds_remaining": remaining,
            "attempts": [
                {
                    "attempt_number": row.attempt_number,
                    "contractor_id": row.contractor_id,
                    "contractor_name": str(row.contractor),
                    "status": row.status,
                    "offered_at": row.created_at,
                    "response_deadline": row.response_deadline,
                    "responded_at": row.responded_at,
                    "ranking_position": row.ranking_position,
                    "ranking": row.ranking_snapshot,
                }
                for row in attempts
            ],
        },
    }


def _worker_health():
    heartbeat = AutoAssignmentWorkerHeartbeat.objects.filter(pk=1).first()
    if heartbeat is None:
        return {"healthy": False, "last_seen_at": None}
    stale_after = max(settings.AUTO_ASSIGN_WORKER_POLL_SECONDS * 3, 15)
    return {
        "healthy": heartbeat.last_seen_at >= timezone.now() - timedelta(seconds=stale_after),
        "last_seen_at": heartbeat.last_seen_at,
    }
