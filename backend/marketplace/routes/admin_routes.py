from django.conf import settings
from django.db import IntegrityError, transaction
from django.http import Http404, JsonResponse
from django.views.decorators.csrf import ensure_csrf_cookie, csrf_protect
from django.views.decorators.http import require_POST
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..request_serializers import (
    AdminCreateSerializer,
    AssignmentSerializer,
    CategorySelectionSerializer,
    ContractorApplicationReviewSerializer,
)
from ..models import Contractor
from ..serializers import AdminServiceSerializer, BookingSerializer, CategorySerializer
from ..services import (
    admin_service,
    auto_assignment_service,
    catalog_service,
    complaint_service,
)
from ..contractor_categories import category_payload
from ..exceptions import RecordNotFound, WorkflowError
from .request_helpers import login_response, portal_session, IsMarketplaceAdmin, body, service_error_response


@require_POST
@csrf_protect
def admin_sign_in(request):
    data = body(request)
    user = admin_service.authenticate_admin(
        request, data.get("username") or data.get("email"), data.get("password")
    )
    if not user:
        return JsonResponse({"detail": "Invalid administrator credentials."}, status=403)
    return login_response(request, user, "admin")


@ensure_csrf_cookie
def admin_session(request):
    return portal_session(request, IsMarketplaceAdmin())


@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_admins(request):
    serializer = AdminCreateSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        user = serializer.save()
    except IntegrityError:
        return Response({"detail": "Username or email already registered."}, status=409)
    return Response({
        "id": user.pk,
        "username": user.username,
        "name": user.first_name or user.username,
        "email": user.email,
    }, status=201)


@api_view(["GET"])
@permission_classes([IsMarketplaceAdmin])
def admin_overview(request):
    return Response(admin_service.overview())


@api_view(["GET"])
@permission_classes([IsMarketplaceAdmin])
def admin_bookings(request):
    rows = admin_service.bookings()
    return Response([
        {
            **BookingSerializer(booking).data,
            "customer_name": str(booking.customer),
            "customer_email": booking.customer.email,
            "contractor_id": booking.contractor_id,
            "contractor_route_ready": bool(booking.contractor_id and booking.contractor.razorpay_admin_approved and booking.contractor.razorpay_account_id and booking.contractor.razorpay_account_status == "ACTIVATED"),
            "contractor_route_status": booking.contractor.razorpay_account_status if booking.contractor_id else "NOT_LINKED",
            "contractor_route_admin_approved": booking.contractor.razorpay_admin_approved if booking.contractor_id else False,
            "payout_provider": settings.PAYOUT_PROVIDER,
            "mock_mode": settings.PAYOUT_PROVIDER == "mock",
            "contractor_name": str(booking.contractor) if booking.contractor_id else None,
            "category_id": booking.service.category_id,
        }
        for booking in rows
    ])


@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_booking_status(request, pk):
    try:
        booking = admin_service.set_admin_booking_status(pk, request.data.get("status"))
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)
    return Response(BookingSerializer(booking).data)


@api_view(["GET"])
@permission_classes([IsMarketplaceAdmin])
def admin_complaints(request):
    result = []
    for complaint in complaint_service.complaints():
        booking = complaint.booking
        result.append({
            "id": complaint.pk,
            "booking_id": booking.pk,
            "booking_reference": booking.booking_reference,
            "service_name": booking.service.name,
            "customer_name": str(booking.customer),
            "customer_email": booking.customer.user.email,
            "contractor_name": str(booking.contractor) if booking.contractor_id else "Unassigned",
            "status": complaint.status,
            "description": complaint.description,
            "admin_note": complaint.admin_note,
            # Keep the browser's current host so its portal JWT cookie is sent.
            "photos": [f"/api/complaints/photos/{photo.pk}/" for photo in complaint.photos.all()],
            "created_at": complaint.created_at.isoformat(),
            "updated_at": complaint.updated_at.isoformat(),
        })
    return Response(result)


