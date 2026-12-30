from django.db.models import Avg, Count
from django.utils import timezone
from rest_framework import serializers

from .models import AutoAssignmentRun, Booking, Category, Service, HomepageBanner

from .services import (
    booking_service,
    catalog_service,
    homepage_service,
)

from .exceptions import WorkflowError
from .repositories.booking_repository import contractor_reviews


# =========================================================
# SHARED CATALOG IMAGE URL
# =========================================================

class CatalogImageSerializerMixin:

    def get_image_url(self, instance):

        if not instance.image:
            return None

        image_url = instance.image.url

        request = self.context.get("request")

        if request is not None:
            return request.build_absolute_uri(image_url)

        return image_url


# =========================================================
# CATEGORY SERIALIZER
# =========================================================

class CategorySerializer(
    CatalogImageSerializerMixin,
    serializers.ModelSerializer,
):

    image = serializers.FileField(
        write_only=True,
        required=False,
        allow_null=True,
    )

    image_url = serializers.SerializerMethodField()

    class Meta:

        model = Category

        fields = [
            "id",
            "name",
            "icon",
            "description",
            "image",
            "image_url",
            "display_order",
            "active",
        ]

        read_only_fields = [
            "id",
            "image_url",
        ]

        extra_kwargs = {
            "icon": {
                "required": False,
                "allow_blank": True,
            },
            "display_order": {
                "required": False,
                "min_value": 0,
            },
        }

    def create(self, validated_data):

        return catalog_service.create_category(
            validated_data
        )

    def update(self, instance, validated_data):

        return catalog_service.update_category(
            instance,
            validated_data,
        )


# =========================================================
# CUSTOMER SERVICE SERIALIZER
# =========================================================

class ServiceSerializer(
    CatalogImageSerializerMixin,
    serializers.ModelSerializer,
):

    category = CategorySerializer(read_only=True)

    image_url = serializers.SerializerMethodField()

    class Meta:

        model = Service

        fields = [
            "id",
            "category",
            "name",
            "description",
            "specifications",
            "price",
            "duration_minutes",
            "image_url",
            "is_featured",
            "display_order",
        ]

        read_only_fields = fields


# =========================================================
# ADMIN SERVICE SERIALIZER
# =========================================================

class AdminServiceSerializer(
    CatalogImageSerializerMixin,
    serializers.ModelSerializer,
):

    category = serializers.PrimaryKeyRelatedField(
        queryset=catalog_service.categories_queryset()
    )

    category_name = serializers.CharField(
        source="category.name",
        read_only=True,
    )

    price = serializers.DecimalField(
        max_digits=10,
        decimal_places=2,
        min_value=0,
    )

    duration_minutes = serializers.IntegerField(
        min_value=1,
    )

    commission_percent = serializers.DecimalField(
        max_digits=5,
        decimal_places=2,
        min_value=0,
        max_value=100,
        required=False,
    )

    active = serializers.BooleanField(
        default=False,
    )

    image = serializers.FileField(
        write_only=True,
        required=False,
        allow_null=True,
    )

    image_url = serializers.SerializerMethodField()

    class Meta:

        model = Service

        fields = [
            "id",
            "category",
            "category_name",
            "name",
            "description",
            "specifications",
            "price",
            "commission_percent",
            "duration_minutes",
            "active",
            "image",
            "image_url",
            "is_featured",
            "display_order",
        ]

        read_only_fields = [
            "id",
            "category_name",
            "image_url",
        ]

        extra_kwargs = {
            "display_order": {
                "required": False,
                "min_value": 0,
            },
            "is_featured": {
                "required": False,
            },
        }

    def create(self, validated_data):

        return catalog_service.create_service(
            validated_data
        )

    def update(self, instance, validated_data):

        return catalog_service.update_service(
            instance,
            validated_data,
        )


# =========================================================
# BOOKING SERIALIZER
# =========================================================

