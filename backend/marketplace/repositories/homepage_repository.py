
import logging

from django.db import connection

from ..models import HomepageBanner


logger = logging.getLogger(__name__)


# =========================================================
# ALLOWED DATABASE FIELDS
# =========================================================

BANNER_FIELDS = (
    "title",
    "subtitle",
    "image",
    "image_alt",
    "placement",
    "category_id",
    "service_id",
    "button_text",
    "display_order",
    "is_active",
    "starts_at",
    "ends_at",
)


# =========================================================
# CUSTOMER HOMEPAGE BANNERS
# =========================================================

def list_active_banners():

    query = """
        SELECT b.*
        FROM marketplace_homepagebanner b

        LEFT JOIN marketplace_category c
            ON c.id = b.category_id

        LEFT JOIN marketplace_service s
            ON s.id = b.service_id

        LEFT JOIN marketplace_category sc
            ON sc.id = s.category_id

        WHERE b.is_active = TRUE

        AND b.image IS NOT NULL
        AND b.image <> ''

        AND (
            b.starts_at IS NULL
            OR b.starts_at <= CURRENT_TIMESTAMP
        )

        AND (
            b.ends_at IS NULL
            OR b.ends_at > CURRENT_TIMESTAMP
        )

        AND (
            b.category_id IS NULL
            OR c.active = TRUE
        )

        AND (
            b.service_id IS NULL
            OR (
                s.active = TRUE
                AND sc.active = TRUE
            )
        )

        ORDER BY
            b.display_order ASC,
            b.id ASC
    """

    return list(
        HomepageBanner.objects.raw(query)
    )


# =========================================================
# ADMIN HOMEPAGE BANNERS
# =========================================================

def list_admin_banners():

    query = """
        SELECT *
        FROM marketplace_homepagebanner
        ORDER BY
            placement ASC,
            display_order ASC,
            id ASC
    """

    return list(
        HomepageBanner.objects.raw(query)
    )


# =========================================================
# GET BANNER BY ID
# =========================================================

def get_banner_by_id(banner_id):

    query = """
        SELECT *
        FROM marketplace_homepagebanner
        WHERE id = %s
    """

    return next(
        iter(
            HomepageBanner.objects.raw(
                query,
                [banner_id],
            )
        ),
        None,
    )


# =========================================================
# LOCK BANNER FOR CONCURRENT UPDATES
# Must be called inside transaction.atomic()
# =========================================================

def lock_banner_by_id(banner_id):

    query = """
        SELECT *
        FROM marketplace_homepagebanner
        WHERE id = %s
        FOR UPDATE
    """

    return next(
        iter(
            HomepageBanner.objects.raw(
                query,
                [banner_id],
            )
        ),
        None,
    )


# =========================================================
# NORMALIZE VALIDATED DATA
# =========================================================

def _normalize_data(validated_data):

    data = dict(validated_data)

    for field in ("category", "service"):

        if field in data:

            related_object = data.pop(field)

            data[f"{field}_id"] = (
                related_object.pk
                if related_object is not None
                else None
            )

    if "image" in data:

        image = data["image"]

        if not isinstance(image, str):
            raise ValueError(
                "Banner image must be stored before "
                "repository execution."
            )

    return data


# =========================================================
# CREATE HOMEPAGE BANNER
# =========================================================

def create_banner(validated_data):

    data = {
        "subtitle": "",
        "image_alt": "",
        "placement": HomepageBanner.Placement.HERO,
        "category_id": None,
        "service_id": None,
        "button_text": "",
        "display_order": 0,
        "is_active": False,
        "starts_at": None,
        "ends_at": None,

        **_normalize_data(validated_data),
    }

    query = """
        INSERT INTO marketplace_homepagebanner (
            title,
            subtitle,
            image,
            image_alt,
            placement,
            category_id,
            service_id,
            button_text,
            display_order,
            is_active,
            starts_at,
            ends_at,
            created_at,
            updated_at
        )
        VALUES (
            %s, %s, %s, %s,
            %s, %s, %s, %s,
            %s, %s, %s, %s,
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP
        )
        RETURNING id
    """

    params = [
        data[field]
        for field in BANNER_FIELDS
    ]

    with connection.cursor() as cursor:

        cursor.execute(query, params)

        banner_id = cursor.fetchone()[0]

    logger.debug(
        "Homepage banner inserted: banner_id=%s",
        banner_id,
    )

    return get_banner_by_id(banner_id)


# =========================================================
# UPDATE HOMEPAGE BANNER
# =========================================================

def update_banner(banner_id, validated_data):

    data = _normalize_data(validated_data)

    fields = [
        field
        for field in BANNER_FIELDS
        if field in data
    ]

    if not fields:
        return get_banner_by_id(banner_id)

    assignments = ", ".join(
        f"{field} = %s"
        for field in fields
    )

    query = f"""
        UPDATE marketplace_homepagebanner

        SET
            {assignments},
            updated_at = CURRENT_TIMESTAMP

        WHERE id = %s

        RETURNING id
    """

    params = [
        data[field]
        for field in fields
    ]

    params.append(banner_id)

    with connection.cursor() as cursor:

        cursor.execute(query, params)

        result = cursor.fetchone()

    if result is None:
        return None

    logger.debug(
        "Homepage banner updated: banner_id=%s",
        banner_id,
    )

    return get_banner_by_id(banner_id)
