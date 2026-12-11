from django.contrib.auth import get_user_model
from django.db import transaction

from ..models import Booking, BookingAssignment, Contractor, ContractorApplication
from .booking_repository import save_booking


def create_contractor(name, email, password, phone, category):
    with transaction.atomic():
        user = get_user_model().objects.create_user(
            username=email, email=email, first_name=name, password=password
        )
        return Contractor.objects.create(user=user, category=category, phone=phone)


def create_contractor_application(name, email, password, phone, category):
    with transaction.atomic():
        user = get_user_model()(
            username=email,
            email=email,
            first_name=name,
            is_active=False,
        )
        user.set_password(password)
        user.save()
        return ContractorApplication.objects.create(
            user=user,
            category=category,
            phone=phone,
        )


def contractor_applications():
    return ContractorApplication.objects.select_related(
        "user", "category", "reviewed_by"
    ).order_by("-created_at")


def lock_contractor_application(pk):
    return ContractorApplication.objects.select_for_update().select_related(
        "user", "category"
    ).filter(pk=pk).first()


def lock_eligible_contractor(booking, contractor_id=None):
    eligible = Contractor.objects.filter(
        user__is_active=True,
        user__is_staff=False,
        category_id=booking.service.category_id,
    )
    if contractor_id is not None:
        return eligible.select_for_update(of=("self",)).filter(pk=contractor_id).first()
    busy_ids = Booking.objects.filter(
        scheduled_date=booking.scheduled_date,
        scheduled_time=booking.scheduled_time,
        status__in=["ASSIGNED", "IN_PROGRESS"],
        contractor__isnull=False,
    ).values_list("contractor_id", flat=True)
    candidate = eligible.exclude(pk__in=busy_ids).order_by("pk").first()
    if candidate is None:
        return None
    return eligible.select_for_update(of=("self",)).filter(pk=candidate.pk).first()


def contractor_has_booking_at_time(contractor, booking):
    return Booking.objects.filter(
        contractor=contractor,
        scheduled_date=booking.scheduled_date,
        scheduled_time=booking.scheduled_time,
        status__in=["ASSIGNED", "IN_PROGRESS"],
    ).exists()


def create_booking_assignment(booking, contractor):
    booking.contractor = contractor
    booking.status = Booking.Status.ASSIGNED
    save_booking(booking, ["contractor", "status"])
    BookingAssignment.objects.create(booking=booking, contractor=contractor)


def contractor_bookings(contractor):
    return Booking.objects.filter(contractor=contractor).select_related(
        "service", "customer__user"
    ).order_by("-created_at")


def lock_contractor_booking(pk, contractor):
    return Booking.objects.select_for_update().filter(pk=pk, contractor=contractor).first()
