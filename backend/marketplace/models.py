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
    name = models.CharField(max_length=80, unique=True)
    icon = models.CharField(max_length=20)
    description = models.TextField(blank=True, default="")

    image = models.ImageField(
        upload_to="catalog/categories/",
        max_length=500,
        blank=True,
        default="",
    )

    display_order = models.PositiveIntegerField(default=0)
    active = models.BooleanField(default=True)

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

    name = models.CharField(max_length=120, unique=True)
    description = models.TextField()

    price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
    )

    specifications = models.TextField(blank=True)

    commission_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=0,
        validators=[
            MinValueValidator(0),
            MaxValueValidator(100),
        ],
    )

    duration_minutes = models.PositiveIntegerField(default=60)
    active = models.BooleanField(default=True)

    image = models.ImageField(
        upload_to="catalog/services/",
        max_length=500,
        blank=True,
        default="",
    )

    is_featured = models.BooleanField(default=False)
    display_order = models.PositiveIntegerField(default=0)

    def __str__(self):
        return self.name


# =========================================================
# HOMEPAGE BANNER
# =========================================================

class HomepageBanner(models.Model):

    class Placement(models.TextChoices):
        HERO = "HERO", "Homepage hero"
        PROMOTION = "PROMOTION", "Promotional banner"

    title = models.CharField(max_length=150)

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

    display_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=False)

    starts_at = models.DateTimeField(null=True, blank=True)
    ends_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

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

    full_name = models.CharField(max_length=150, blank=True)
    email = models.EmailField(blank=True)

    class Meta:
        db_table = "marketplace_admin"

    def __str__(self):
        return self.full_name or self.user.username


# =========================================================
# CUSTOMER
# =========================================================

class Customer(models.Model):
    saved_address = models.CharField(max_length=300, blank=True, default="")
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        primary_key=True,
        on_delete=models.PROTECT,
        related_name="customer_profile",
    )

    full_name = models.CharField(max_length=150, blank=True)
    email = models.EmailField(blank=True)

    title = models.CharField(
        max_length=5,
        blank=True,
        default="",
    )

    contact_phone = models.CharField(
        max_length=10,
        blank=True,
        default="",
    )

    date_of_birth = models.DateField(
        null=True,
        blank=True,
    )

    anniversary = models.DateField(
        null=True,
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

    phone = models.CharField(max_length=15)

    # Created and activated through Razorpay Route onboarding.
    razorpay_account_id = models.CharField(max_length=80, blank=True, default="", db_index=True)
    razorpay_account_status = models.CharField(max_length=24, blank=True, default="NOT_LINKED")
    razorpay_admin_approved = models.BooleanField(default=False)
    payout_bank_last4 = models.CharField(max_length=4, blank=True, default="")
    payout_bank_ifsc = models.CharField(max_length=11, blank=True, default="")
    route_onboarding_key = models.UUIDField(null=True, blank=True, unique=True)
    profile_review_status = models.CharField(max_length=16, default="APPROVED")
    pending_profile_name = models.CharField(max_length=150, blank=True, default="")
    pending_profile_phone = models.CharField(max_length=15, blank=True, default="")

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
        on_delete=models.PROTECT,
    )

    # Primary category is retained for compatibility.
    # All approved skills are stored in categories.
    categories = models.ManyToManyField(
        Category,
        blank=True,
        related_name="contractor_applications",
    )

    phone = models.CharField(max_length=15)

    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.PENDING,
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


# =========================================================
# BOOKING ORDER
# =========================================================

class BookingOrder(models.Model):
    customer = models.ForeignKey(
        Customer,
        on_delete=models.PROTECT,
        related_name="orders",
    )

    request_id = models.UUIDField(editable=False)

    request_hash = models.CharField(
        max_length=64,
        editable=False,
    )

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["customer", "request_id"],
                name="unique_customer_cart_request",
            ),
        ]

    def __str__(self):
        return (
            f"ORD-{self.pk:05d}"
            if self.pk is not None
            else "New order"
        )


