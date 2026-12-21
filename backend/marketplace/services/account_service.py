from django.contrib.auth import authenticate, get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.validators import validate_email

from ..repositories import account_repository


def register_customer(email, name, password):
    username = str(email or "").strip().lower()
    full_name = str(name or "").strip()
    try:
        validate_email(username)
        if not full_name or len(full_name) > 150 or len(username) > 150 or not isinstance(password, str):
            raise ValidationError("Provide a valid name, email and password.")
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
    if account_repository.username_exists(username, case_insensitive=True):
        raise ValidationError("Username already registered.")
    if get_user_model().objects.filter(email__iexact=normalized_email).exists():
        raise ValidationError("Email already registered.")

    user = get_user_model()(
        username=username,
        email=normalized_email,
        first_name=full_name,
        is_staff=True,
    )
    user.full_clean(exclude=["password"])
    validate_password(password, user)
    return account_repository.create_admin(username, full_name, normalized_email, password)


def _authenticate_identifier(request, identifier, password):
    if not isinstance(identifier, str) or not isinstance(password, str):
        return None
    identifier = identifier.strip()
    if not identifier or len(identifier) > 254:
        return None
    users = get_user_model().objects
    username = identifier
    if "@" in identifier and not users.filter(username=identifier).exists():
        matches = list(users.filter(email__iexact=identifier).values_list("username", flat=True)[:2])
        if len(matches) == 1:
            username = matches[0]
    return authenticate(request, username=username, password=password)


def authenticate_customer(request, identifier, password):
    user = _authenticate_identifier(request, identifier, password)
    if user is None or user.is_staff or account_repository.has_contractor_profile(user) or not account_repository.has_customer_profile(user):
        return None
    return user


def authenticate_admin(request, identifier, password):
    user = _authenticate_identifier(request, identifier, password)
    if not user or not user.is_active or not user.is_staff or not account_repository.has_admin_profile(user):
        return None
    return user


def authenticate_contractor(request, identifier, password):
    user = _authenticate_identifier(request, identifier, password)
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