class BookingSerializer(serializers.ModelSerializer):

    booking_reference = serializers.CharField(
        read_only=True,
    )

    order_id = serializers.IntegerField(
        read_only=True,
        allow_null=True,
    )

    order_reference = serializers.CharField(
        read_only=True,
        allow_null=True,
    )

    booked_duration_minutes = serializers.IntegerField(
        read_only=True,
        allow_null=True,
    )

    duration_minutes = serializers.SerializerMethodField()

    service_name = serializers.CharField(
        source="service.name",
        read_only=True,
    )

    service = serializers.PrimaryKeyRelatedField(
        queryset=catalog_service.active_services_queryset()
    )

    payment_status = serializers.SerializerMethodField()

    settlement_status = serializers.SerializerMethodField()

    rating = serializers.SerializerMethodField()

    receipt = serializers.SerializerMethodField()

    complaint = serializers.SerializerMethodField()

    def get_complaint(self, booking):
        complaint = getattr(booking, "complaint", None)
        if complaint is None:
            return None
        photos = []
        for photo in complaint.photos.all():
            photos.append(f"/api/complaints/photos/{photo.pk}/")
        return {
            "id": complaint.pk,
            "description": complaint.description,
            "status": complaint.status,
            "admin_note": complaint.admin_note,
            "photos": photos,
            "created_at": complaint.created_at.isoformat(),
            "updated_at": complaint.updated_at.isoformat(),
        }

    phone = serializers.RegexField(
        r"^[0-9]{10}$"
    )

    # =====================================================
    # BOOKING DURATION
    # =====================================================

    def get_duration_minutes(self, b):

        return (
            b.booked_duration_minutes
            or b.service.duration_minutes
        )

    # =====================================================
    # PAYMENT STATUS
    # =====================================================

    def get_payment_status(self, b):

        payment = getattr(b, "payment", None)

        if payment is None:
            return "UNPAID"

        if payment.mode == "DEMO":
            return "DEMO_PAID"

        if payment.mode == "RAZORPAY":

            if payment.gateway_mode == "test":
                return "TEST_PAID"

            if payment.gateway_mode == "live":
                return "PAID"

        return "PAYMENT_REVIEW_REQUIRED"

    # =====================================================
    # SETTLEMENT STATUS
    # =====================================================

    def get_settlement_status(self, b):

        return (
            "DEMO_SETTLED"
            if hasattr(b, "settlement")
            else "PENDING"
        )

    # =====================================================
    # CUSTOMER RATING
    # =====================================================

    def get_rating(self, b):

        return (
            b.review.rating
            if hasattr(b, "review")
            else None
        )

    # =====================================================
    # PAYMENT RECEIPT
    # =====================================================

    def get_receipt(self, b):

        payment = getattr(b, "payment", None)

        if (
            b.status not in (
                Booking.Status.PAID,
                Booking.Status.COMPLETED,
            )
            or payment is None
        ):
            return None

        if payment.mode not in ("DEMO", "RAZORPAY"):
            return None

        if (
            payment.mode == "RAZORPAY"
            and payment.gateway_mode not in ("test", "live")
        ):
            return None

        payment_attempt = getattr(
            payment,
            "payment_attempt",
            None,
        )

        return {
            "reference": str(payment.reference),

            "mode": payment.mode,

            "gateway_mode": payment.gateway_mode or None,

            "amount": str(payment.amount),

            "currency": payment.currency,

            "paid_at": (
                payment.captured_at.isoformat()
                if payment.captured_at
                else (
                    payment.created_at.isoformat()
                    if payment.mode == "DEMO"
                    else None
                )
            ),

            "recorded_at": (
                payment.created_at.isoformat()
            ),

            "customer_name": str(b.customer),

            "gateway_payment_id": (
                payment_attempt.gateway_payment_id
                if payment_attempt
                else None
            ),

            "is_test_payment": (
                payment.mode == "DEMO"
                or payment.gateway_mode == "test"
            ),
        }

    # =====================================================
    # SERIALIZER MODEL CONFIGURATION
    # =====================================================

    class Meta:

        model = Booking

        fields = [
            "id",
            "booking_reference",
            "order_id",
            "order_reference",
            "service",
            "service_name",
            "price",
            "scheduled_date",
            "scheduled_time",
            "booked_duration_minutes",
            "duration_minutes",
            "address",
            "phone",
            "status",
            "created_at",
            "specifications",
            "commission_percent",
            "commission_amount",
            "provider_amount",
            "payment_status",
            "settlement_status",
            "rating",
            "receipt",
            "complaint",
        ]

        read_only_fields = [
            "id",
            "booking_reference",
            "order_id",
            "order_reference",
            "booked_duration_minutes",
            "duration_minutes",
            "price",
            "status",
            "created_at",
            "specifications",
            "commission_percent",
            "commission_amount",
            "provider_amount",
            "payment_status",
            "settlement_status",
            "rating",
            "receipt",
        ]

    # =====================================================
    # BOOKING VALIDATION
    # =====================================================

    def validate(self, attrs):

        try:

            booking_service.validate_booking(attrs)

        except WorkflowError as error:

            raise serializers.ValidationError(
                error.detail
            )

        return attrs

    # =====================================================
    # CREATE BOOKING
    # =====================================================

    def create(self, validated_data):

        return booking_service.create_booking(
            validated_data
        )


