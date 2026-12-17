from django.core.exceptions import ValidationError
from django.db import IntegrityError
from django.http import JsonResponse
from django.views.decorators.csrf import ensure_csrf_cookie, csrf_protect
from django.views.decorators.http import require_POST
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..serializers import BookingSerializer
from ..services import account_service, catalog_service, contractor_service
from ..services.email_service import notify_successful_login
from ..services.service_errors import RecordNotFound, WorkflowError
from ..jwt_sessions import start_session
from .request_helpers import portal_session, IsContractor, body, service_error_response, user_data


class ContractorSignupSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150)
    email = serializers.EmailField(max_length=150)
    password = serializers.CharField(write_only=True, trim_whitespace=False)
    phone = serializers.RegexField(r"^[0-9]{10}$")
    category = serializers.PrimaryKeyRelatedField(queryset=catalog_service.categories_queryset())

    def create(self, attrs):
        return contractor_service.submit_contractor_application(attrs)


@ensure_csrf_cookie
def contractor_session(request):
    return portal_session(request, IsContractor())


@require_POST
@csrf_protect
def contractor_register(request):
    serializer = ContractorSignupSerializer(data=body(request))
    if not serializer.is_valid():
        return JsonResponse(serializer.errors, status=400)
    try:
        application = serializer.save()
    except ValidationError as error:
        if hasattr(error, "message_dict"):
            return JsonResponse(error.message_dict, status=400)
        return JsonResponse({"detail": " ".join(error.messages)}, status=400)
    except IntegrityError:
        return JsonResponse({"detail": "Email already registered."}, status=409)
    return JsonResponse({
        "status": application.status,
        "detail": "Application submitted for review. You can sign in after approval.",
    }, status=201)


@require_POST
@csrf_protect
def contractor_login(request):
    data = body(request)
    user = account_service.authenticate_contractor(
        request, data.get("email"), data.get("password")
    )
    if user is None:
        return JsonResponse({"detail": "Invalid contractor credentials."}, status=403)
    response = start_session(request, user, {"user": user_data(user)})
    notify_successful_login(user, "contractor")
    return response


@api_view(["GET"])
@permission_classes([IsContractor])
def contractor_jobs(request):
    rows = contractor_service.booking_jobs(account_service.contractor_profile(request.user))
    return Response([
        {**BookingSerializer(booking).data, "customer_name": str(booking.customer)}
        for booking in rows
    ])


@api_view(["POST"])
@permission_classes([IsContractor])
def contractor_action(request, pk):
    try:
        booking = contractor_service.perform_job_action(
            pk,
            account_service.contractor_profile(request.user),
            request.data.get("action"),
        )
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)
    return Response(BookingSerializer(booking).data)