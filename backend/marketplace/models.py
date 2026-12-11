import uuid
from decimal import Decimal, ROUND_HALF_UP

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

class Category(models.Model):
    name = models.CharField(max_length=80, unique=True)
    icon = models.CharField(max_length=20)
    def __str__(self): return self.name

class Service(models.Model):
    category = models.ForeignKey(Category, on_delete=models.PROTECT, related_name="services")
    name = models.CharField(max_length=120, unique=True)
    description = models.TextField()
    price = models.DecimalField(max_digits=10, decimal_places=2)
    specifications = models.TextField(blank=True)
    commission_percent = models.DecimalField(max_digits=5, decimal_places=2, default=0, validators=[MinValueValidator(0), MaxValueValidator(100)])
    duration_minutes = models.PositiveIntegerField(default=60)
    active = models.BooleanField(default=True)
    def __str__(self): return self.name


class AdminProfile(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, primary_key=True, on_delete=models.PROTECT, related_name="admin_profile")
    full_name = models.CharField(max_length=150, blank=True)
    email = models.EmailField(blank=True)
    class Meta:
        db_table = "marketplace_admin"
    def __str__(self): return self.full_name or self.user.username

class Customer(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, primary_key=True, on_delete=models.PROTECT, related_name="customer_profile")
    full_name = models.CharField(max_length=150, blank=True)
    email = models.EmailField(blank=True)
    def __str__(self): return self.full_name or self.user.username

class Contractor(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="contractor_profile")
    category = models.ForeignKey(Category, on_delete=models.PROTECT)
    phone = models.CharField(max_length=15)
    def __str__(self): return self.user.first_name or self.user.username


class ContractorApplication(models.Model):
    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        APPROVED = "APPROVED", "Approved"
        DENIED = "DENIED", "Denied"

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="contractor_application",
    )
    category = models.ForeignKey(Category, on_delete=models.PROTECT)
    phone = models.CharField(max_length=15)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    created_at = models.DateTimeField(auto_now_add=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="reviewed_contractor_applications",
    )

    def __str__(self):
        return f"{self.user} contractor application ({self.status})"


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


class Payment(models.Model):
    booking = models.OneToOneField(Booking, on_delete=models.PROTECT, related_name="payment")
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    reference = models.UUIDField(unique=True, editable=False)
    mode = models.CharField(max_length=20, default="DEMO")
    created_at = models.DateTimeField(auto_now_add=True)


class ProviderSettlement(models.Model):
    booking = models.OneToOneField(Booking, on_delete=models.PROTECT, related_name="settlement")
    contractor = models.ForeignKey(Contractor, on_delete=models.PROTECT)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    commission = models.DecimalField(max_digits=10, decimal_places=2)
    mode = models.CharField(max_length=20, default="DEMO")
    created_at = models.DateTimeField(auto_now_add=True)


class JWTSession(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    refresh_id = models.UUIDField(default=uuid.uuid4, editable=False)
    password_hash = models.CharField(max_length=64)
    expires_at = models.DateTimeField(db_index=True)