# =========================================================
# BOOKING
# =========================================================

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
        related_name="bookings",
    )

    order = models.ForeignKey(
        BookingOrder,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="bookings",
    )

    contractor = models.ForeignKey(
        Contractor,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="jobs",
    )

    service = models.ForeignKey(
        Service,
        on_delete=models.PROTECT,
    )

    # Preserve the category prefix at booking creation time.
    reference_prefix = models.CharField(
        max_length=24,
        default="ON",
        editable=False,
    )

    price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
    )

    specifications = models.TextField(blank=True)

    commission_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=0,
    )

    commission_amount = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=0,
    )

    provider_amount = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=0,
    )

    scheduled_date = models.DateField()
    scheduled_time = models.TimeField()

    booked_duration_minutes = models.PositiveIntegerField(
        null=True,
        blank=True,
    )

    address = models.CharField(max_length=300)
    phone = models.CharField(max_length=15)

    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING,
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
        return (
            f"{self.booking_reference or 'New booking'}"
            f" | {self.service}"
        )


# =========================================================
# BOOKING ASSIGNMENT
# =========================================================

class AutoAssignmentRun(models.Model):

    class Status(models.TextChoices):
        RUNNING = "RUNNING", "Running"
        ACCEPTED = "ACCEPTED", "Accepted"
        EXHAUSTED = "EXHAUSTED", "No contractor accepted"
        CANCELLED = "CANCELLED", "Cancelled"
        OVERRIDDEN = "OVERRIDDEN", "Manually overridden"

    booking = models.ForeignKey(
        Booking,
        on_delete=models.PROTECT,
        related_name="auto_assignment_runs",
    )
    started_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="started_auto_assignment_runs",
    )
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.RUNNING,
    )
    response_timeout_seconds = models.PositiveIntegerField()
    candidate_queue = models.JSONField(default=list)
    next_candidate_index = models.PositiveIntegerField(default=0)
    started_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-started_at", "-pk"]
        indexes = [
            models.Index(
                fields=["status", "started_at"],
                name="auto_assign_run_state_idx",
            ),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["booking"],
                condition=models.Q(status="RUNNING"),
                name="one_active_auto_assignment",
            ),
        ]


class AutoAssignmentWorkerHeartbeat(models.Model):
    last_seen_at = models.DateTimeField()
    worker_id = models.CharField(max_length=120)

    class Meta:
        verbose_name = "automatic assignment worker heartbeat"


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

    auto_run = models.ForeignKey(
        AutoAssignmentRun,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="attempts",
    )

    attempt_number = models.PositiveIntegerField(default=1)

    response_deadline = models.DateTimeField(null=True, blank=True)

    responded_at = models.DateTimeField(null=True, blank=True)

    ranking_position = models.PositiveIntegerField(null=True, blank=True)

    ranking_snapshot = models.JSONField(default=dict, blank=True)

    status = models.CharField(
        max_length=20,
        default="ASSIGNED",
    )

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [
            models.Index(
                fields=["status", "response_deadline"],
                name="assign_deadline_lookup_idx",
            ),
        ]


# =========================================================
# CUSTOMER WORK COMPLAINT
# =========================================================

class BookingComplaint(models.Model):

    class Status(models.TextChoices):
        OPEN = "OPEN", "Open"
        SENT_TO_CONTRACTOR = "SENT_TO_CONTRACTOR", "Correction requested"
        CORRECTION_SUBMITTED = "CORRECTION_SUBMITTED", "Correction submitted"
        CLOSED = "CLOSED", "Closed by customer"

    booking = models.OneToOneField(
        Booking,
        on_delete=models.PROTECT,
        related_name="complaint",
    )
    description = models.TextField(max_length=2000)
    status = models.CharField(
        max_length=24,
        choices=Status.choices,
        default=Status.OPEN,
    )
    admin_note = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)


