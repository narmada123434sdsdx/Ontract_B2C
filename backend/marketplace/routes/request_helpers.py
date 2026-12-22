import json

from django.conf import settings
from django.http import Http404, JsonResponse
from rest_framework.permissions import BasePermission, IsAdminUser
from rest_framework.response import Response

from ..services.email_service import notify_successful_login
from ..services.otp_service import challenge_data, create_challenge
from ..jwt_sessions import start_session, cookie_name, request_portal, access_session, token_response
from ..services import account_service
from ..exceptions import RecordNotFound


def user_data(user):
    if not user.is_authenticated:
        return None
    data = {"id": user.pk, "username": user.username, "name": user.first_name or user.username}
    if account_service.has_customer_profile(user):
        data["saved_address"] = user.customer_profile.saved_address
    return data


def body(request):
    try:
        data = json.loads(request.body)
        return data if isinstance(data, dict) else {}
    except (ValueError, UnicodeDecodeError):
        return {}


def service_error_response(error):
    if isinstance(error, RecordNotFound):
        raise Http404
    return Response({"detail": error.detail}, status=error.status_code)


class IsCustomer(BasePermission):
    def has_permission(self, request, view):
        user = request.user
        return (
            user.is_authenticated
            and user.is_active
            and not user.is_staff
            and not account_service.has_contractor_profile(user)
            and account_service.has_customer_profile(user)
        )


class IsMarketplaceAdmin(IsAdminUser):
    def has_permission(self, request, view):
        return (
            super().has_permission(request, view)
            and request.user.is_active
            and account_service.has_admin_profile(request.user)
        )


class IsContractor(BasePermission):
    def has_permission(self, request, view):
        user = request.user
        return (
            user.is_authenticated
            and user.is_active
            and not user.is_staff
            and account_service.has_contractor_profile(user)
        )


def portal_session(request, permission):
    session = access_session(request)
    data = {"user": None, "canRefresh": session is None and cookie_name(request_portal(request), "refresh") in request.COOKIES}
    if session:
        request.user = session.user
        if permission.has_permission(request, None):
            data.update(user=user_data(session.user), sessionId=str(session.pk))
    return token_response(data)


def complete_login(request, user, portal):
    response = start_session(request, user, {"user": user_data(user)}, portal=portal)
    notify_successful_login(user, portal)
    return response


def login_response(request, user, portal):
    if not settings.LOGIN_OTP_ENABLED:
        return complete_login(request, user, portal)
    try:
        challenge = create_challenge(user, portal)
    except ValueError as error:
        return JsonResponse({"detail": str(error)}, status=400)
    return JsonResponse(challenge_data(challenge), status=202)
