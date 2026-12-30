import logging
from types import SimpleNamespace

from channels.db import database_sync_to_async
from django.http.cookie import parse_cookie

from .jwt_sessions import access_session, find_session, is_active, read_claims
from .models import AdminProfile, Contractor, Customer

logger = logging.getLogger(__name__)
PORTALS = ("admin", "customer", "contractor")
PUBLIC_CATALOG_MODELS = {
    "marketplace.category",
    "marketplace.service",
    "marketplace.homepagebanner",
    "marketplace.contractor",
}


def _portal_user_id(headers, portal):
    cookie_header = next(
        (value.decode("latin1") for name, value in headers if name == b"cookie"),
        "",
    )
    api_path = {
        "admin": "/api/admin/events/",
        "customer": "/api/bookings/",
        "contractor": "/api/contractor/events/",
    }[portal]
    request = SimpleNamespace(COOKIES=parse_cookie(cookie_header), path_info=api_path)
    session = access_session(request)
    if session is None:
        claims = read_claims(request, "refresh", portal=portal)
        session = find_session(claims)
        if (
            session is None
            or session.refresh_id != claims["jti"]
            or not is_active(session)
        ):
            return None

    user = session.user
    if portal == "admin":
        has_portal_profile = user.is_staff and AdminProfile.objects.filter(
            user_id=user.pk,
        ).exists()
    elif portal == "customer":
        has_portal_profile = Customer.objects.filter(user_id=user.pk).exists()
    else:
        has_portal_profile = Contractor.objects.filter(user_id=user.pk).exists()
    return user.pk if user.is_active and has_portal_profile else None


class PortalJWTAuthMiddleware:
    """Authenticate portal sockets using each portal's HttpOnly JWT cookies."""

    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        portal = {
            "/ws/admin/": "admin",
            "/ws/customer/": "customer",
            "/ws/contractor/": "contractor",
        }.get(scope.get("path"))
        user_id = None
        if portal:
            user_id = await database_sync_to_async(_portal_user_id)(
                scope.get("headers", []), portal,
            )
        scope["portal"] = portal
        scope["portal_user_id"] = user_id
        return await self.inner(scope, receive, send)


def _publish_portal_change(resource):
    from asgiref.sync import async_to_sync
    from channels.layers import get_channel_layer

    layer = get_channel_layer()
    if layer is None:
        return
    public_resource = "catalog" if resource in PUBLIC_CATALOG_MODELS else "data"
    event = {"type": "portal.changed", "resource": public_resource}
    for portal in PORTALS:
        try:
            async_to_sync(layer.group_send)(f"portal.{portal}", event)
        except Exception:
            # A Redis outage must not turn a committed write into a 500.
            logger.exception("Could not publish portal update (resource=%s)", public_resource)


def publish_portal_data_change(resource="api.write"):
    from django.db import transaction

    transaction.on_commit(lambda: _publish_portal_change(resource))


class RealtimeWriteMiddleware:
    """Cover successful API writes, including bulk updates without model signals."""

    WRITE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if (
            request.path.startswith("/api/")
            and request.method in self.WRITE_METHODS
            and response.status_code < 400
        ):
            publish_portal_data_change("api.write")
        return response
