
import logging

from django.core.files.storage import default_storage
from django.db import transaction
from rest_framework.exceptions import NotFound, ValidationError

from ..models import HomepageBanner
from ..repositories import homepage_repository

from .catalog_media_service import (
    IMAGE_CONFIG,
    process_catalog_image,
)


logger = logging.getLogger(__name__)


# =========================================================
# CUSTOMER HOMEPAGE BANNERS
# =========================================================

def list_active_banners():

    return homepage_repository.list_active_banners()


# =========================================================
# ADMIN HOMEPAGE BANNERS
# =========================================================

def list_admin_banners():

    return homepage_repository.list_admin_banners()


# =========================================================
# GET HOMEPAGE BANNER
# =========================================================

def get_banner(banner_id):

    banner = homepage_repository.get_banner_by_id(
        banner_id
    )

    if banner is None:

        raise NotFound(
            "Homepage banner not found."
        )

    return banner


# =========================================================
# VALIDATE BANNER BUSINESS RULES
# =========================================================

def validate_banner(data, instance=None):

    def current_value(field, default=None):

        if field in data:
            return data[field]

        if instance is not None:
            return getattr(instance, field, default)

        return default

    errors = {}

    title = current_value("title", "")

    subtitle = current_value("subtitle", "")

    placement = current_value(
        "placement",
        HomepageBanner.Placement.HERO,
    )

    category = current_value("category")

    service = current_value("service")

    starts_at = current_value("starts_at")

    ends_at = current_value("ends_at")

    image = current_value("image")

    display_order = current_value(
        "display_order",
        0,
    )

    is_active = current_value(
        "is_active",
        False,
    )

    button_text = current_value(
        "button_text",
        "",
    )

    # Validate title
    if not title or not title.strip():

        errors["title"] = (
            "Banner title is required."
        )

    elif len(title) > 150:

        errors["title"] = (
            "Title cannot exceed 150 characters."
        )

    # Validate subtitle
    if subtitle and len(subtitle) > 300:

        errors["subtitle"] = (
            "Subtitle cannot exceed 300 characters."
        )

    # Validate placement
    if placement not in HomepageBanner.Placement.values:

        errors["placement"] = (
            "Invalid banner placement."
        )

    # Only one navigation target is allowed
    if category is not None and service is not None:

        errors["category"] = (
            "Select either a category or a service, "
            "not both."
        )

    # Validate campaign scheduling
    if (
        starts_at is not None
        and ends_at is not None
        and ends_at <= starts_at
    ):

        errors["ends_at"] = (
            "End date must be after the start date."
        )

    # Validate display order
    if display_order < 0:

        errors["display_order"] = (
            "Display order cannot be negative."
        )

    # Every banner must have a photograph
    if not image:

        errors["image"] = (
            "A banner photograph is required."
        )

    # Validate published banner targets
    if is_active:

        if category is not None and not category.active:

            errors["category"] = (
                "Cannot publish a banner linked "
                "to an inactive category."
            )

        if service is not None:

            if not service.active:

                errors["service"] = (
                    "Cannot publish a banner linked "
                    "to an inactive service."
                )

            elif not service.category.active:

                errors["service"] = (
                    "The selected service belongs "
                    "to an inactive category."
                )

    # Validate button text
    if button_text and len(button_text) > 50:

        errors["button_text"] = (
            "Button text cannot exceed 50 characters."
        )

    if errors:

        raise ValidationError(errors)


# =========================================================
# NORMALIZE TEXT FIELDS
# =========================================================

def _normalize_text_fields(validated_data):

    data = dict(validated_data)

    text_fields = (
        "title",
        "subtitle",
        "image_alt",
        "button_text",
    )

    for field in text_fields:

        if field in data and isinstance(data[field], str):

            data[field] = data[field].strip()

    return data


# =========================================================
# PROCESS AND STORE BANNER IMAGE
# =========================================================

def _store_banner_image(uploaded_file):

    processed_image = process_catalog_image(
        uploaded_file,
        "banner",
    )

    directory = IMAGE_CONFIG["banner"]["directory"]

    storage_path = (
        f"{directory}/{processed_image.name}"
    )

    try:

        saved_path = default_storage.save(
            storage_path,
            processed_image,
        )

        logger.info(
            "Homepage banner image stored: path=%s",
            saved_path,
        )

        return saved_path

    finally:

        processed_image.close()


# =========================================================
# CLEANUP FAILED IMAGE UPLOAD
# =========================================================

def _cleanup_failed_upload(image_path):

    if not image_path:
        return

    try:

        default_storage.delete(image_path)

        logger.info(
            "Failed banner upload cleaned: path=%s",
            image_path,
        )

    except Exception:

        logger.exception(
            "Unable to clean failed banner upload: path=%s",
            image_path,
        )


# =========================================================
# CREATE HOMEPAGE BANNER
# =========================================================

def create_banner(validated_data):

    data = _normalize_text_fields(
        validated_data
    )

    new_image_path = None

    # Validate before writing the image
    validate_banner(data)

    try:

        uploaded_file = data.pop("image")

        new_image_path = _store_banner_image(
            uploaded_file
        )

        data["image"] = new_image_path

        with transaction.atomic():

            banner = homepage_repository.create_banner(
                data
            )

            if banner is None:

                raise RuntimeError(
                    "Homepage banner could not be created."
                )

    except Exception:

        _cleanup_failed_upload(new_image_path)

        logger.exception(
            "Homepage banner creation failed."
        )

        raise

    logger.info(
        "Homepage banner created: "
        "banner_id=%s, placement=%s, active=%s",
        banner.pk,
        banner.placement,
        banner.is_active,
    )

    return banner


# =========================================================
# UPDATE HOMEPAGE BANNER
# =========================================================

def update_banner(banner_id, validated_data):

    data = _normalize_text_fields(
        validated_data
    )

    new_image_path = None

    # Initial validation before image processing
    existing_banner = get_banner(banner_id)

    validate_banner(
        data,
        existing_banner,
    )

    try:

        # Only replace the image when a new file is supplied
        if "image" in data:

            uploaded_file = data.pop("image")

            new_image_path = _store_banner_image(
                uploaded_file
            )

            data["image"] = new_image_path

        with transaction.atomic():

            # Lock the latest database record
            banner = homepage_repository.lock_banner_by_id(
                banner_id
            )

            if banner is None:

                raise NotFound(
                    "Homepage banner not found."
                )

            # Revalidate against the locked record
            validate_banner(
                data,
                banner,
            )

            updated_banner = homepage_repository.update_banner(
                banner_id,
                data,
            )

            if updated_banner is None:

                raise NotFound(
                    "Homepage banner not found."
                )

    except Exception:

        _cleanup_failed_upload(new_image_path)

        logger.exception(
            "Homepage banner update failed: banner_id=%s",
            banner_id,
        )

        raise

    logger.info(
        "Homepage banner updated: "
        "banner_id=%s, placement=%s, active=%s",
        updated_banner.pk,
        updated_banner.placement,
        updated_banner.is_active,
    )

    return updated_banner
