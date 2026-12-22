"""Get and update the signed-in customer's own profile.

Register at /api/profile/. Contact phone is descriptive only; it does
not change login credentials or claim phone verification.
"""
from django.contrib.auth import get_user_model
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from ..models import Customer
from .request_helpers import IsCustomer


TITLE_CHOICES = ("", "Mr.", "Ms.", "Mrs.", "Mx.", "Dr.")


class ProfileUpdateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150, trim_whitespace=True)
    title = serializers.ChoiceField(choices=TITLE_CHOICES, allow_blank=True)
    phone = serializers.RegexField(
        regex=r"^[6-9][0-9]{9}$",
        allow_blank=True,
        max_length=10,
        error_messages={"invalid": "Enter a valid 10-digit Indian mobile number."},
    )
    date_of_birth = serializers.DateField(allow_null=True)
    anniversary = serializers.DateField(allow_null=True)

    def validate(self, attrs):
        # Reject credential, account ID, and role changes, including extra keys.
        extra = set(self.initial_data) - set(self.fields)
        if extra:
            raise ValidationError("Only the editable profile fields may be changed.")
        today = timezone.localdate()
        for field in ("date_of_birth", "anniversary"):
            if attrs[field] and attrs[field] > today:
                raise ValidationError({field: "Date cannot be in the future."})
        if attrs["anniversary"] and attrs["date_of_birth"] and attrs["anniversary"] < attrs["date_of_birth"]:
            raise ValidationError({"anniversary": "Anniversary cannot be before the birth date."})
        return attrs


def _profile_data(user, customer):
    return {
        "id": user.pk,
        "username": user.username,
        "name": customer.full_name or user.first_name or user.username,
        "email": user.email or customer.email or "",
        "title": customer.title,
        "phone": customer.contact_phone,
        "date_of_birth": customer.date_of_birth.isoformat() if customer.date_of_birth else None,
        "anniversary": customer.anniversary.isoformat() if customer.anniversary else None,
    }


@api_view(["GET", "POST"])
@permission_classes([IsCustomer])
def customer_profile_details(request):
    if request.method == "GET":
        customer = get_object_or_404(Customer, user_id=request.user.pk)
        return Response({"user": _profile_data(request.user, customer)})

    serializer = ProfileUpdateSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data

    # The authenticated customer ID, never a client-supplied user ID.
    with transaction.atomic():
        user = get_object_or_404(get_user_model().objects.select_for_update(), pk=request.user.pk)
        customer = get_object_or_404(Customer.objects.select_for_update(), user_id=user.pk)
        # The existing user-profile sync signal uses first_name as display name.
        if user.first_name != data["name"]:
            user.first_name = data["name"]
            user.save(update_fields=["first_name"])
        customer.full_name = data["name"]
        customer.title = data["title"]
        customer.contact_phone = data["phone"]
        customer.date_of_birth = data["date_of_birth"]
        customer.anniversary = data["anniversary"]
        customer.save(update_fields=[
            "full_name", "title", "contact_phone", "date_of_birth", "anniversary"
        ])
        return Response({"user": _profile_data(user, customer)})
