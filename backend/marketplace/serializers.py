from rest_framework import serializers
from .models import Category, Service, Booking, calculate_commission
from django.utils import timezone
from datetime import datetime, time
class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ["id", "name", "icon"]
class ServiceSerializer(serializers.ModelSerializer):
    category = CategorySerializer(read_only=True)
    class Meta:
        model = Service
        fields = ["id", "category", "name", "description", "specifications", "price", "duration_minutes"]
class BookingSerializer(serializers.ModelSerializer):
    service_name = serializers.CharField(source="service.name", read_only=True)
    service = serializers.PrimaryKeyRelatedField(queryset=Service.objects.filter(active=True))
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
        moment = timezone.make_aware(datetime.combine(attrs["scheduled_date"], attrs["scheduled_time"]))
        if moment <= timezone.now():
            raise serializers.ValidationError("Choose a future date and time.")
        if attrs["scheduled_time"] not in [time(h) for h in range(9, 19)]:
            raise serializers.ValidationError("Choose an hourly slot from 9 AM to 6 PM.")
        if len(attrs["address"].strip()) < 10:
            raise serializers.ValidationError("Enter a complete service address.")
        return attrs
    def create(self, validated_data):
        service = validated_data["service"]
        commission = calculate_commission(service.price, service.commission_percent)
        return Booking.objects.create(price=service.price, specifications=service.specifications or service.description,
            commission_percent=service.commission_percent, commission_amount=commission,
            provider_amount=service.price-commission, **validated_data)
