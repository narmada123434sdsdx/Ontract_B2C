from django.core.exceptions import ValidationError
from django.db import IntegrityError
from django.http import JsonResponse
from django.views.decorators.csrf import ensure_csrf_cookie, csrf_protect
from django.views.decorators.http import require_POST
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..request_serializers import ContractorSignupSerializer
from ..serializers import BookingSerializer
from ..services import account_service, contractor_service
from ..exceptions import RecordNotFound, WorkflowError
from .request_helpers import login_response, portal_session, IsContractor, body, service_error_response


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
        request, data.get("username") or data.get("email"), data.get("password")
    )
    if user is None:
        return JsonResponse({"detail": "Invalid contractor credentials."}, status=403)
    return login_response(request, user, "contractor")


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