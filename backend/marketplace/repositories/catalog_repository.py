from ..models import Category, Service


def categories_queryset():
    return Category.objects.all()


def list_categories():
    return Category.objects.order_by("id")


def active_services_queryset():
    return Service.objects.filter(active=True)


def list_active_services():
    return active_services_queryset().select_related("category").order_by("id")


def admin_services():
    return Service.objects.select_related("category").order_by("id")


def service_by_id(pk):
    return Service.objects.filter(pk=pk).first()


def create_service(validated_data):
    return Service.objects.create(**validated_data)


def update_service(instance, validated_data):
    for field, value in validated_data.items():
        setattr(instance, field, value)
    instance.save()
    return instance


def category_by_id(pk):
    return Category.objects.filter(pk=pk).first()


def create_category(validated_data):
    return Category.objects.create(**validated_data)


def update_category(instance, validated_data):
    for field, value in validated_data.items():
        setattr(instance, field, value)
    instance.save()
    return instance
