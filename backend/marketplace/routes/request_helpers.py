import json

from django.http import Http404
from rest_framework.permissions import BasePermission, IsAdminUser
from rest_framework.response import Response

from ..jwt_sessions import cookie_name, request_portal, access_session, token_response
from ..services import account_service
from ..services.service_errors import RecordNotFound


def user_data(user):
    if not user.is_authenticated:
        return None
    return {"id": user.pk, "username": user.username, "name": user.first_name or user.username}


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
