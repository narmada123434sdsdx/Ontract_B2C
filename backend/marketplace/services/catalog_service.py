from .. import repositories


def categories_queryset():
    return repositories.categories_queryset()


def list_categories():
    return repositories.list_categories()


def active_services_queryset():
    return repositories.active_services_queryset()


def list_active_services():
    return repositories.list_active_services()


def list_admin_services():
    return repositories.admin_services()


def get_service(pk):
    return repositories.service_by_id(pk)


def create_service(validated_data):
    return repositories.create_service(validated_data)


def update_service(instance, validated_data):
    return repositories.update_service(instance, validated_data)


def get_category(pk):
    return repositories.category_by_id(pk)


def create_category(validated_data):
    return repositories.create_category(validated_data)


def update_category(instance, validated_data):
    return repositories.update_category(instance, validated_data)