class BookingComplaintPhoto(models.Model):
    complaint = models.ForeignKey(
        BookingComplaint,
        on_delete=models.PROTECT,
        related_name="photos",
    )
    image = models.ImageField(upload_to="complaints/", max_length=500)
    created_at = models.DateTimeField(auto_now_add=True)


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

    created_at = models.DateTimeField(auto_now_add=True)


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
# SUCCESSFUL PAYMENT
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

    currency = models.CharField(
        max_length=3,
        default="INR",
    )

    gateway_mode = models.CharField(
        max_length=10,
        blank=True,
        default="",
    )

    payment_attempt = models.OneToOneField(
        "PaymentAttempt",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="recorded_payment",
    )

    captured_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    created_at = models.DateTimeField(auto_now_add=True)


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

    payout_reference = models.CharField(
        max_length=80,
        blank=True,
        default="",
    )

    payout_batch_id = models.UUIDField(null=True, blank=True, db_index=True)
    transfer_status = models.CharField(max_length=24, default="PENDING")
    gateway_transfer_id = models.CharField(max_length=100, blank=True, default=None, unique=True, null=True)
    transfer_error = models.CharField(max_length=240, blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)

    settled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="provider_settlements_recorded",
    )

    created_at = models.DateTimeField(auto_now_add=True)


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

    password_hash = models.CharField(max_length=64)
    expires_at = models.DateTimeField(db_index=True)


# =========================================================
# LOGIN OTP CHALLENGE
# =========================================================

class LoginOTPChallenge(models.Model):
    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="login_otp_challenges",
    )

    portal = models.CharField(max_length=20)
    email = models.EmailField()

    otp_hash = models.CharField(
        max_length=64,
        blank=True,
    )

    otp_code = models.CharField(
        max_length=10,
        null=True,
        blank=True,
        editable=False,
    )

    email_sent = models.BooleanField(default=False)
    expires_at = models.DateTimeField(db_index=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    resend_available_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "otp_codes_t"

        constraints = [
            models.UniqueConstraint(
                fields=["user", "portal"],
                name="unique_login_otp_per_portal",
            ),
        ]


# =========================================================
# PAYMENT GATEWAY ORDER
# =========================================================

class PaymentOrder(models.Model):

    class Status(models.TextChoices):
        CREATING = "CREATING", "Creating"
        CREATED = "CREATED", "Created"
        ATTEMPTED = "ATTEMPTED", "Attempted"
        PAID = "PAID", "Paid"
        FAILED = "FAILED", "Failed"
        UNKNOWN = "UNKNOWN", "Unknown outcome"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    booking = models.ForeignKey(
        Booking,
        on_delete=models.PROTECT,
        related_name="payment_orders",
    )

    idempotency_key = models.UUIDField(
        editable=False,
    )

    gateway = models.CharField(
        max_length=20,
        default="RAZORPAY",
    )

    gateway_mode = models.CharField(
        max_length=10,
        choices=[
            ("test", "Test"),
            ("live", "Live"),
        ],
    )

    gateway_order_id = models.CharField(
        max_length=100,
        unique=True,
        null=True,
        blank=True,
    )

    receipt = models.CharField(
        max_length=40,
        unique=True,
    )

    # Gateway amount stored in paise.
    amount_minor = models.PositiveBigIntegerField()

    currency = models.CharField(
        max_length=3,
        default="INR",
    )

    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.CREATING,
    )

    failure_code = models.CharField(
        max_length=100,
        blank=True,
        default="",
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["booking", "idempotency_key"],
                name="unique_booking_payment_request",
            ),
            models.UniqueConstraint(
                fields=["booking"],
                condition=models.Q(
                    status__in=[
                        "CREATING",
                        "CREATED",
                        "ATTEMPTED",
                        "UNKNOWN",
                    ]
                ),
                name="unique_active_booking_pay_order",
            ),
            models.CheckConstraint(
                check=models.Q(amount_minor__gt=0),
                name="payment_order_positive_amount",
            ),
        ]

        indexes = [
            models.Index(
                fields=["status", "updated_at"],
                name="pay_order_status_updated_idx",
            ),
        ]

    def __str__(self):
        return f"{self.receipt} | {self.status}"


