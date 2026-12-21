import uuid
from decimal import Decimal, ROUND_HALF_UP

from django.conf import settings
from django.core.validators import (
    MaxValueValidator,
    MinValueValidator,
)
from django.db import models


# =========================================================
# CATEGORY
# =========================================================

class Category(models.Model):
    name = models.CharField(
        max_length=80,
        unique=True,
    )

    icon = models.CharField(
        max_length=20,
    )

    description = models.TextField(
        blank=True,
        default="",
    )

    image = models.ImageField(
        upload_to="catalog/categories/",
        max_length=500,
        blank=True,
        default="",
    )

    display_order = models.PositiveIntegerField(
        default=0,
    )

    active = models.BooleanField(
        default=True,
    )

    def __str__(self):
        return self.name


# =========================================================
# SERVICE
# =========================================================

class Service(models.Model):
    category = models.ForeignKey(
        Category,
        on_delete=models.PROTECT,
        related_name="services",
    )

    name = models.CharField(
        max_length=120,
        unique=True,
    )

    description = models.TextField()

    price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
    )

    specifications = models.TextField(
        blank=True,
    )

    commission_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=0,
        validators=[
            MinValueValidator(0),
            MaxValueValidator(100),
        ],
    )

    duration_minutes = models.PositiveIntegerField(
        default=60,
    )

    active = models.BooleanField(
        default=True,
    )

    image = models.ImageField(
        upload_to="catalog/services/",
        max_length=500,
        blank=True,
        default="",
    )

    is_featured = models.BooleanField(
        default=False,
    )

    display_order = models.PositiveIntegerField(
        default=0,
    )

    def __str__(self):
        return self.name


# =========================================================
# HOMEPAGE BANNER
# =========================================================

class HomepageBanner(models.Model):

    class Placement(models.TextChoices):
        HERO = "HERO", "Homepage hero"
        PROMOTION = "PROMOTION", "Promotional banner"

    title = models.CharField(
        max_length=150,
    )

    subtitle = models.CharField(
        max_length=300,
        blank=True,
        default="",
    )

    image = models.ImageField(
        upload_to="catalog/banners/",
        max_length=500,
    )

    image_alt = models.CharField(
        max_length=200,
        blank=True,
        default="",
    )

    placement = models.CharField(
        max_length=20,
        choices=Placement.choices,
        default=Placement.HERO,
    )

    category = models.ForeignKey(
        Category,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="homepage_banners",
    )

    service = models.ForeignKey(
        Service,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="homepage_banners",
    )

    button_text = models.CharField(
        max_length=50,
        blank=True,
        default="",
    )

    display_order = models.PositiveIntegerField(
        default=0,
    )

    is_active = models.BooleanField(
        default=False,
    )

    starts_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    ends_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        ordering = ["display_order", "id"]

        indexes = [
            models.Index(
                fields=[
                    "placement",
                    "is_active",
                    "display_order",
                ],
                name="homepage_banner_lookup_idx",
            ),
        ]

        constraints = [
            models.CheckConstraint(
                check=(
                    models.Q(category__isnull=True)
                    | models.Q(service__isnull=True)
                ),
                name="banner_single_target",
            ),

            models.CheckConstraint(
                check=(
                    models.Q(starts_at__isnull=True)
                    | models.Q(ends_at__isnull=True)
                    | models.Q(
                        ends_at__gt=models.F("starts_at")
                    )
                ),
                name="banner_valid_schedule",
            ),
        ]

    def __str__(self):
        return self.title


# =========================================================
# ADMIN PROFILE
# =========================================================

class AdminProfile(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        primary_key=True,
        on_delete=models.PROTECT,
        related_name="admin_profile",
    )

    full_name = models.CharField(
        max_length=150,
        blank=True,
    )

    email = models.EmailField(
        blank=True,
    )

    class Meta:
        db_table = "marketplace_admin"

    def __str__(self):
        return self.full_name or self.user.username


# =========================================================
# CUSTOMER
# =========================================================

class Customer(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        primary_key=True,
        on_delete=models.PROTECT,
        related_name="customer_profile",
    )

    full_name = models.CharField(
        max_length=150,
        blank=True,
    )

    email = models.EmailField(
        blank=True,
    )

    def __str__(self):
        return self.full_name or self.user.username


# =========================================================
# CONTRACTOR
# =========================================================

class Contractor(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="contractor_profile",
    )

    category = models.ForeignKey(
        Category,
        on_delete=models.PROTECT,
    )

    categories = models.ManyToManyField(
        Category,
        blank=True,
        related_name="approved_contractors",
    )

    phone = models.CharField(
        max_length=15,
    )

    def __str__(self):
        return self.user.first_name or self.user.username


# =========================================================
# CONTRACTOR APPLICATION
# =========================================================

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

    category = models.ForeignKey(
        Category,
        on_delete=models.PROTECT
    )

    # Keep category as the primary/legacy category; all approved skills
    # are stored in categories.
    categories = models.ManyToManyField(
        Category,
        blank=True,
        related_name="contractor_applications",
    )

    phone = models.CharField(max_length=15)

    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.PENDING
    )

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
        return (
            f"{self.user} contractor application "
            f"({self.status})"
        )


