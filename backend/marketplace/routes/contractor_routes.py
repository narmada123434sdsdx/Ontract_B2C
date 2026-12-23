from django.core.exceptions import ValidationError
from django.conf import settings
from django.db import IntegrityError, transaction
from uuid import uuid4
from django.http import JsonResponse
from django.views.decorators.csrf import ensure_csrf_cookie, csrf_protect
from django.views.decorators.http import require_POST
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..request_serializers import ContractorSignupSerializer, ContractorProfileUpdateSerializer, ContractorBankDetailsSerializer
from ..serializers import BookingSerializer
from ..services import account_service, contractor_service, razorpay_service
from ..models import Booking, ProviderSettlement, Contractor
from django.db.models import Sum
from ..exceptions import RecordNotFound, WorkflowError, PaymentGatewayTimeout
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
    contractor = account_service.contractor_profile(request.user)
    rows = contractor_service.booking_jobs(contractor)
    result = []
    for booking in rows:
        settlement = getattr(booking, "settlement", None)
        job_data = BookingSerializer(booking).data
        job_data.pop("commission_percent", None)
        job_data.pop("commission_amount", None)
        result.append({
            **job_data,
            "customer_name": str(booking.customer),
            "payout": ({
                "amount": str(settlement.amount),
                "mode": settlement.mode,
                "reference": settlement.payout_reference,
                "recorded_at": (settlement.updated_at if settlement.mode in {"RAZORPAY_ROUTE", "MOCK"} else settlement.created_at).isoformat(),
                "status": settlement.transfer_status,
                "error": settlement.transfer_error,
                "batch_id": str(settlement.payout_batch_id) if settlement.payout_batch_id else None,
            } if settlement else None),
            "settlement_status": (
                settlement.transfer_status if settlement and settlement.mode in {"RAZORPAY_ROUTE", "MOCK"}
                else "CLEARED" if settlement else "PENDING" if getattr(booking, "payment", None) else "NOT_READY"
            ),
        })
    return Response(result)


@api_view(["GET"])
@permission_classes([IsContractor])
def contractor_finance(request):
    contractor = account_service.contractor_profile(request.user)
    paid = Booking.objects.filter(contractor=contractor, payment__mode="RAZORPAY")
    settlements = ProviderSettlement.objects.filter(contractor=contractor, mode__in=["RAZORPAY_ROUTE", "MOCK"])
    earned = paid.aggregate(total=Sum("provider_amount"))["total"] or 0
    cleared = settlements.filter(transfer_status="CLEARED").aggregate(total=Sum("amount"))["total"] or 0
    processing = settlements.filter(transfer_status="PROCESSING").aggregate(total=Sum("amount"))["total"] or 0
    failed = settlements.filter(transfer_status="FAILED").aggregate(total=Sum("amount"))["total"] or 0
    review = settlements.filter(transfer_status="REVIEW").aggregate(total=Sum("amount"))["total"] or 0
    return Response({
        "payout_provider": settings.PAYOUT_PROVIDER,
        "mock_mode": settings.PAYOUT_PROVIDER == "mock",
        "account_status": contractor.razorpay_account_status,
        "admin_approved": contractor.razorpay_admin_approved,
        "profile_status": contractor.profile_review_status,
        "can_work": contractor.profile_review_status == "APPROVED",
        "bank_setup_approved": bool(contractor.razorpay_account_id and contractor.razorpay_admin_approved),
        "linked_account_ready": bool(contractor.razorpay_account_id and contractor.razorpay_account_status == "ACTIVATED" and contractor.razorpay_admin_approved),
        "customer_paid_jobs": paid.count(),
        "gross_customer_payments": str(paid.aggregate(total=Sum("price"))["total"] or 0),
        "earned": str(earned),
        "transfer_pending": str(max(earned - cleared - processing - failed, 0)),
        "transfer_processing": str(processing),
        "transfer_cleared": str(cleared),
        "transfer_failed": str(failed),
        "transfer_review": str(review),
        "pending_count": max(paid.count() - settlements.count(), 0),
        "processing_count": settlements.filter(transfer_status="PROCESSING").count(),
        "cleared_count": settlements.filter(transfer_status="CLEARED").count(),
        "failed_count": settlements.filter(transfer_status="FAILED").count(),
        "review_count": settlements.filter(transfer_status="REVIEW").count(),
    })


