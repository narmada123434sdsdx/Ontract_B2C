from decimal import Decimal, ROUND_HALF_UP

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

from .accounts import Contractor, Customer
from .catalog import Service


class Booking(models.Model):
    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        CONFIRMED = "CONFIRMED", "Confirmed"
        ASSIGNED = "ASSIGNED", "Assigned"
        IN_PROGRESS = "IN_PROGRESS", "In progress"
        SERVICE_COMPLETED = "SERVICE_COMPLETED", "Service completed"
        PAID = "PAID", "Paid - awaiting settlement"
        COMPLETED = "COMPLETED", "Completed"
        CANCELLED = "CANCELLED", "Cancelled"
    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="bookings")
    contractor = models.ForeignKey(Contractor, null=True, blank=True, on_delete=models.PROTECT, related_name="jobs")
    service = models.ForeignKey(Service, on_delete=models.PROTECT)
    price = models.DecimalField(max_digits=10, decimal_places=2)
    specifications = models.TextField(blank=True)
    commission_percent = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    commission_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    provider_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    scheduled_date = models.DateField()
    scheduled_time = models.TimeField()
    address = models.CharField(max_length=300)
    phone = models.CharField(max_length=15)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    created_at = models.DateTimeField(auto_now_add=True)
    def __str__(self): return f"ON-{self.pk:05d} | {self.service}"


class BookingAssignment(models.Model):
    booking = models.ForeignKey(Booking, on_delete=models.PROTECT, related_name="assignment_history")
    contractor = models.ForeignKey(Contractor, on_delete=models.PROTECT)
    status = models.CharField(max_length=20, default="ASSIGNED")
    created_at = models.DateTimeField(auto_now_add=True)


class Review(models.Model):
    booking = models.OneToOneField(Booking, on_delete=models.PROTECT, related_name="review")
    rating = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    comment = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


def calculate_commission(price, percent):
    return (price * percent / Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
