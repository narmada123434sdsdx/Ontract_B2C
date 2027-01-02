from django.urls import path
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..models import JWTSession, PortalNotification
from ..services import notification_service as service
from ..services import firebase_push_service as fcm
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


def _portal_fcm(request, role):
    session = request.auth
    if not isinstance(session, JWTSession) or session.user_id != request.user.pk:
        return Response({"detail": "Sign in again to manage push notifications."}, status=401)
    if request.method == "GET":
        return Response({
            "enabled": fcm.configured(),
            "project_id": fcm.project_id() if fcm.configured() else "",
            "registered": fcm.registration_active(session, role),
            "user_id": request.user.pk,
            "test_enabled": fcm.test_enabled(),
        }, headers={"Cache-Control": "no-store"})
    data = request.data
    if not isinstance(data, dict):
        return Response({"detail": "Invalid notification request."}, status=400)
    action = data.get("action")
    if action == "disable":
        fcm.disable_portal(session, role)
        return Response({"subscribed": False}, headers={"Cache-Control": "no-store"})
    if not fcm.configured():
        return Response({"detail": "Firebase push notifications are not configured."}, status=503)
    try:
        if action == "enable":
            fcm.register_portal(session, role, data.get("fid"))
            # Old VAPID bindings are no longer needed after successful registration.
            if role == "customer":
                service.disable_customer_push(session)
            return Response({"subscribed": True}, headers={"Cache-Control": "no-store"})
        if action == "test":
            if not fcm.test_enabled():
                return Response({"detail": "Test notifications are disabled."}, status=403)
            if not fcm.test_current_portal(session, role):
                return Response({"detail": "Firebase could not accept the test. Check backend configuration and logs."}, status=503)
            return Response({"sent": True, "detail": "Test sent to Firebase. Check this device."})
    except ValueError as error:
        return Response({"detail": str(error)}, status=400)
    return Response({"detail": "Choose enable, disable or test."}, status=400)


@api_view(["GET", "POST"])
@permission_classes([IsCustomer])
def customer_fcm(request):
    return _portal_fcm(request, "customer")


@api_view(["GET", "POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_fcm(request):
    return _portal_fcm(request, "admin")


@api_view(["GET", "POST"])
@permission_classes([IsContractor])
def contractor_fcm(request):
    return _portal_fcm(request, "contractor")


urlpatterns = [
    path("admin/notifications/", admin_notifications),
    path("admin/notifications/read/", admin_read),
    path("contractor/notifications/", contractor_notifications),
    path("contractor/notifications/read/", contractor_read),
    path("notifications/push/", customer_push),
    path("notifications/fcm/", customer_fcm),
    path("admin/notifications/fcm/", admin_fcm),
    path("contractor/notifications/fcm/", contractor_fcm),
]
