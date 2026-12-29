from django.urls import path
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..models import JWTSession, PortalNotification
from ..services import notification_service as service
from .request_helpers import IsCustomer, IsContractor, IsMarketplaceAdmin


def _notices(request, role):
    return PortalNotification.objects.filter(recipient_id=request.user.pk, role=role)


def _list(request, role):
    qs = _notices(request, role)
    rows = list(qs.values("id", "title", "message", "section", "booking_id", "read_at", "created_at")[:50])
    return Response({"items": rows, "unread_count": qs.filter(read_at__isnull=True).count()},
                    headers={"Cache-Control": "no-store"})


def _read(request, role):
    data = request.data
    if not isinstance(data, dict):
        return Response({"detail": "Invalid notification request."}, status=400)
    qs = _notices(request, role).filter(read_at__isnull=True)
    if data.get("all") is True:
        qs.update(read_at=timezone.now())
    else:
        pk = data.get("id")
        if type(pk) is not int or pk <= 0 or pk > 9223372036854775807:
            return Response({"detail": "Invalid notification ID."}, status=400)
        qs.filter(pk=pk).update(read_at=timezone.now())
    return _list(request, role)


@api_view(["GET"])
@permission_classes([IsMarketplaceAdmin])
def admin_notifications(request):
    return _list(request, "admin")


@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_read(request):
    return _read(request, "admin")


@api_view(["GET"])
@permission_classes([IsContractor])
def contractor_notifications(request):
    return _list(request, "contractor")


@api_view(["POST"])
@permission_classes([IsContractor])
def contractor_read(request):
    return _read(request, "contractor")


@api_view(["GET", "POST"])
@permission_classes([IsCustomer])
def customer_push(request):
    # CookieJWTAuthentication provides the authenticated JWTSession as auth.
    # The identity/session must never come from the browser POST body.
    session = request.auth
    if not isinstance(session, JWTSession) or session.user_id != request.user.pk:
        return Response({"detail": "Sign in again to manage push notifications."}, status=401)
    if request.method == "GET":
        key = service.public_push_key()
        return Response({"enabled": bool(key), "public_key": key},
                        headers={"Cache-Control": "no-store"})
    data = request.data
    if not isinstance(data, dict):
        return Response({"detail": "Invalid push request."}, status=400)
    if data.get("action") == "disable":
        service.disable_customer_push(session)
        return Response({"subscribed": False})
    if data.get("action") != "enable":
        return Response({"detail": "Choose enable or disable."}, status=400)
    if not service.public_push_key():
        return Response({"detail": "Push notifications have not been configured."}, status=503)
    try:
        service.register_customer_push(session, data.get("subscription"))
    except ValueError as error:
        return Response({"detail": str(error)}, status=400)
    return Response({"subscribed": True}, status=200)


urlpatterns = [
    path("admin/notifications/", admin_notifications),
    path("admin/notifications/read/", admin_read),
    path("contractor/notifications/", contractor_notifications),
    path("contractor/notifications/read/", contractor_read),
    path("notifications/push/", customer_push),
]
