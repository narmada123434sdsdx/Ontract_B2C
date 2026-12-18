
from django.core.exceptions import ValidationError
from django.db import IntegrityError
from django.http import JsonResponse

from django.views.decorators.csrf import (
    ensure_csrf_cookie,
    csrf_protect,
)

from django.views.decorators.http import require_POST

from rest_framework.decorators import (
    api_view,
    permission_classes,
)

from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from ..serializers import (
    BookingSerializer,
    CategorySerializer,
    ServiceSerializer,
)

from ..services import customer_service, catalog_service

from ..services.email_service import notify_successful_login

from ..services.service_errors import (
    RecordNotFound,
    WorkflowError,
)

from ..jwt_sessions import (
    end_session,
    refresh_session,
    start_session,
)

from .request_helpers import (
    portal_session,
    IsCustomer,
    body,
    service_error_response,
    user_data,
)


# =========================================================
# CUSTOMER SESSION
# =========================================================

@ensure_csrf_cookie
def session_info(request):

    return portal_session(
        request,
        IsCustomer(),
    )


# =========================================================
# CUSTOMER REGISTRATION
# =========================================================

@require_POST
@csrf_protect
def register(request):

    data = body(request)

    try:

        user = customer_service.register_customer(
            data.get("email"),
            data.get("name"),
            data.get("password"),
        )

    except ValidationError as error:

        return JsonResponse(
            {"detail": " ".join(error.messages)},
            status=400,
        )

    except IntegrityError:

        return JsonResponse(
            {"detail": "Email already registered."},
            status=409,
        )

    return start_session(
        request,
        user,
        {"user": user_data(user)},
        status=201,
    )


# =========================================================
# CUSTOMER LOGIN
# =========================================================

@require_POST
@csrf_protect
def sign_in(request):

    data = body(request)

    user = customer_service.authenticate_customer(
        request,
        data.get("email"),
        data.get("password"),
    )

    if user is None:

        return JsonResponse(
            {"detail": "Invalid email or password."},
            status=401,
        )

    response = start_session(
        request,
        user,
        {"user": user_data(user)},
    )

    notify_successful_login(
        user,
        "customer",
    )

    return response


# =========================================================
# CUSTOMER LOGOUT
# =========================================================

@require_POST
@csrf_protect
def sign_out(request):

    return end_session(request)


# =========================================================
# REFRESH SESSION
# =========================================================

@require_POST
@csrf_protect
def refresh(request):

    return refresh_session(request)


# =========================================================
# PUBLIC CATEGORY CATALOG
# =========================================================

@api_view(["GET"])
@permission_classes([AllowAny])
def categories(request):

    rows = catalog_service.list_categories()

    serializer = CategorySerializer(
        rows,
        many=True,
        context={"request": request},
    )

    return Response(serializer.data)


# =========================================================
# PUBLIC SERVICE CATALOG
# =========================================================

@api_view(["GET"])
@permission_classes([AllowAny])
def services(request):

    rows = catalog_service.list_active_services()

    serializer = ServiceSerializer(
        rows,
        many=True,
        context={"request": request},
    )

    return Response(serializer.data)


# =========================================================
# FEATURED SERVICES
# =========================================================

@api_view(["GET"])
@permission_classes([AllowAny])
def featured_services(request):

    rows = catalog_service.list_featured_services()

    serializer = ServiceSerializer(
        rows,
        many=True,
        context={"request": request},
    )

    return Response(serializer.data)


# =========================================================
# CUSTOMER BOOKINGS
# =========================================================

@api_view(["GET", "POST"])
@permission_classes([IsCustomer])
def bookings(request):
    customer = customer_service.customer_profile(
        request.user
    )

    if request.method == "GET":
        rows = customer_service.customer_bookings(
            customer
        )

        return Response(
            BookingSerializer(
                rows,
                many=True,
            ).data
        )

    serializer = BookingSerializer(
        data=request.data
    )

    try:
        serializer.is_valid(
            raise_exception=True
        )

        serializer.save(
            customer=customer
        )

    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)

    return Response(
        serializer.data,
        status=201,
    )


# =========================================================
# CANCEL CUSTOMER BOOKING
# =========================================================

@api_view(["POST"])
@permission_classes([IsCustomer])
def cancel(request, pk):

    try:

        booking = customer_service.cancel_booking(
            pk,
            customer_service.customer_profile(
                request.user
            ),
        )

    except (RecordNotFound, WorkflowError) as error:

        return service_error_response(error)

    return Response(
        BookingSerializer(booking).data
    )
