from django.contrib.auth import authenticate, get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.validators import validate_email

from ..models import AdminProfile, Contractor, Customer
from ..repositories import account_repository


def register_customer(email, name, password):
    username = str(email or "").strip().lower()
    full_name = str(name or "").strip()
    try:
        validate_email(username)
        if not full_name or len(full_name) > 150 or len(username) > 150 or not isinstance(password, str):
            raise ValidationError("Provide a valid name, email and password.")
        if account_repository.role_email_exists("customer", username):
            raise ValidationError("Email already registered for a customer account.")
        user = get_user_model()(username=username, email=username, first_name=full_name)
        validate_password(password, user)
    except ValidationError:
        raise
    return account_repository.create_customer(username, full_name, password)


def create_admin(username, name, email, password):
    if not all(isinstance(value, str) for value in (username, name, email, password)):
        raise ValidationError("Provide a username, name, email and password.")

    username, full_name, normalized_email = username.strip(), name.strip(), email.strip().lower()
    if (
        not username
        or len(username) > 150
        or not full_name
        or len(full_name) > 150
        or not normalized_email
        or len(normalized_email) > 254
    ):
        raise ValidationError("Provide a valid username, name and email.")

    validate_email(normalized_email)
    if account_repository.username_exists(
        username,
        case_insensitive=True,
        role="admin",
    ):
        raise ValidationError("Username already registered.")
    if account_repository.role_email_exists("admin", normalized_email):
        raise ValidationError("Email already registered for an administrator account.")

    user = get_user_model()(
        username=username,
        email=normalized_email,
        first_name=full_name,
        is_staff=True,
    )
    # Django's built-in User model declares username globally unique. The
    # database now enforces uniqueness by (username, role), so validate all
    # other User fields here and leave that one check to the role-aware index.
    user.full_clean(exclude=["password", "username"])
    validate_password(password, user)
    return account_repository.create_admin(username, full_name, normalized_email, password)


def _authenticate_identifier(request, identifier, password, role):
    if not isinstance(identifier, str) or not isinstance(password, str):
        return None
    identifier = identifier.strip()
    if not identifier or len(identifier) > 254:
        return None
    profile_model = {
        "customer": Customer,
        "contractor": Contractor,
        "admin": AdminProfile,
    }[role]

    matches = list(profile_model.objects.filter(
        user__email__iexact=identifier,
    ).values_list("user__username", flat=True)[:2])
    if not matches:
        matches = list(profile_model.objects.filter(
            user__username__iexact=identifier,
        ).values_list("user__username", flat=True)[:2])
    if len(matches) != 1:
        return None

    return authenticate(
        request,
        username=matches[0],
        password=password,
        role=role,
    )


def authenticate_customer(request, identifier, password):
    user = _authenticate_identifier(request, identifier, password, "customer")
    if user is None or user.is_staff or account_repository.has_contractor_profile(user) or not account_repository.has_customer_profile(user):
        return None
    return user


def authenticate_admin(request, identifier, password):
    user = _authenticate_identifier(request, identifier, password, "admin")
    if not user or not user.is_active or not user.is_staff or not account_repository.has_admin_profile(user):
        return None
    return user


def authenticate_contractor(request, identifier, password):
    user = _authenticate_identifier(request, identifier, password, "contractor")
    if user is None or user.is_staff or not account_repository.has_contractor_profile(user):
        return None
    return user


def has_admin_profile(user):
    return account_repository.has_admin_profile(user)


def has_customer_profile(user):
    return account_repository.has_customer_profile(user)


def has_contractor_profile(user):
    return account_repository.has_contractor_profile(user)


def customer_profile(user):
    return account_repository.customer_profile(user)


def contractor_profile(user):
    return account_repository.contractor_profile(user)
