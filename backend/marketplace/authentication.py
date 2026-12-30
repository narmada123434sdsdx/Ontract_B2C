from django.contrib.auth import get_user_model
from django.contrib.auth.backends import ModelBackend
from django.db import connection
from rest_framework.authentication import SessionAuthentication
from rest_framework.exceptions import APIException

from .jwt_sessions import access_session


class SessionChanged(APIException):
    status_code = 409
    default_detail = {"code": "session_changed", "detail": "Your session changed. Please sign in again."}


class RoleModelBackend(ModelBackend):
    """Authenticate duplicate usernames by the portal role stored in auth_user."""

    roles = {"admin", "customer", "contractor"}

    def authenticate(self, request, username=None, password=None, role=None, **kwargs):
        UserModel = get_user_model()
        if username is None:
            username = kwargs.get(UserModel.USERNAME_FIELD)
        if not username or password is None:
            return None

        user_id = None
        with connection.cursor() as cursor:
            if role in self.roles:
                cursor.execute(
                    "SELECT id FROM auth_user WHERE username = %s AND role = %s",
                    [username, role],
                )
                row = cursor.fetchone()
                user_id = row[0] if row else None
            elif role is None:
                # Django's built-in admin login does not pass a portal role.
                # Prefer its single staff identity if usernames overlap roles.
                cursor.execute(
                    "SELECT id, is_staff FROM auth_user WHERE username = %s",
                    [username],
                )
                rows = cursor.fetchall()
                if len(rows) == 1:
                    user_id = rows[0][0]
                else:
                    staff_ids = [row[0] for row in rows if row[1]]
                    if len(staff_ids) == 1:
                        user_id = staff_ids[0]

        if user_id is None:
            UserModel().set_password(password)
            return None

        try:
            user = UserModel._default_manager.get(pk=user_id)
        except UserModel.DoesNotExist:
            return None
        if user.check_password(password) and self.user_can_authenticate(user):
            return user
        return None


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