# =========================================================
# PAYMENT ATTEMPT
# =========================================================

class PaymentAttempt(models.Model):

    class Status(models.TextChoices):
        CREATED = "CREATED", "Created"
        AUTHORIZED = "AUTHORIZED", "Authorized"
        CAPTURED = "CAPTURED", "Captured"
        FAILED = "FAILED", "Failed"
        REFUNDED = "REFUNDED", "Refunded"

    payment_order = models.ForeignKey(
        PaymentOrder,
        on_delete=models.PROTECT,
        related_name="attempts",
    )

    gateway_payment_id = models.CharField(
        max_length=100,
        unique=True,
    )

    amount_minor = models.PositiveBigIntegerField()

    currency = models.CharField(
        max_length=3,
        default="INR",
    )

    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.CREATED,
    )

    method = models.CharField(
        max_length=30,
        blank=True,
        default="",
    )

    failure_code = models.CharField(
        max_length=100,
        blank=True,
        default="",
    )

    captured_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                check=models.Q(amount_minor__gt=0),
                name="payment_attempt_positive_amount",
            ),
        ]

        indexes = [
            models.Index(
                fields=["payment_order", "status"],
                name="pay_attempt_order_status_idx",
            ),
        ]

    def __str__(self):
        return (
            f"{self.gateway_payment_id} | {self.status}"
        )


# =========================================================
# PAYMENT WEBHOOK EVENT
# =========================================================

class PaymentWebhookEvent(models.Model):

    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        PROCESSING = "PROCESSING", "Processing"
        PROCESSED = "PROCESSED", "Processed"
        FAILED = "FAILED", "Failed"
        IGNORED = "IGNORED", "Ignored"

    gateway = models.CharField(
        max_length=20,
        default="RAZORPAY",
    )

    gateway_mode = models.CharField(
        max_length=10,
    )

    event_id = models.CharField(
        max_length=150,
    )

    event_type = models.CharField(
        max_length=100,
    )

    # Store only required, sanitized webhook information.
    payload = models.JSONField(
        default=dict,
    )

    payload_hash = models.CharField(
        max_length=64,
    )

    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING,
    )

    attempts = models.PositiveIntegerField(
        default=0,
    )

    next_attempt_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    processing_started_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    processed_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    last_error = models.CharField(
        max_length=255,
        blank=True,
        default="",
    )

    received_at = models.DateTimeField(
        auto_now_add=True,
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=[
                    "gateway",
                    "gateway_mode",
                    "event_id",
                ],
                name="unique_gateway_webhook_event",
            ),
        ]

        indexes = [
            models.Index(
                fields=["status", "next_attempt_at"],
                name="webhook_status_retry_idx",
            ),
        ]

    def __str__(self):
        return f"{self.event_type} | {self.status}"


# =========================================================
# TRANSACTIONAL OUTBOX
# =========================================================

