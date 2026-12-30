from django.contrib.auth import get_user_model
from django.db import connection, transaction

from ..models import AdminProfile, Contractor, Customer


def create_customer(username, name, password):
    with transaction.atomic():
        user = get_user_model()(username=username, email=username, first_name=name)
        user.set_password(password)
        user.save()
        set_user_role(user.pk, "customer")
        Customer.objects.create(user=user, full_name=name, email=username)
    return user


def create_admin(username, name, email, password):
    with transaction.atomic():
        user = get_user_model()(username=username, email=email, first_name=name, is_staff=True)
        user.set_password(password)
        user.save()
        set_user_role(user.pk, "admin")
    return user


def set_user_role(user_id, role):
    with connection.cursor() as cursor:
        cursor.execute(
            "UPDATE auth_user SET role = %s WHERE id = %s",
            [role, user_id],
        )


def username_exists(username, case_insensitive=False, role=None):
    if role is None:
        users = get_user_model().objects
        if case_insensitive:
            return users.filter(username__iexact=username).exists()
        return users.filter(username=username).exists()

    predicate = "LOWER(username) = LOWER(%s)" if case_insensitive else "username = %s"
    with connection.cursor() as cursor:
        cursor.execute(
            f"SELECT EXISTS(SELECT 1 FROM auth_user WHERE {predicate} AND role = %s)",
            [username, role],
        )
        return cursor.fetchone()[0]


def role_email_exists(role, email):
    profile_model = {
        "admin": AdminProfile,
        "customer": Customer,
        "contractor": Contractor,
    }[role]
    return profile_model.objects.filter(user__email__iexact=email).exists()


def contractor_email_exists(email):
    from ..models import ContractorApplication

    return (
        ContractorApplication.objects.filter(user__email__iexact=email).exists()
        or Contractor.objects.filter(user__email__iexact=email).exists()
    )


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
