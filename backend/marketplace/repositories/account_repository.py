from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.db import transaction

from ..models import Customer


def create_customer(username, name, password):
    with transaction.atomic():
        user = get_user_model()(username=username, email=username, first_name=name)
        user.set_password(password)
        user.save()
        Customer.objects.create(user=user, full_name=name, email=username)
    return user


def create_first_admin(username, name, email, password):
    with transaction.atomic():
        Permission.objects.select_for_update().order_by("pk").first()
        if get_user_model().objects.filter(is_staff=True).exists():
            return None
        user = get_user_model()(username=username, email=email, first_name=name, is_staff=True)
        user.set_password(password)
        user.save()
    return user


def username_exists(username, case_insensitive=False):
    users = get_user_model().objects
    if case_insensitive:
        return users.filter(username__iexact=username).exists()
    return users.filter(username=username).exists()


def has_admin_profile(user):
    return hasattr(user, "admin_profile")


def has_customer_profile(user):
    return hasattr(user, "customer_profile")


def has_contractor_profile(user):
    return hasattr(user, "contractor_profile")


def customer_profile(user):
    return user.customer_profile


def contractor_profile(user):
    return user.contractor_profile
