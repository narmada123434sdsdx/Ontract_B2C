"""Shared category selection and serialization for contractor profiles."""
from django.db.models import Q
from rest_framework import serializers

from ..models import Category


def profile_categories(profile):
    # A legacy contractor/application can have an empty M2M relation.
    return Category.objects.filter(
        Q(pk=profile.category_id) |
        Q(pk__in=profile.categories.values("pk"))
    ).order_by("pk")


def category_payload(profile):
    categories = list(profile_categories(profile))
    return {
        "category_id": profile.category_id,
        "category_ids": [c.pk for c in categories],
        "category_name": ", ".join(c.name for c in categories),
        "categories": [{"id": c.pk, "name": c.name} for c in categories],
    }


class CategorySelectionSerializer(serializers.Serializer):
    category_ids = serializers.PrimaryKeyRelatedField(
        queryset=Category.objects.all(), many=True, allow_empty=False,
    )

    def validate_category_ids(self, values):
        return list({c.pk: c for c in values}.values())
