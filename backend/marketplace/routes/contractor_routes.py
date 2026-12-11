from django.http import JsonResponse
from django.views.decorators.csrf import ensure_csrf_cookie, csrf_protect
from django.views.decorators.http import require_POST
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..serializers import BookingSerializer
from ..services import account_service, contractor_service
from ..services.service_errors import RecordNotFound, WorkflowError
from ..jwt_sessions import start_session
from .request_helpers import portal_session, IsContractor, body, service_error_response, user_data


@ensure_csrf_cookie
def contractor_session(request):
    return portal_session(request, IsContractor())


@require_POST
@csrf_protect
def contractor_login(request):
    data = body(request)
    user = account_service.authenticate_contractor(
        request, data.get("email"), data.get("password")
    )
    if user is None:
        return JsonResponse({"detail": "Invalid contractor credentials."}, status=403)
    return start_session(request, user, {"user": user_data(user)})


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