@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_complaint_action(request, pk):
    try:
        complaint = complaint_service.admin_request_correction(
            pk, request.data.get("admin_note", "")
        )
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)
    return Response({"id": complaint.pk, "status": complaint.status, "admin_note": complaint.admin_note})


@api_view(["GET"])
@permission_classes([IsMarketplaceAdmin])
def admin_customers(request):
    return Response([
        {
            "id": customer.pk,
            "name": str(customer),
            "email": customer.email,
            "active": customer.user.is_active,
            "booking_count": customer.booking_count,
        }
        for customer in admin_service.customers()
    ])


# =========================================================
# ADMIN SERVICE MANAGEMENT
# =========================================================

@api_view(["GET", "POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_services(request):

    context = {"request": request}

    if request.method == "GET":

        rows = catalog_service.list_admin_services()

        serializer = AdminServiceSerializer(
            rows,
            many=True,
            context=context,
        )

        return Response(serializer.data)

    serializer = AdminServiceSerializer(
        data=request.data,
        context=context,
    )

    serializer.is_valid(raise_exception=True)

    try:
        serializer.save()
    except IntegrityError:
        return Response(
            {"detail": "Service could not be created due to a database conflict."},
            status=409,
        )

    return Response(serializer.data, status=201)


@api_view(["POST", "PATCH"])
@permission_classes([IsMarketplaceAdmin])
def admin_service_update(request, pk):

    instance = catalog_service.get_service(pk)

    if instance is None:
        raise Http404

    serializer = AdminServiceSerializer(
        instance,
        data=request.data,
        partial=True,
        context={"request": request},
    )

    serializer.is_valid(raise_exception=True)

    try:
        serializer.save()
    except IntegrityError:
        return Response(
            {"detail": "Service update conflicts with existing data."},
            status=409,
        )

    return Response(serializer.data)


# =========================================================
# ADMIN CATEGORY MANAGEMENT
# =========================================================

@api_view(["GET", "POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_categories(request):

    context = {"request": request}

    if request.method == "GET":

        rows = catalog_service.list_admin_categories()

        serializer = CategorySerializer(
            rows,
            many=True,
            context=context,
        )

        return Response(serializer.data)

    serializer = CategorySerializer(
        data=request.data,
        context=context,
    )

    serializer.is_valid(raise_exception=True)

    try:
        serializer.save()
    except IntegrityError:
        return Response(
            {"detail": "Category could not be created due to a database conflict."},
            status=409,
        )

    return Response(serializer.data, status=201)


@api_view(["POST", "PATCH"])
@permission_classes([IsMarketplaceAdmin])
def admin_category_update(request, pk):

    instance = catalog_service.get_category(pk)

    if instance is None:
        raise Http404

    serializer = CategorySerializer(
        instance,
        data=request.data,
        partial=True,
        context={"request": request},
    )

    serializer.is_valid(raise_exception=True)

    try:
        serializer.save()
    except IntegrityError:
        return Response(
            {"detail": "Category update conflicts with existing data."},
            status=409,
        )

    return Response(serializer.data)


def contractor_data(contractor):
    return {
        "id": contractor.pk,
        "name": str(contractor),
        "email": contractor.user.email,
        "phone": contractor.phone,
        **category_payload(contractor),
        "active": contractor.user.is_active,
    }


def contractor_application_data(application):
    return {
        "id": application.pk,
        "name": application.user.first_name or application.user.username,
        "email": application.user.email,
        "phone": application.phone,
        **category_payload(application),
        "status": application.status,
        "created_at": application.created_at.isoformat(),
    }


@api_view(["GET"])
@permission_classes([IsMarketplaceAdmin])
def admin_contractor_applications(request):
    return Response([
        contractor_application_data(application)
        for application in admin_service.contractor_applications()
    ])


@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_review_contractor_application(request, pk):
    serializer = ContractorApplicationReviewSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        application = admin_service.review_contractor_application(
            pk, serializer.validated_data["action"], request.user
        )
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)
    return Response(contractor_application_data(application))


@api_view(["GET"])
@permission_classes([IsMarketplaceAdmin])
def admin_contractors(request):
    return Response([contractor_data(row) for row in admin_service.contractors()])


@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_contractor_categories(request, pk):
    serializer = CategorySelectionSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    categories = serializer.validated_data["category_ids"]
    with transaction.atomic():
        contractor = Contractor.objects.select_for_update().filter(pk=pk).first()
        if contractor is None:
            raise Http404
        # The primary category must remain among the selected categories.
        # Preserve it if possible; otherwise choose the first selected one.
        if contractor.category_id not in {c.pk for c in categories}:
            contractor.category = categories[0]
            contractor.save(update_fields=["category"])
        contractor.categories.set(categories)
        result = contractor_data(contractor)
    # Applications remain historical records of what applicants requested.
    # Existing assignments, payments and reviews are not changed.
    return Response(result)


@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_assign(request, pk):

    serializer = AssignmentSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        booking = admin_service.assign_booking(
            pk, serializer.validated_data.get("contractor_id")
        )
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)
    return Response(BookingSerializer(booking).data)


@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_auto_assign(request, pk):
    try:
        run = auto_assignment_service.start_auto_assignment(
            pk,
            request.user,
        )
        tracking = auto_assignment_service.auto_assignment_tracking(pk)
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)
    return Response(tracking, status=202 if run.status == "RUNNING" else 200)


@api_view(["GET"])
@permission_classes([IsMarketplaceAdmin])
def admin_auto_assignment_status(request, pk):
    try:
        return Response(
            auto_assignment_service.auto_assignment_tracking(pk),
        )
    except RecordNotFound as error:
        return service_error_response(error)


@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_stop_auto_assign(request, pk):
    try:
        auto_assignment_service.stop_auto_assignment(pk)
        return Response(auto_assignment_service.auto_assignment_tracking(pk))
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)


