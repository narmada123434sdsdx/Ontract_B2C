import uuid
from datetime import timedelta

import jwt
from django.conf import settings
from django.db import transaction
from django.http import JsonResponse
from django.middleware.csrf import rotate_token
from django.utils import timezone
from django.utils.cache import add_never_cache_headers
from django.utils.crypto import constant_time_compare

from .models import JWTSession

ACCESS_COOKIE = "__Host-ontract-access" if settings.SESSION_COOKIE_SECURE else "ontract-access"
REFRESH_COOKIE = "__Host-ontract-refresh" if settings.SESSION_COOKIE_SECURE else "ontract-refresh"


def token_response(data, status=200):
    response = JsonResponse(data, status=status)
    add_never_cache_headers(response)
    return response


def read_claims(request, kind):
    cookie = ACCESS_COOKIE if kind == "access" else REFRESH_COOKIE
    value = request.COOKIES.get(cookie)
    if not value:
        return None
    try:
        claims = jwt.decode(
            value, settings.JWT_SIGNING_KEY, algorithms=["HS256"],
            issuer=settings.JWT_ISSUER, audience=settings.JWT_AUDIENCE,
            options={"require": ["exp", "iat", "iss", "aud", "sub", "sid", "jti", "kind"]},
        )
        if claims["kind"] != kind:
            return None
        claims["sid"] = uuid.UUID(claims["sid"])
        claims["jti"] = uuid.UUID(claims["jti"])
        return claims
    except (jwt.InvalidTokenError, ValueError, TypeError, AttributeError):
        return None


def find_session(claims, *, lock=False):
    if claims is None:
        return None
    sessions = JWTSession.objects.select_related("user")
    if lock:
        sessions = sessions.select_for_update(of=("self",))
    session = sessions.filter(id=claims["sid"], expires_at__gt=timezone.now()).first()
    if session and str(session.user_id) == claims["sub"]:
        return session
    return None


def is_active(session):
    return session and session.user.is_active and constant_time_compare(
        session.password_hash, session.user.get_session_auth_hash()
    )


def access_session(request):
    session = find_session(read_claims(request, "access"))
    return session if is_active(session) else None


def set_tokens(response, session):
    now = timezone.now()
    for kind, cookie, expiry, token_id in (
        ("access", ACCESS_COOKIE, min(session.expires_at, now + timedelta(seconds=settings.JWT_ACCESS_SECONDS)), uuid.uuid4()),
        ("refresh", REFRESH_COOKIE, session.expires_at, session.refresh_id),
    ):
        token = jwt.encode({
            "iss": settings.JWT_ISSUER, "aud": settings.JWT_AUDIENCE,
            "sub": str(session.user_id), "sid": str(session.pk), "jti": str(token_id),
            "kind": kind, "iat": now, "exp": expiry,
        }, settings.JWT_SIGNING_KEY, algorithm="HS256")
        response.set_cookie(
            cookie, token, max_age=max(0, int((expiry - now).total_seconds())),
            httponly=True, secure=settings.SESSION_COOKIE_SECURE, samesite="Lax", path="/",
        )
    return response


def revoke(request):
    claims = read_claims(request, "refresh") or read_claims(request, "access")
    if claims:
        JWTSession.objects.filter(id=claims["sid"]).delete()


@transaction.atomic
def start_session(request, user, data, status=200):
    revoke(request)
    session = JWTSession.objects.create(
        user=user, password_hash=user.get_session_auth_hash(),
        expires_at=timezone.now() + timedelta(seconds=settings.JWT_SESSION_SECONDS),
    )
    rotate_token(request)
    return set_tokens(token_response({**data, "sessionId": str(session.pk)}, status), session)


@transaction.atomic
def refresh_session(request):
    claims = read_claims(request, "refresh")
    session = find_session(claims, lock=True)
    if not is_active(session):
        return token_response({"detail": "Session expired. Please sign in again."}, 401)
    expected = request.headers.get("X-Ontract-Session")
    if expected and expected != str(session.pk):
        return token_response({"code": "session_changed", "detail": "Your session changed."}, 409)
    if session.refresh_id != claims["jti"]:
        return token_response({"detail": "This refresh token has already been used."}, 409)
    access = read_claims(request, "access")
    if access and access["sid"] == session.pk:
        return token_response({"sessionId": str(session.pk)})
    session.refresh_id = uuid.uuid4()
    session.save(update_fields=["refresh_id"])
    return set_tokens(token_response({"sessionId": str(session.pk)}), session)


def end_session(request):
    claims = read_claims(request, "refresh") or read_claims(request, "access")
    expected = request.headers.get("X-Ontract-Session")
    if claims and expected and expected != str(claims["sid"]):
        return token_response({"code": "session_changed", "detail": "Your session changed."}, 409)
    revoke(request)
    rotate_token(request)
    response = token_response({"user": None})
    for cookie in (ACCESS_COOKIE, REFRESH_COOKIE):
        response.delete_cookie(cookie, path="/", samesite="Lax")
    return response
