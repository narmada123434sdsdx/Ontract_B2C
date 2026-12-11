from django.core.exceptions import ValidationError
from django.db import IntegrityError
from django.http import JsonResponse
from django.views.decorators.csrf import ensure_csrf_cookie, csrf_protect
from django.views.decorators.http import require_POST
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from ..serializers import BookingSerializer, CategorySerializer, ServiceSerializer
from ..services import account_service, booking_service, catalog_service
from ..services.service_errors import RecordNotFound, WorkflowError
from ..jwt_sessions import end_session, refresh_session, start_session
from .request_helpers import portal_session, IsCustomer, body, service_error_response, user_data


@ensure_csrf_cookie
def session_info(request):
    return portal_session(request, IsCustomer())


@require_POST
@csrf_protect
def register(request):
    data = body(request)
    try:
        user = account_service.register_customer(
            data.get("email"), data.get("name"), data.get("password")
        )
    except ValidationError as error:
        return JsonResponse({"detail": " ".join(error.messages)}, status=400)
    except IntegrityError:
        return JsonResponse({"detail": "Email already registered."}, status=409)
    return start_session(request, user, {"user": user_data(user)}, status=201)


@require_POST
@csrf_protect
def sign_in(request):
    data = body(request)
    user = account_service.authenticate_customer(
        request, data.get("email"), data.get("password")
    )
    if user is None:
        return JsonResponse({"detail": "Invalid email or password."}, status=401)
    return start_session(request, user, {"user": user_data(user)})


@require_POST
@csrf_protect
def sign_out(request):
    return end_session(request)


@require_POST
@csrf_protect
def refresh(request):
    return refresh_session(request)


@api_view(["GET"])
@permission_classes([AllowAny])
def categories(request):
    return Response(CategorySerializer(catalog_service.list_categories(), many=True).data)


@api_view(["GET"])
@permission_classes([AllowAny])
def services(request):
    return Response(ServiceSerializer(catalog_service.list_active_services(), many=True).data)


@api_view(["GET", "POST"])
@permission_classes([IsCustomer])
def bookings(request):
    customer = account_service.customer_profile(request.user)
    if request.method == "GET":
        rows = booking_service.customer_bookings(customer)
        return Response(BookingSerializer(rows, many=True).data)
    serializer = BookingSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    serializer.save(customer=customer)
    return Response(serializer.data, status=201)


@api_view(["POST"])
@permission_classes([IsCustomer])
def cancel(request, pk):
    try:
        booking = booking_service.cancel_booking(
            pk, account_service.customer_profile(request.user)
        )
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)
    return Response(BookingSerializer(booking).data)