class BookingOrder(models.Model):

    customer = models.ForeignKey(
        Customer,
        on_delete=models.PROTECT,
        related_name="orders"
    )

    request_id = models.UUIDField(editable=False)

    request_hash = models.CharField(
        max_length=64,
        editable=False
    )

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["customer", "request_id"],
                name="unique_customer_cart_request"
            )
        ]

    def __str__(self):
        return f"ORD-{self.pk:05d}" if self.pk is not None else "New order"


class Booking(models.Model):

    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        CONFIRMED = "CONFIRMED", "Confirmed"
        ASSIGNED = "ASSIGNED", "Assigned"
        IN_PROGRESS = "IN_PROGRESS", "In progress"
        SERVICE_COMPLETED = (
            "SERVICE_COMPLETED",
            "Service completed",
        )
        PAID = "PAID", "Paid - awaiting settlement"
        COMPLETED = "COMPLETED", "Completed"
        CANCELLED = "CANCELLED", "Cancelled"

    customer = models.ForeignKey(
        Customer,
        on_delete=models.PROTECT,
        related_name="bookings"
    )

    order = models.ForeignKey(
        BookingOrder,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="bookings"
    )

    contractor = models.ForeignKey(
        Contractor,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="jobs"
    )

    service = models.ForeignKey(
        Service,
        on_delete=models.PROTECT
    )

    # Snapshot the service category prefix when a booking is created.
    # Historical bookings keep their original ON references.
    reference_prefix = models.CharField(
        max_length=24,
        default="ON",
        editable=False
    )

    price = models.DecimalField(
        max_digits=10,
        decimal_places=2
    )

    specifications = models.TextField(blank=True)

    commission_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=0
    )

    commission_amount = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=0
    )

    provider_amount = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=0
    )

    scheduled_date = models.DateField()
    scheduled_time = models.TimeField()

    booked_duration_minutes = models.PositiveIntegerField(
        null=True,
        blank=True
    )

    address = models.CharField(max_length=300)
    phone = models.CharField(max_length=15)

    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING
    )

    created_at = models.DateTimeField(auto_now_add=True)

    @property
    def booking_reference(self):
        if self.pk is None:
            return ""
        return f"{self.reference_prefix}-{self.pk:05d}"

    @property
    def order_reference(self):
        if self.order_id is None:
            return None
        return f"ORD-{self.order_id:05d}"

    def __str__(self):
        return f"{self.booking_reference or 'New booking'} | {self.service}"


# =========================================================
# BOOKING ASSIGNMENT
# =========================================================

class BookingAssignment(models.Model):
    booking = models.ForeignKey(
        Booking,
        on_delete=models.PROTECT,
        related_name="assignment_history",
    )

    contractor = models.ForeignKey(
        Contractor,
        on_delete=models.PROTECT,
    )

    status = models.CharField(
        max_length=20,
        default="ASSIGNED",
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )


# =========================================================
# CUSTOMER REVIEW
# =========================================================

class Review(models.Model):
    booking = models.OneToOneField(
        Booking,
        on_delete=models.PROTECT,
        related_name="review",
    )

    rating = models.PositiveSmallIntegerField(
        validators=[
            MinValueValidator(1),
            MaxValueValidator(5),
        ],
    )

    comment = models.CharField(
        max_length=500,
        blank=True,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )


# =========================================================
# COMMISSION CALCULATION
# =========================================================

def calculate_commission(price, percent):
    return (
        price * percent / Decimal("100")
    ).quantize(
        Decimal("0.01"),
        rounding=ROUND_HALF_UP,
    )


# =========================================================
# PAYMENT
# =========================================================

class Payment(models.Model):
    booking = models.OneToOneField(
        Booking,
        on_delete=models.PROTECT,
        related_name="payment",
    )

    amount = models.DecimalField(
        max_digits=10,
        decimal_places=2,
    )

    reference = models.UUIDField(
        unique=True,
        editable=False,
    )

    mode = models.CharField(
        max_length=20,
        default="DEMO",
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )


# =========================================================
# PROVIDER SETTLEMENT
# =========================================================

class ProviderSettlement(models.Model):
    booking = models.OneToOneField(
        Booking,
        on_delete=models.PROTECT,
        related_name="settlement",
    )

    contractor = models.ForeignKey(
        Contractor,
        on_delete=models.PROTECT,
    )

    amount = models.DecimalField(
        max_digits=10,
        decimal_places=2,
    )

    commission = models.DecimalField(
        max_digits=10,
        decimal_places=2,
    )

    mode = models.CharField(
        max_length=20,
        default="DEMO",
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )


# =========================================================
# JWT SESSION
# =========================================================

class JWTSession(models.Model):
    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
    )

    refresh_id = models.UUIDField(
        default=uuid.uuid4,
        editable=False,
    )

    password_hash = models.CharField(
        max_length=64,
    )

    expires_at = models.DateTimeField(
        db_index=True,
    )


# =========================================================
# LOGIN OTP CHALLENGE
# =========================================================

class LoginOTPChallenge(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="login_otp_challenges",
    )
    portal = models.CharField(max_length=20)
    email = models.EmailField()
    otp_hash = models.CharField(max_length=64, blank=True)
    otp_code = models.CharField(max_length=10, null=True, blank=True, editable=False)
    email_sent = models.BooleanField(default=False)
    expires_at = models.DateTimeField(db_index=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    resend_available_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "otp_codes_t"
        constraints = [
            models.UniqueConstraint(fields=["user", "portal"], name="unique_login_otp_per_portal"),
        ]
