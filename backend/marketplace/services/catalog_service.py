from ..repositories import catalog_repository


def categories_queryset():
    return catalog_repository.categories_queryset()


def list_categories():
    return catalog_repository.list_categories()


def active_services_queryset():
    return catalog_repository.active_services_queryset()


def list_active_services():
    return catalog_repository.list_active_services()


def list_admin_services():
    return catalog_repository.admin_services()


def get_service(pk):
    return catalog_repository.service_by_id(pk)


def create_service(validated_data):
    return catalog_repository.create_service(validated_data)


def update_service(instance, validated_data):
    return catalog_repository.update_service(instance, validated_data)


def get_category(pk):
    return catalog_repository.category_by_id(pk)


def create_category(validated_data):
    return catalog_repository.create_category(validated_data)


def update_category(instance, validated_data):
    return catalog_repository.update_category(instance, validated_data)
