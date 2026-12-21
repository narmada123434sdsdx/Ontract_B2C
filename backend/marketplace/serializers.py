from rest_framework import serializers

from .models import Booking, Category, Service
from .services import booking_service, catalog_service
from .exceptions import WorkflowError
from .models import HomepageBanner
from .services import homepage_service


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

        read_only_fields = ["id", "image_url"]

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

    booking_reference = serializers.CharField(read_only=True)
    order_id = serializers.IntegerField(read_only=True, allow_null=True)
    order_reference = serializers.CharField(read_only=True, allow_null=True)
    booked_duration_minutes = serializers.IntegerField(read_only=True, allow_null=True)
    duration_minutes = serializers.SerializerMethodField()

    service_name = serializers.CharField(
        source="service.name",
        read_only=True
    )

    service = serializers.PrimaryKeyRelatedField(
        queryset=catalog_service.active_services_queryset()
    )

    payment_status = serializers.SerializerMethodField()

    settlement_status = serializers.SerializerMethodField()

    rating = serializers.SerializerMethodField()
    receipt = serializers.SerializerMethodField()

    phone = serializers.RegexField(r"^[0-9]{10}$")

    def get_duration_minutes(self, b):
        return b.booked_duration_minutes or b.service.duration_minutes

    def get_payment_status(self, b):
        return "DEMO_PAID" if hasattr(b, "payment") else "UNPAID"

    def get_settlement_status(self, b):
        return "DEMO_SETTLED" if hasattr(b, "settlement") else "PENDING"

    def get_rating(self, b):
        return b.review.rating if hasattr(b, "review") else None

    def get_receipt(self, b):

        payment = getattr(b, "payment", None)

        if (
            b.status not in (
                Booking.Status.PAID,
                Booking.Status.COMPLETED
            )
            or payment is None
            or payment.mode != "DEMO"
        ):
            return None

        return {
            "reference": str(payment.reference),
            "mode": payment.mode,
            "amount": str(payment.amount),
            "paid_at": payment.created_at.isoformat(),
            "customer_name": str(b.customer),
        }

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
            "receipt",
        ]

    def validate(self, attrs):

        try:

            booking_service.validate_booking(attrs)

        except WorkflowError as error:

            raise serializers.ValidationError(
                error.detail
            )

        return attrs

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


class CustomerBookingSerializer(BookingSerializer):
    contractor_contact = serializers.SerializerMethodField()
    awaiting_reassignment = serializers.SerializerMethodField()

    class Meta(BookingSerializer.Meta):
        fields = BookingSerializer.Meta.fields + ["contractor_contact", "awaiting_reassignment"]

    def get_awaiting_reassignment(self, booking):
        return booking.status == Booking.Status.CONFIRMED and any(
            row.status == "REJECTED" for row in booking.assignment_history.all()
        )

    def get_contractor_contact(self, booking):
        if booking.contractor_id and booking.status in (
            Booking.Status.IN_PROGRESS, Booking.Status.SERVICE_COMPLETED,
            Booking.Status.PAID, Booking.Status.COMPLETED,
        ):
            contractor = booking.contractor
            return {"name": str(contractor), "phone": contractor.phone, "email": contractor.user.email}
        return None