@api_view(["GET", "POST"])
@permission_classes([IsContractor])
def contractor_profile(request):
    contractor = account_service.contractor_profile(request.user)
    if request.method == "POST":
        serializer = ContractorProfileUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        contractor.pending_profile_name = serializer.validated_data["name"].strip()
        contractor.pending_profile_phone = serializer.validated_data["phone"].strip()
        contractor.profile_review_status = "PENDING"
        contractor.save(update_fields=["pending_profile_name", "pending_profile_phone", "profile_review_status"])
    return Response({
        "payout_provider": settings.PAYOUT_PROVIDER,
        "mock_mode": settings.PAYOUT_PROVIDER == "mock",
        "name": contractor.user.first_name or contractor.user.username,
        "pending_name": contractor.pending_profile_name,
        "email": contractor.user.email,
        "phone": contractor.phone,
        "pending_phone": contractor.pending_profile_phone,
        "bank_status": contractor.razorpay_account_status,
        "bank_last4": contractor.payout_bank_last4,
        "bank_ifsc": contractor.payout_bank_ifsc,
        "admin_approved": contractor.razorpay_admin_approved,
        "bank_setup_approved": bool(contractor.razorpay_account_id and contractor.razorpay_admin_approved),
        "profile_status": contractor.profile_review_status,
        "can_work": contractor.profile_review_status == "APPROVED",
        "payout_provider": settings.PAYOUT_PROVIDER,
        "mock_mode": settings.PAYOUT_PROVIDER == "mock",
    })


@api_view(["POST"])
@permission_classes([IsContractor])
def contractor_submit_bank_details(request):
    serializer = ContractorBankDetailsSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    values = serializer.validated_data
    contractor_id = account_service.contractor_profile(request.user).pk
    with transaction.atomic():
        contractor = Contractor.objects.select_for_update().select_related("user").get(pk=contractor_id)
        if contractor.razorpay_account_id:
            return Response({"detail": "Your linked account is already under review. Contact support if your bank details need changing."}, status=409)
        if contractor.route_onboarding_key is None:
            contractor.route_onboarding_key = uuid4()
            contractor.razorpay_account_status = "ONBOARDING"
            contractor.save(update_fields=["route_onboarding_key", "razorpay_account_status"])
        onboarding_key = contractor.route_onboarding_key
    try:
        result = razorpay_service.create_route_linked_account(
            contractor=contractor,
            beneficiary_name=values["beneficiary_name"].strip(),
            account_number=values["account_number"],
            ifsc=values["ifsc"],
            idempotency_key=onboarding_key,
        )
    except WorkflowError as error:
        if not isinstance(error, PaymentGatewayTimeout):
            Contractor.objects.filter(pk=contractor_id, razorpay_account_id="").update(razorpay_account_status="NOT_LINKED", route_onboarding_key=None)
        return service_error_response(error)
    Contractor.objects.filter(pk=contractor_id).update(
        razorpay_account_id=result["id"],
        razorpay_account_status=result["status"],
        razorpay_admin_approved=False,
        payout_bank_last4=result["last4"],
        payout_bank_ifsc=result["ifsc"],
    )
    return Response({"status": result["status"], "bank_last4": result["last4"], "bank_ifsc": result["ifsc"],
                     "mock_mode": settings.PAYOUT_PROVIDER == "mock",
                     "detail": ("Mock payout setup saved. No real money will be transferred. Admin approval is still required." if settings.PAYOUT_PROVIDER == "mock" else "Bank details were sent directly to Razorpay for verification. Admin approval is still required.")}, status=202)


@api_view(["POST"])
@permission_classes([IsContractor])
def contractor_action(request, pk):
    contractor = account_service.contractor_profile(request.user)
    if contractor.profile_review_status != "APPROVED":
        return Response({"detail": "Your profile changes are waiting for admin approval. Job actions will resume after review; Finance history remains available."}, status=403)
    try:
        booking = contractor_service.perform_job_action(
            pk,
            contractor,
            request.data.get("action"),
        )
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)
    data = BookingSerializer(booking).data
    data.pop("commission_percent", None)
    data.pop("commission_amount", None)
    return Response(data)
