from django.db import connection

from ..models import Category, Service


CATEGORY_FIELDS = (
    "name",
    "icon",
    "description",
    "image",
    "display_order",
    "active",
)

SERVICE_FIELDS = (
    "category_id",
    "name",
    "description",
    "price",
    "specifications",
    "commission_percent",
    "duration_minutes",
    "active",
    "image",
    "is_featured",
    "display_order",
)


def categories_queryset():
    """
    Retained for DRF relationship validation.
    """
    return Category.objects.filter(active=True)


def active_services_queryset():
    """
    Retained for booking serializer validation.
    """
    return Service.objects.filter(
        active=True,
        category__active=True,
    )


def list_categories():
    query = """
        SELECT *
        FROM marketplace_category
        WHERE active = TRUE
        ORDER BY display_order ASC, id ASC
    """

    return list(Category.objects.raw(query))


def list_admin_categories():
    query = """
        SELECT *
        FROM marketplace_category
        ORDER BY display_order ASC, id ASC
    """

    return list(Category.objects.raw(query))


def list_active_services():
    query = """
        SELECT s.*
        FROM marketplace_service s
        INNER JOIN marketplace_category c
            ON c.id = s.category_id
        WHERE s.active = TRUE
          AND c.active = TRUE
        ORDER BY s.display_order ASC, s.id ASC
    """

    return list(Service.objects.raw(query))


def admin_services():
    query = """
        SELECT *
        FROM marketplace_service
        ORDER BY display_order ASC, id ASC
    """

    return list(Service.objects.raw(query))


def list_featured_services():
    query = """
        SELECT s.*
        FROM marketplace_service s
        INNER JOIN marketplace_category c
            ON c.id = s.category_id
        WHERE s.active = TRUE
          AND s.is_featured = TRUE
          AND c.active = TRUE
        ORDER BY s.display_order ASC, s.id ASC
    """

    return list(Service.objects.raw(query))


def service_by_id(pk):
    query = """
        SELECT *
        FROM marketplace_service
        WHERE id = %s
    """

    return next(
        iter(Service.objects.raw(query, [pk])),
        None,
    )


def category_by_id(pk):
    query = """
        SELECT *
        FROM marketplace_category
        WHERE id = %s
    """

    return next(
        iter(Category.objects.raw(query, [pk])),
        None,
    )


def _normalize_data(validated_data):
    data = dict(validated_data)

    if "category" in data:
        category = data.pop("category")
        data["category_id"] = category.pk

    if "image" in data:
        image = data["image"]

        if image is None:
            data["image"] = ""
        elif isinstance(image, str):
            data["image"] = image
        else:
            raise ValueError(
                "Image must be stored before repository execution."
            )

    return data


def create_category(validated_data):
    data = {
        "icon": "",
        "description": "",
        "image": "",
        "display_order": 0,
        "active": True,
        **_normalize_data(validated_data),
    }

    query = """
        INSERT INTO marketplace_category (
            name,
            icon,
            description,
            image,
            display_order,
            active
        )
        VALUES (%s, %s, %s, %s, %s, %s)
        RETURNING id
    """

    with connection.cursor() as cursor:
        cursor.execute(
            query,
            [data[field] for field in CATEGORY_FIELDS],
        )

        category_id = cursor.fetchone()[0]

    return category_by_id(category_id)


def update_category(instance, validated_data):
    data = _normalize_data(validated_data)

    fields = [
        field
        for field in CATEGORY_FIELDS
        if field in data
    ]

    if not fields:
        return instance

    assignments = ", ".join(
        f"{field} = %s" for field in fields
    )

    query = f"""
        UPDATE marketplace_category
        SET {assignments}
        WHERE id = %s
    """

    params = [data[field] for field in fields]
    params.append(instance.pk)

    with connection.cursor() as cursor:
        cursor.execute(query, params)

    return category_by_id(instance.pk)


def create_service(validated_data):
    data = {
        "specifications": "",
        "commission_percent": 0,
        "duration_minutes": 60,
        "active": True,
        "image": "",
        "is_featured": False,
        "display_order": 0,
        **_normalize_data(validated_data),
    }

    query = """
        INSERT INTO marketplace_service (
            category_id,
            name,
            description,
            price,
            specifications,
            commission_percent,
            duration_minutes,
            active,
            image,
            is_featured,
            display_order
        )
        VALUES (
            %s, %s, %s, %s, %s, %s,
            %s, %s, %s, %s, %s
        )
        RETURNING id
    """

    with connection.cursor() as cursor:
        cursor.execute(
            query,
            [data[field] for field in SERVICE_FIELDS],
        )

        service_id = cursor.fetchone()[0]

    return service_by_id(service_id)


def update_service(instance, validated_data):
    data = _normalize_data(validated_data)

    fields = [
        field
        for field in SERVICE_FIELDS
        if field in data
    ]

    if not fields:
        return instance

    assignments = ", ".join(
        f"{field} = %s" for field in fields
    )

    query = f"""
        UPDATE marketplace_service
        SET {assignments}
        WHERE id = %s
    """

    params = [data[field] for field in fields]
    params.append(instance.pk)

    with connection.cursor() as cursor:
        cursor.execute(query, params)

    return service_by_id(instance.pk)