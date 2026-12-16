from django.db.models import Count, Sum
from django.db import connection
from django.db.models import Q

from ..models import Booking, Contractor, ContractorApplication, Customer, Service, Payment, ProviderSettlement


def overview():
    with connection.cursor() as cursor:
        cursor.execute("SELECT status, COUNT(*) FROM marketplace_booking GROUP BY status")
        counts = dict(cursor.fetchall())
    return {
        "bookings": sum(counts.values()),
        "pending_applications": ContractorApplication.objects.filter(status=ContractorApplication.Status.PENDING).count(),
        "demo_payments": Payment.objects.filter(mode="DEMO").aggregate(total=Sum("amount"))["total"] or 0,
        "demo_commission": ProviderSettlement.objects.filter(mode="DEMO").aggregate(total=Sum("commission"))["total"] or 0,
        "pending": counts.get("PENDING", 0),
        "confirmed": counts.get("CONFIRMED", 0),
        "completed": counts.get("COMPLETED", 0),
        "cancelled": counts.get("CANCELLED", 0),
        "assigned": counts.get("ASSIGNED", 0),
        "in_progress": counts.get("IN_PROGRESS", 0),
        "contractors": Contractor.objects.count(),
        "awaiting_payment": counts.get("SERVICE_COMPLETED", 0),
        "awaiting_settlement": counts.get("PAID", 0),
        "customers": Customer.objects.filter(
            user__is_staff=False, user__contractor_profile__isnull=True
        ).count(),
        "services": Service.objects.filter(active=True).count(),
    }


def list_bookings():
    return Booking.objects.select_related(
        "customer__user", "service", "contractor__user"
    ).order_by("-created_at")


def list_customers():
    return (
        Customer.objects.filter(user__is_staff=False, user__contractor_profile__isnull=True)
        .select_related("user")
        .annotate(booking_count=Count("bookings"))
        .order_by("-user__date_joined")
    )


def list_contractors():
    return Contractor.objects.select_related("user", "category").order_by("id")


def finance_bookings():
    return (
        Booking.objects.filter(
            Q(payment__isnull=False)
            | Q(status=Booking.Status.SERVICE_COMPLETED)
        )
        .select_related(
            "customer",
            "contractor__user",
            "service",
            "payment",
            "settlement",
            "review",
        )
        .order_by("-created_at")
    )


def booking_has_settlement(booking):
    return hasattr(booking, "settlement")