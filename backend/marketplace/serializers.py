from rest_framework import serializers

from .models import Booking, Category, Service
from .services import booking_service, catalog_service
from .services.service_errors import WorkflowError

class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ["id", "name", "icon"]
    def create(self, validated_data):
        return catalog_service.create_category(validated_data)
    def update(self, instance, validated_data):
        return catalog_service.update_category(instance, validated_data)
class ServiceSerializer(serializers.ModelSerializer):
    category = CategorySerializer(read_only=True)
    class Meta:
        model = Service
        fields = ["id", "category", "name", "description", "specifications", "price", "duration_minutes"]


class BookingSerializer(serializers.ModelSerializer):
    service_name = serializers.CharField(source="service.name", read_only=True)
    service = serializers.PrimaryKeyRelatedField(queryset=catalog_service.active_services_queryset())
    payment_status = serializers.SerializerMethodField()
    settlement_status = serializers.SerializerMethodField()
    rating = serializers.SerializerMethodField()
    def get_payment_status(self, b): return "DEMO_PAID" if hasattr(b, "payment") else "UNPAID"
    def get_settlement_status(self, b): return "DEMO_SETTLED" if hasattr(b, "settlement") else "PENDING"
    def get_rating(self, b): return b.review.rating if hasattr(b, "review") else None
    phone = serializers.RegexField(r"^[0-9]{10}$")
    class Meta:
        model = Booking
        fields = ["id", "service", "service_name", "price", "scheduled_date", "scheduled_time", "address", "phone", "status", "created_at", "specifications", "commission_percent", "commission_amount", "provider_amount", "payment_status", "settlement_status", "rating"]
        read_only_fields = ["id", "price", "status", "created_at", "specifications", "commission_percent", "commission_amount", "provider_amount"]
    def validate(self, attrs):
        try:
            booking_service.validate_booking(attrs)
        except WorkflowError as error:
            raise serializers.ValidationError(error.detail)
        return attrs
    def create(self, validated_data):
        return booking_service.create_booking(validated_data)
