
import logging
import warnings

from io import BytesIO
from uuid import uuid4

from django.core.files.base import ContentFile
from PIL import Image, ImageOps, UnidentifiedImageError
from rest_framework.exceptions import ValidationError


logger = logging.getLogger(__name__)


# =========================================================
# IMAGE UPLOAD CONFIGURATION
# =========================================================

MAX_UPLOAD_BYTES = 5 * 1024 * 1024
MAX_IMAGE_PIXELS = 20_000_000
MAX_IMAGE_DIMENSION = 8192

ALLOWED_IMAGE_FORMATS = {
    "JPEG",
    "PNG",
    "WEBP",
}

IMAGE_CONFIG = {
    "category": {
        "directory": "catalog/categories",
        "size": (640, 640),
        "quality": 85,
    },
    "service": {
        "directory": "catalog/services",
        "size": (1200, 900),
        "quality": 85,
    },
    "banner": {
        "directory": "catalog/banners",
        "size": (1920, 1080),
        "quality": 88,
    },
}


# =========================================================
# VALIDATE UPLOADED FILE
# =========================================================

def validate_uploaded_image(uploaded_file):

    if uploaded_file is None:
        raise ValidationError({
            "image": "An image file is required."
        })

    if uploaded_file.size <= 0:
        raise ValidationError({
            "image": "The uploaded image is empty."
        })

    if uploaded_file.size > MAX_UPLOAD_BYTES:
        raise ValidationError({
            "image": "Image size must not exceed 5 MB."
        })


# =========================================================
# VALIDATE ACTUAL IMAGE CONTENT
# =========================================================

def validate_image_content(image):

    if image.format not in ALLOWED_IMAGE_FORMATS:
        raise ValidationError({
            "image": (
                "Only JPEG, PNG and WebP images "
                "are supported."
            )
        })

    width, height = image.size

    if (
        width <= 0
        or height <= 0
        or width > MAX_IMAGE_DIMENSION
        or height > MAX_IMAGE_DIMENSION
        or width * height > MAX_IMAGE_PIXELS
    ):
        raise ValidationError({
            "image": "Image dimensions are too large or invalid."
        })

    if getattr(image, "is_animated", False):
        raise ValidationError({
            "image": "Animated images are not supported."
        })


# =========================================================
# PROCESS AND OPTIMIZE CATALOG IMAGE
# =========================================================

def process_catalog_image(uploaded_file, image_type):

    config = IMAGE_CONFIG.get(image_type)

    if config is None:
        raise ValidationError({
            "image": "Unsupported image type."
        })

    validate_uploaded_image(uploaded_file)

    logger.info(
        "Catalog image processing started: type=%s, bytes=%s",
        image_type,
        uploaded_file.size,
    )

    try:
        uploaded_file.seek(0)

        image_bytes = uploaded_file.read(
            MAX_UPLOAD_BYTES + 1
        )

        if len(image_bytes) > MAX_UPLOAD_BYTES:
            raise ValidationError({
                "image": "Image size must not exceed 5 MB."
            })

        with warnings.catch_warnings():

            warnings.simplefilter(
                "error",
                Image.DecompressionBombWarning,
            )

            # Verify actual image content.
            with Image.open(BytesIO(image_bytes)) as source:

                validate_image_content(source)

                source.verify()

            # Reopen the image after verification.
            with Image.open(BytesIO(image_bytes)) as source:

                validate_image_content(source)

                image = ImageOps.exif_transpose(source)

                has_transparency = (
                    image.mode in ("RGBA", "LA")
                    or "transparency" in image.info
                )

                image = image.convert(
                    "RGBA" if has_transparency else "RGB"
                )

                # Resize while preserving aspect ratio.
                image.thumbnail(
                    config["size"],
                    Image.Resampling.LANCZOS,
                )

                # Remove original image metadata.
                clean_image = Image.new(
                    image.mode,
                    image.size,
                )

                clean_image.paste(image)

                output = BytesIO()

                clean_image.save(
                    output,
                    format="WEBP",
                    quality=config["quality"],
                    method=4,
                )

                image_content = output.getvalue()

                filename = f"{uuid4().hex}.webp"

                logger.info(
                    "Catalog image processed: "
                    "type=%s, width=%s, height=%s, "
                    "original_bytes=%s, optimized_bytes=%s",
                    image_type,
                    clean_image.width,
                    clean_image.height,
                    uploaded_file.size,
                    len(image_content),
                )

                return ContentFile(
                    image_content,
                    name=filename,
                )

    except ValidationError:

        logger.warning(
            "Catalog image validation failed: type=%s",
            image_type,
        )

        raise

    except (
        UnidentifiedImageError,
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
        OSError,
        ValueError,
        SyntaxError,
    ) as error:

        logger.warning(
            "Catalog image processing failed: "
            "type=%s, error_type=%s",
            image_type,
            type(error).__name__,
        )

        raise ValidationError({
            "image": (
                "Invalid, corrupted or unsupported image."
            )
        }) from error

    finally:

        uploaded_file.seek(0)