# =========================================================
# CUSTOMER HOMEPAGE BANNER SERIALIZER
# =========================================================

class HomepageBannerSerializer(
    CatalogImageSerializerMixin,
    serializers.ModelSerializer,
):

    image_url = serializers.SerializerMethodField()

    category_id = serializers.IntegerField(
        read_only=True,
        allow_null=True,
    )

    service_id = serializers.IntegerField(
        read_only=True,
        allow_null=True,
    )

    class Meta:

        model = HomepageBanner

        fields = [
            "id",
            "title",
            "subtitle",
            "image_url",
            "image_alt",
            "placement",
            "category_id",
            "service_id",
            "button_text",
            "display_order",
        ]

        read_only_fields = fields


# =========================================================
# ADMIN HOMEPAGE BANNER SERIALIZER
# =========================================================

class AdminHomepageBannerSerializer(
    CatalogImageSerializerMixin,
    serializers.ModelSerializer,
):

    image = serializers.FileField(
        write_only=True,
        required=False,
        allow_null=False,
    )

    image_url = serializers.SerializerMethodField()

    category = serializers.PrimaryKeyRelatedField(
        queryset=Category.objects.all(),
        required=False,
        allow_null=True,
    )

    service = serializers.PrimaryKeyRelatedField(
        queryset=Service.objects.all(),
        required=False,
        allow_null=True,
    )

    category_name = serializers.CharField(
        source="category.name",
        read_only=True,
        default=None,
    )

    service_name = serializers.CharField(
        source="service.name",
        read_only=True,
        default=None,
    )

    display_order = serializers.IntegerField(
        min_value=0,
        max_value=2147483647,
        required=False,
    )

    class Meta:

        model = HomepageBanner

        fields = [
            "id",
            "title",
            "subtitle",
            "image",
            "image_url",
            "image_alt",
            "placement",
            "category",
            "category_name",
            "service",
            "service_name",
            "button_text",
            "display_order",
            "is_active",
            "starts_at",
            "ends_at",
            "created_at",
            "updated_at",
        ]

        read_only_fields = [
            "id",
            "image_url",
            "category_name",
            "service_name",
            "created_at",
            "updated_at",
        ]

    def validate(self, attrs):

        homepage_service.validate_banner(
            attrs,
            self.instance,
        )

        return attrs

    def create(self, validated_data):

        return homepage_service.create_banner(
            validated_data
        )

    def update(self, instance, validated_data):

        return homepage_service.update_banner(
            instance.pk,
            validated_data,
        )


# =========================================================
# CUSTOMER BOOKING SERIALIZER
# =========================================================

