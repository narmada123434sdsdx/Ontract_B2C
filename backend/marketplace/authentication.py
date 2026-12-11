from rest_framework.authentication import SessionAuthentication
from rest_framework.exceptions import APIException

from .jwt_sessions import access_session


class SessionChanged(APIException):
    status_code = 409
    default_detail = {"code": "session_changed", "detail": "Your session changed. Please sign in again."}


class CookieJWTAuthentication(SessionAuthentication):
    def authenticate(self, request):
        session = access_session(request)
        expected = request.headers.get("X-Ontract-Session")
        if session is None:
            return None
        if expected and expected != str(session.pk):
            raise SessionChanged()
        self.enforce_csrf(request)
        return session.user, session

    def authenticate_header(self, request):
        return 'Cookie realm="ontract"'
