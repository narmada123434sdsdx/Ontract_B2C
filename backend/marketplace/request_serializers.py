"""Input validation shared by marketplace HTTP endpoints."""

from django.core.exceptions import ValidationError
from rest_framework import serializers

from .models import Category
from .services import (
    admin_service,
    catalog_service,
    contractor_service,
)


class CategorySelectionSerializer(serializers.Serializer):
    category_ids = serializers.PrimaryKeyRelatedField(
        queryset=Category.objects.all(),
        many=True,
        allow_empty=False,
    )

    def validate_category_ids(self, values):
        return list({c.pk: c for c in values}.values())


class ContractorProfileUpdateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150, trim_whitespace=True)
    phone = serializers.RegexField(r"^[0-9+() -]{7,15}$")


class ContractorBankDetailsSerializer(serializers.Serializer):
    beneficiary_name = serializers.CharField(max_length=150, trim_whitespace=True)
    account_number = serializers.RegexField(r"^[0-9]{9,18}$", trim_whitespace=True, write_only=True)
    ifsc = serializers.RegexField(r"^[A-Za-z]{4}0[A-Za-z0-9]{6}$", trim_whitespace=True)
    terms_accepted = serializers.BooleanField()

    def validate_ifsc(self, value):
        return value.upper()

    def validate_terms_accepted(self, value):
        if not value:
            raise serializers.ValidationError("Accept Razorpay's linked account terms to continue.")
        return value


class AssignmentSerializer(serializers.Serializer):
    contractor_id = serializers.IntegerField(
        min_value=1,
        required=False,
    )


class ContractorApplicationReviewSerializer(
    serializers.Serializer
):
    action = serializers.ChoiceField(
        choices=["approve", "deny"],
    )


class AdminCreateSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150)
    name = serializers.CharField(max_length=150)
    email = serializers.EmailField(max_length=254)

    password = serializers.CharField(
        write_only=True,
        trim_whitespace=False,
    )

    def create(self, validated_data):
        try:
            return admin_service.create_admin(
                **validated_data
            )
        except ValidationError as error:
            raise serializers.ValidationError(
                error.messages
            )


class SlotQuery(serializers.Serializer):
    date = serializers.DateField()


class CartItemSerializer(serializers.Serializer):
    service = serializers.IntegerField(min_value=1)
    scheduled_date = serializers.DateField()
    scheduled_time = serializers.TimeField()

    expected_price = serializers.DecimalField(
        max_digits=10,
        decimal_places=2,
        min_value=0,
    )


class CartCheckoutSerializer(serializers.Serializer):
    request_id = serializers.UUIDField()

    address = serializers.CharField(
        min_length=10,
        max_length=300,
    )

    phone = serializers.RegexField(r"^[0-9]{10}$")

    items = CartItemSerializer(
        many=True,
        allow_empty=False,
        max_length=10,
    )

    def validate_items(self, items):
        if len({
            item["service"] for item in items
        }) != len(items):
            raise serializers.ValidationError(
                "Select each service only once."
            )

        return items


class ContractorStatusSerializer(serializers.Serializer):
    active = serializers.BooleanField()


class ContractorEditSerializer(CategorySelectionSerializer):
    name = serializers.CharField(max_length=150)
    phone = serializers.RegexField(r"^[0-9]{10}$")


class ContractorSignupSerializer(serializers.Serializer):

    name = serializers.CharField(max_length=150)
    email = serializers.EmailField(max_length=150)

    password = serializers.CharField(
        write_only=True,
        trim_whitespace=False,
    )

    phone = serializers.RegexField(r"^[0-9]{10}$")

    category = serializers.PrimaryKeyRelatedField(
        queryset=catalog_service.categories_queryset(),
        required=False,
    )

    category_ids = serializers.PrimaryKeyRelatedField(
        queryset=catalog_service.categories_queryset(),
        many=True,
        required=False,
        allow_empty=False,
    )

    def validate(self, attrs):
        primary = attrs.get("category")
        categories = attrs.get("category_ids")

        if categories is None:
            categories = [primary] if primary else []

        categories = list({
            c.pk: c for c in categories
        }.values())

        if not categories:
            raise serializers.ValidationError({
                "category_ids":
                    "Select at least one category."
            })

        if primary and primary.pk not in {
            c.pk for c in categories
        }:
            raise serializers.ValidationError({
                "category": "Invalid primary category."
            })

        attrs["category"] = primary or categories[0]
        attrs["category_ids"] = categories

        return attrs

    def create(self, attrs):
        return (
            contractor_service
            .submit_contractor_application(attrs)
        )


class ReviewInput(serializers.Serializer):
    rating = serializers.IntegerField(
        min_value=1,
        max_value=5,
    )

    comment = serializers.CharField(
        max_length=500,
        required=False,
        allow_blank=True,
    )


class ContractorCreateSerializer(
    ContractorEditSerializer
):
    email = serializers.EmailField(max_length=150)

    password = serializers.CharField(
        write_only=True,
        trim_whitespace=False,
    )

    def validate_email(self, value):
        return value.strip().lower()


# =========================================================
# PAYMENT ORDER REQUEST
# =========================================================

class PaymentOrderInput(serializers.Serializer):

    idempotency_key = serializers.UUIDField()


# =========================================================
# PAYMENT VERIFICATION REQUEST
# =========================================================

class PaymentVerificationInput(serializers.Serializer):

    gateway_order_id = serializers.RegexField(
        regex=r"\Aorder_[A-Za-z0-9]+\Z",
        max_length=100,
        trim_whitespace=False,
    )

    gateway_payment_id = serializers.RegexField(
        regex=r"\Apay_[A-Za-z0-9]+\Z",
        max_length=100,
        trim_whitespace=False,
    )

    signature = serializers.RegexField(
        regex=r"\A[0-9a-fA-F]{64}\Z",
        min_length=64,
        max_length=64,
        trim_whitespace=False,
        write_only=True,
    )