class OutboxEvent(models.Model):

    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        PROCESSING = "PROCESSING", "Processing"
        PUBLISHED = "PUBLISHED", "Published"
        FAILED = "FAILED", "Failed"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    event_type = models.CharField(
        max_length=100,
    )

    event_version = models.PositiveSmallIntegerField(
        default=1,
    )

    aggregate_type = models.CharField(
        max_length=50,
    )

    aggregate_id = models.CharField(
        max_length=100,
    )

    deduplication_key = models.CharField(
        max_length=150,
        unique=True,
    )

    topic = models.CharField(
        max_length=150,
    )

    payload = models.JSONField(
        default=dict,
    )

    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING,
    )

    attempts = models.PositiveIntegerField(
        default=0,
    )

    next_attempt_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    locked_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    lock_token = models.UUIDField(
        null=True,
        blank=True,
    )

    published_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    last_error = models.CharField(
        max_length=255,
        blank=True,
        default="",
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    class Meta:
        indexes = [
            models.Index(
                fields=[
                    "status",
                    "next_attempt_at",
                    "created_at",
                ],
                name="outbox_pending_events_idx",
            ),
            models.Index(
                fields=[
                    "aggregate_type",
                    "aggregate_id",
                ],
                name="outbox_aggregate_lookup_idx",
            ),
        ]

    def __str__(self):
        return f"{self.event_type} | {self.status}"


# =========================================================
# CUSTOMER PROFILE EMAIL VERIFICATION
# =========================================================

class ProfileEmailOTPChallenge(models.Model):
    # One challenge per account; the UUID changes when a new code is issued.
    customer = models.OneToOneField(
        Customer, primary_key=True, on_delete=models.CASCADE,
        related_name="profile_email_otp",
    )
    challenge_id = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    session_id = models.CharField(max_length=64, blank=True)
    email = models.EmailField(blank=True)
    otp_hash = models.CharField(max_length=64, blank=True, editable=False)
    payload_hash = models.CharField(max_length=64, blank=True, editable=False)
    account_hash = models.CharField(max_length=64, blank=True, editable=False)
    email_sent = models.BooleanField(default=False)
    expires_at = models.DateTimeField(null=True, blank=True)
    resend_available_at = models.DateTimeField(null=True, blank=True)
    reauth_expires_at = models.DateTimeField(null=True, blank=True)
    window_started_at = models.DateTimeField(null=True, blank=True)
    request_count = models.PositiveSmallIntegerField(default=0)
    attempts = models.PositiveSmallIntegerField(default=0)

    class Meta:
        db_table = "profile_email_otp_t"


# =========================================================
# ROLE-BASED PORTAL NOTIFICATIONS
# =========================================================

class PortalNotification(models.Model):
    class Role(models.TextChoices):
        ADMIN = "admin", "Admin"
        CONTRACTOR = "contractor", "Contractor"

    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
        related_name="portal_notifications",
    )
    role = models.CharField(max_length=12, choices=Role.choices)
    title = models.CharField(max_length=150)
    message = models.CharField(max_length=300)
    section = models.CharField(max_length=30, blank=True, default="")
    booking_id = models.PositiveBigIntegerField(null=True, blank=True)
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-pk"]
        indexes = [
            models.Index(fields=["recipient", "role", "read_at"], name="portal_notice_unread_idx"),
            models.Index(fields=["recipient", "role", "-created_at"], name="portal_notice_recent_idx"),
        ]


class CustomerPushSubscription(models.Model):
    # One subscription per authenticated customer session. Logging out removes
    # it through the FK cascade; an expired/revoked session cannot receive pushes.
    session = models.OneToOneField(
        JWTSession, on_delete=models.CASCADE,
        related_name="customer_push_subscription",
    )
    endpoint_hash = models.CharField(max_length=64, unique=True)
    endpoint = models.TextField()
    p256dh = models.CharField(max_length=128)
    auth = models.CharField(max_length=64)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]


# =========================================================
# FIREBASE CLOUD MESSAGING — CUSTOMER INSTALLATION REGISTRATION
# =========================================================

class CustomerFCMRegistration(models.Model):
    session = models.OneToOneField(
        JWTSession, on_delete=models.CASCADE,
        related_name="customer_fcm_registration",
    )
    fid = models.CharField(max_length=22, db_index=True)
    # Preserve the existing table and earlier customer registrations.
    role = models.CharField(max_length=10, default="customer", choices=[
        ("customer", "Customer"), ("admin", "Admin"), ("contractor", "Contractor"),
    ], db_index=True)
    updated_at = models.DateTimeField(auto_now=True)
    last_test_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-updated_at"]
        constraints = [
            models.UniqueConstraint(fields=["role", "fid"], name="unique_portal_fcm_installation"),
        ]