class CustomerBookingSerializer(BookingSerializer):

    assigned_contractor = serializers.SerializerMethodField()

    contractor_contact = serializers.SerializerMethodField()

    awaiting_reassignment = serializers.SerializerMethodField()

    assignment_progress = serializers.SerializerMethodField()

    class Meta(BookingSerializer.Meta):

        fields = BookingSerializer.Meta.fields + [
            "contractor_contact",
            "awaiting_reassignment",
            "assigned_contractor",
            "assignment_progress",
        ]

    def get_assignment_progress(self, booking):
        runs = getattr(booking, "customer_auto_assignment_runs", None)
        if runs is None:
            run = booking.auto_assignment_runs.first()
        else:
            run = runs[0] if runs else None
        if run is None:
            return None

        attempts = list(run.attempts.all())
        current = next((row for row in attempts if row.status == "ASSIGNED"), None)
        now = timezone.now()
        remaining = None
        if current and current.response_deadline:
            remaining = max(
                0,
                int((current.response_deadline - now).total_seconds() + 0.999),
            )

        def public_name(contractor):
            return contractor.user.get_full_name().strip() or "Contractor"

        return {
            "status": run.status,
            "candidate_count": len(run.candidate_queue),
            "started_at": run.started_at,
            "finished_at": run.finished_at,
            "current_contractor": public_name(current.contractor) if current else None,
            "seconds_remaining": remaining,
            "attempts": [
                {
                    "number": row.attempt_number,
                    "contractor_name": public_name(row.contractor),
                    "status": row.status,
                }
                for row in attempts
            ],
        }

    # =====================================================
    # ASSIGNED PROFESSIONAL (customer-owned bookings only)
    # =====================================================

    def get_assigned_contractor(self, booking):
        # Do not expose a cancelled or rejected contractor, even if stale
        # contractor_id data remains on an old booking.
        if not booking.contractor_id or booking.status not in (
            Booking.Status.ASSIGNED,
            Booking.Status.IN_PROGRESS,
            Booking.Status.SERVICE_COMPLETED,
            Booking.Status.PAID,
            Booking.Status.COMPLETED,
        ):
            return None

        contractor = booking.contractor
        # Use the public display name; do not fall back to a login username
        # or email address before the contractor has accepted.
        name = contractor.user.get_full_name().strip() or "Assigned professional"

        # The list repository provides both annotations. Keep single-instance
        # serialization accurate too, without assuming the fields are present.
        if hasattr(booking, "contractor_rating_count") and hasattr(
            booking, "contractor_average_rating"
        ):
            count = booking.contractor_rating_count or 0
            average = booking.contractor_average_rating
        else:
            stats = contractor_reviews().filter(
                booking__contractor_id=booking.contractor_id
            ).aggregate(average=Avg("rating"), review_count=Count("pk"))
            count = stats["review_count"] or 0
            average = stats["average"]

        return {
            "name": name,
            "category": booking.service.category.name,
            "average_rating": (
                round(float(average), 1)
                if count > 0 and average is not None
                else None
            ),
            "rating_count": count,
            "acceptance_status": (
                "PENDING" if booking.status == Booking.Status.ASSIGNED
                else "ACCEPTED"
            ),
        }

    # =====================================================
    # CONTRACTOR REASSIGNMENT STATUS
    # =====================================================

    def get_awaiting_reassignment(self, booking):

        return (
            booking.status == Booking.Status.CONFIRMED
            and any(
                row.status in ("REJECTED", "TIMED_OUT")
                for row in booking.assignment_history.all()
            )
        )

    # =====================================================
    # CONTRACTOR CONTACT DETAILS
    # =====================================================

    def get_contractor_contact(self, booking):

        if (
            booking.contractor_id
            and booking.status in (
                Booking.Status.IN_PROGRESS,
                Booking.Status.SERVICE_COMPLETED,
                Booking.Status.PAID,
                Booking.Status.COMPLETED,
            )
        ):

            contractor = booking.contractor

            return {
                "name": str(contractor),
                "phone": contractor.phone,
                "email": contractor.user.email,
            }

        return None
