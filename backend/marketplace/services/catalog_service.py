
import logging

from django.core.files.storage import default_storage
from django.db import transaction

from ..repositories import catalog_repository
from .catalog_media_service import (
    IMAGE_CONFIG,
    process_catalog_image,
)


logger = logging.getLogger(__name__)


# =========================================================
# CATEGORY AND SERVICE QUERYSETS
# =========================================================

def categories_queryset():
    return catalog_repository.categories_queryset()


def active_services_queryset():
    return catalog_repository.active_services_queryset()


# =========================================================
# PUBLIC CATALOG OPERATIONS
# =========================================================

def list_categories():
    return catalog_repository.list_categories()


def list_active_services():
    return catalog_repository.list_active_services()


def list_featured_services():
    return catalog_repository.list_featured_services()


# =========================================================
# ADMIN CATALOG OPERATIONS
# =========================================================

def list_admin_categories():
    return catalog_repository.list_admin_categories()


def list_admin_services():
    return catalog_repository.admin_services()


def get_category(pk):
    return catalog_repository.category_by_id(pk)


def get_service(pk):
    return catalog_repository.service_by_id(pk)


# =========================================================
# CATALOG IMAGE STORAGE
# =========================================================

def _store_catalog_image(uploaded_file, image_type):

    processed_image = process_catalog_image(
        uploaded_file,
        image_type,
    )

    directory = IMAGE_CONFIG[image_type]["directory"]

    storage_path = (
        f"{directory}/{processed_image.name}"
    )

    try:
        saved_path = default_storage.save(
            storage_path,
            processed_image,
        )

        logger.info(
            "Catalog image stored: type=%s, path=%s",
            image_type,
            saved_path,
        )

        return saved_path

    finally:
        processed_image.close()


def _cleanup_failed_upload(image_path):

    if not image_path:
        return

    try:
        default_storage.delete(image_path)

        logger.info(
            "Failed catalog upload removed: path=%s",
            image_path,
        )

    except Exception:
        logger.exception(
            "Catalog image cleanup failed: path=%s",
            image_path,
        )


# =========================================================
# SHARED CATALOG WRITE OPERATION
# =========================================================

def _save_catalog_record(
    validated_data,
    image_type,
    repository_operation,
):

    data = dict(validated_data)

    new_image_path = None

    try:

        if "image" in data:

            uploaded_file = data.pop("image")

            if uploaded_file is None:
                data["image"] = ""

            else:
                new_image_path = _store_catalog_image(
                    uploaded_file,
                    image_type,
                )

                data["image"] = new_image_path

        with transaction.atomic():

            instance = repository_operation(data)

            if instance is None:
                raise RuntimeError(
                    "Catalog record could not be saved."
                )

        logger.info(
            "Catalog record saved: type=%s, id=%s",
            image_type,
            instance.pk,
        )

        return instance

    except Exception:

        _cleanup_failed_upload(new_image_path)

        logger.exception(
            "Catalog record save failed: type=%s",
            image_type,
        )

        raise


# =========================================================
# CATEGORY MANAGEMENT
# =========================================================

def create_category(validated_data):

    return _save_catalog_record(
        validated_data=validated_data,
        image_type="category",
        repository_operation=(
            catalog_repository.create_category
        ),
    )


def update_category(instance, validated_data):

    return _save_catalog_record(
        validated_data=validated_data,
        image_type="category",
        repository_operation=lambda data: (
            catalog_repository.update_category(
                instance,
                data,
            )
        ),
    )


# =========================================================
# SERVICE MANAGEMENT
# =========================================================

def create_service(validated_data):

    return _save_catalog_record(
        validated_data=validated_data,
        image_type="service",
        repository_operation=(
            catalog_repository.create_service
        ),
    )


def update_service(instance, validated_data):

    return _save_catalog_record(
        validated_data=validated_data,
        image_type="service",
        repository_operation=lambda data: (
            catalog_repository.update_service(
                instance,
                data,
            )
        ),
    )
