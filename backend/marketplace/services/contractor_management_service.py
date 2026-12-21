"""Contractor management queries and transactional admin workflows."""
from decimal import Decimal

from django.db import transaction
from django.db.models import Avg, Count, Q, Sum

from ..contractor_categories import category_payload
from ..exceptions import RecordNotFound, WorkflowError
from ..models import Booking, Contractor, ContractorApplication, JWTSession, ProviderSettlement
from . import contractor_service

OPEN_JOBS = (Booking.Status.ASSIGNED, Booking.Status.IN_PROGRESS)
WORK_DONE = (
    Booking.Status.SERVICE_COMPLETED, Booking.Status.PAID, Booking.Status.COMPLETED,
)


def contractor_queryset():
    return Contractor.objects.select_related("user", "category").annotate(
        jobs_count=Count("jobs", distinct=True),
        open_count=Count("jobs", filter=Q(jobs__status__in=OPEN_JOBS), distinct=True),
        completed_count=Count("jobs", filter=Q(jobs__status__in=WORK_DONE), distinct=True),
        average_rating=Avg("jobs__review__rating"),
        rating_count=Count("jobs__review", distinct=True),
    ).order_by("id")


def contractor_data(c):
    return {
        "id": c.pk,
        "reference": f"CTR-{c.pk:05d}",
        "name": str(c),
        "email": c.user.email,
        "phone": c.phone,
        "active": c.user.is_active,
        "joined_at": c.user.date_joined.isoformat(),
        **category_payload(c),
        "jobs_count": c.jobs_count,
        "open_count": c.open_count,
        "completed_count": c.completed_count,
        "average_rating": round(c.average_rating, 1) if c.average_rating is not None else None,
        "rating_count": c.rating_count,
    }


def locked_contractor(pk):
    c = Contractor.objects.select_for_update().filter(pk=pk).first()
    if c is None:
        raise RecordNotFound
    return c


def detail_record(pk):
    c = contractor_queryset().filter(pk=pk).first()
    if c is None:
        raise RecordNotFound

    jobs = c.jobs.select_related("service", "review", "payment", "settlement").order_by(
        "-scheduled_date", "-scheduled_time", "-pk"
    )
    history = []
    for b in jobs[:100]:
        review = getattr(b, "review", None)
        payment = getattr(b, "payment", None)
        settlement = getattr(b, "settlement", None)
        history.append({
            "id": b.pk,
            "booking_reference": b.booking_reference,
            "order_reference": b.order_reference,
            "service_name": b.service.name,
            "scheduled_date": b.scheduled_date,
            "scheduled_time": b.scheduled_time.strftime("%H:%M"),
            "duration_minutes": b.booked_duration_minutes or b.service.duration_minutes,
            "status": b.status,
            "price": str(b.price),
            "rating": review.rating if review is not None else None,
            "payment_mode": payment.mode if payment is not None else None,
            "settlement_mode": settlement.mode if settlement is not None else None,
            "settled_amount": str(settlement.amount) if settlement is not None else None,
        })

    # Split by settlement mode: demo/test amounts must not be portrayed as live payouts.
    settlements = ProviderSettlement.objects.filter(contractor_id=pk).values("mode").annotate(
        total=Sum("amount"), count=Count("id"),
    ).order_by("mode")
    awaiting = c.jobs.filter(
        status=Booking.Status.PAID,
        payment__isnull=False,
        settlement__isnull=True,
    ).values("payment__mode").annotate(
        total=Sum("provider_amount"), count=Count("id"),
    ).order_by("payment__mode")
    data = contractor_data(c)
    data.update({
        "bookings": history,
        "history_limit": 100,
        "settlements": [
            {"mode": r["mode"], "amount": str(r["total"] or Decimal("0")), "count": r["count"]}
            for r in settlements
        ],
        "awaiting": [
            {"mode": r["payment__mode"], "amount": str(r["total"] or Decimal("0")), "count": r["count"]}
            for r in awaiting
        ],
    })
    return data


def list_contractors():
    rows = [contractor_data(c) for c in contractor_queryset()]
    active = sum(1 for c in rows if c["active"])
    return {
        "summary": {
            "total": len(rows),
            "active": active,
            "inactive": len(rows) - active,
            "pending": ContractorApplication.objects.filter(
                status=ContractorApplication.Status.PENDING
            ).count(),
        },
        "contractors": rows,
    }


@transaction.atomic
def create_contractor(validated_data, reviewer):
    data = dict(validated_data)
    data["category"] = data["category_ids"][0]
    application = contractor_service.submit_contractor_application(data)
    # Ensure all categories are recorded even for older repository helpers.
    application.categories.set(data["category_ids"])
    contractor_service.review_contractor_application(
        application.pk, "approve", reviewer
    )
    contractor = Contractor.objects.get(user_id=application.user_id)
    contractor.categories.set(data["category_ids"])
    return contractor_data(contractor_queryset().get(pk=contractor.pk))


@transaction.atomic
def edit_contractor(pk, data):
    categories = data["category_ids"]
    c = locked_contractor(pk)
    c.user.first_name = data["name"]
    c.user.save(update_fields=["first_name"])
    c.phone = data["phone"]
    if c.category_id not in {category.pk for category in categories}:
        c.category = categories[0]
    c.save(update_fields=["phone", "category"])
    c.categories.set(categories)
    # Login email and existing booking/payment/settlement records are unchanged.
    return contractor_data(contractor_queryset().get(pk=c.pk))


@transaction.atomic
def set_active(pk, active):
    c = locked_contractor(pk)
    # Assignment takes the same contractor row lock and checks availability
    # again. Do not disable an account needed for unfinished service work.
    if not active and c.jobs.filter(status__in=OPEN_JOBS).exists():
        raise WorkflowError(
            "Finish, cancel or reassign all assigned/in-progress jobs before deactivating this account.",
            status_code=409,
        )
    c.user.is_active = active
    c.user.save(update_fields=["is_active"])
    if not active:
        JWTSession.objects.filter(user_id=c.user_id).delete()
    return contractor_data(contractor_queryset().get(pk=c.pk))