@api_view(["GET"])
@permission_classes([IsMarketplaceAdmin])
def admin_finance(request):

    records = []

    for booking in admin_service.finance():

        payment = getattr(booking, "payment", None)
        settlement = getattr(booking, "settlement", None)
        review = getattr(booking, "review", None)

        gateway_order = (
            getattr(booking, "gateway_order", None)
            if payment and payment.mode == "RAZORPAY" and payment.gateway_mode == "test"
            else None
        )

        records.append({
            "id": booking.pk,
            "booking_reference": booking.booking_reference,
            "order_id": booking.order_id,
            "order_reference": booking.order_reference,

            "service_name": booking.service.name,

            "customer_name": str(booking.customer),

            "contractor_name": (
                str(booking.contractor)
                if booking.contractor_id
                else None
            ),
            "contractor_id": booking.contractor_id,
            "contractor_route_ready": bool(booking.contractor_id and booking.contractor.razorpay_admin_approved and booking.contractor.razorpay_account_id and booking.contractor.razorpay_account_status == "ACTIVATED"),
            "contractor_route_status": booking.contractor.razorpay_account_status if booking.contractor_id else "NOT_LINKED",
            "contractor_route_admin_approved": booking.contractor.razorpay_admin_approved if booking.contractor_id else False,

            "booking_status": booking.status,

            "amount": (
                payment.amount if payment else booking.price
            ),

            "commission": booking.commission_amount,

            "provider_amount": booking.provider_amount,

            "settled_amount": (
                settlement.amount if settlement else None
            ),

            "payment_mode": (
                payment.mode if payment else None
            ),

            "gateway_mode": payment.gateway_mode if payment else None,

            "payment_status": (
                "RECORDED" if payment else "UNPAID"
            ),

            "reference": (
                str(payment.reference) if payment else None
            ),

            "gateway_order_id": (
                gateway_order.order_id
                if gateway_order else None
            ),

            "gateway_payment_id": (
                gateway_order.payment_id
                if gateway_order else None
            ),

            "paid_at": (
                payment.created_at.isoformat()
                if payment else None
            ),

            "rating": (
                review.rating if review else None
            ),

            "settlement_status": (
                settlement.transfer_status
                if settlement and settlement.mode in ("RAZORPAY_ROUTE", "MOCK")
                else
                "DEMO_SETTLED"
                if settlement and settlement.mode in (
                    "DEMO",
                    "RAZORPAY_TEST",
                    "ONTRACT_SANDBOX",
                )
                else "SETTLED"
                if settlement
                else "PENDING"
                if payment
                else "NOT_READY"
            ),

            "settled_at": (
                (settlement.updated_at if settlement.mode in ("RAZORPAY_ROUTE", "MOCK") else settlement.created_at).isoformat()
                if settlement else None
            ),

            "payout_reference": settlement.payout_reference if settlement else None,
            "transfer_status": settlement.transfer_status if settlement else None,
            "transfer_error": settlement.transfer_error if settlement else None,
            "payout_batch_id": str(settlement.payout_batch_id) if settlement and settlement.payout_batch_id else None,
            "payout_recorded_by": (
                str(settlement.settled_by)
                if settlement and settlement.settled_by_id else None
            ),
        })

    return Response(records)


