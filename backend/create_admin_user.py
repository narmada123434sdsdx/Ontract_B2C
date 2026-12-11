"""Run from the backend directory with `python create_admin_user.py`."""

import os
import sys
from getpass import getpass

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

import django

django.setup()

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import IntegrityError, transaction


def main():
    User = get_user_model()
    email = input("Admin email: ").strip().lower()
    username = input("Admin username: ").strip()
    full_name = input("Admin full name: ").strip()
    password = getpass("Admin password: ")
    confirmation = getpass("Confirm admin password: ")

    if not username or len(username) > 150:
        print("Enter a username of 1 to 150 characters.", file=sys.stderr)
        return 1
    if not full_name or len(full_name) > 150:
        print("Enter a name of 1 to 150 characters.", file=sys.stderr)
        return 1
    if len(email) > 254:
        print("Email must be 254 characters or fewer.", file=sys.stderr)
        return 1
    if password != confirmation:
        print("Passwords do not match.", file=sys.stderr)
        return 1

    try:
        validate_email(email)
    except ValidationError as error:
        print(" ".join(error.messages), file=sys.stderr)
        return 1

    if User.objects.filter(username__iexact=username).exists():
        print("That username already exists. No account was changed.", file=sys.stderr)
        return 1
    if User.objects.filter(email__iexact=email).exists():
        print("That email already exists. Sign in or reset that account's password.", file=sys.stderr)
        return 1

    user = User(
        username=username,
        email=email,
        first_name=full_name,
        is_staff=True,
        is_superuser=True,
    )
    try:
        validate_password(password, user)
    except ValidationError as error:
        print(" ".join(error.messages), file=sys.stderr)
        return 1

    user.set_password(password)
    try:
        with transaction.atomic():
            user.save()
    except IntegrityError:
        print("The username or email was created concurrently. No account was created.", file=sys.stderr)
        return 1

    print("Administrator account created. You can now sign in at /admin/login.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
