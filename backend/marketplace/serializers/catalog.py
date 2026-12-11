from rest_framework import serializers

from ..models import Category, Service
from ..services import catalog_service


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