@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_contractor_batch_payout(request, pk):
    from ..services import payment_service
    try:
        result = payment_service.transfer_contractor_pending(pk, request.user)
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)
    return Response(result, status=202)


@api_view(["GET"])
@permission_classes([IsMarketplaceAdmin])
def admin_route_onboarding(request):
    from django.db.models import Q
    rows = Contractor.objects.select_related("user").filter(
        Q(razorpay_account_id__gt="") | Q(profile_review_status="PENDING")
    ).order_by("razorpay_admin_approved", "user__first_name")
    return Response([{
        "contractor_id": row.pk,
        "name": row.user.first_name or row.user.username,
        "email": row.user.email,
        "phone": row.phone,
        "bank_last4": row.payout_bank_last4,
        "bank_ifsc": row.payout_bank_ifsc,
        "has_linked_account": bool(row.razorpay_account_id),
        "route_status": row.razorpay_account_status,
        "admin_approved": row.razorpay_admin_approved,
        "profile_status": row.profile_review_status,
        "pending_name": row.pending_profile_name,
        "pending_phone": row.pending_profile_phone,
          "payout_provider": settings.PAYOUT_PROVIDER,
          "mock_mode": settings.PAYOUT_PROVIDER == "mock",
    } for row in rows])


@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_review_route_onboarding(request, pk):
    action = request.data.get("action")
    if action not in ("approve", "reject", "approve_profile", "reject_profile"):
        return Response({"detail": "Choose a valid profile or bank setup review action."}, status=400)
    with transaction.atomic():
        contractor = Contractor.objects.select_for_update().select_related("user").filter(pk=pk).first()
        if contractor is None:
            raise Http404
        if action in ("approve_profile", "reject_profile"):
            if action == "approve_profile":
                if contractor.pending_profile_name:
                    contractor.user.first_name = contractor.pending_profile_name
                    contractor.user.save(update_fields=["first_name"])
                if contractor.pending_profile_phone:
                    contractor.phone = contractor.pending_profile_phone
                contractor.profile_review_status = "APPROVED"
            else:
                contractor.profile_review_status = "REJECTED"
            contractor.pending_profile_name = ""
            contractor.pending_profile_phone = ""
            contractor.save(update_fields=["phone", "profile_review_status", "pending_profile_name", "pending_profile_phone"])
        else:
            contractor.razorpay_admin_approved = action == "approve"
            contractor.save(update_fields=["razorpay_admin_approved"])
    return Response({"contractor_id": contractor.pk, "admin_approved": contractor.razorpay_admin_approved, "profile_status": contractor.profile_review_status, "route_status": contractor.razorpay_account_status})
