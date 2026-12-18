from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.http import Http404, JsonResponse
from django.views.decorators.csrf import ensure_csrf_cookie, csrf_protect
from django.views.decorators.http import require_POST
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..models import Contractor
from ..serializers import AdminServiceSerializer, BookingSerializer, CategorySerializer
from ..services import account_service, admin_service, booking_service, catalog_service
from ..services.contractor_categories import category_payload, CategorySelectionSerializer
from ..services.email_service import notify_successful_login
from ..services.service_errors import RecordNotFound, WorkflowError
from ..jwt_sessions import start_session
from .request_helpers import portal_session, IsMarketplaceAdmin, body, service_error_response, user_data


@require_POST
@csrf_protect
def admin_sign_in(request):
    data = body(request)
    user = admin_service.authenticate_admin(
        request, data.get("username"), data.get("password")
    )
    if not user:
        return JsonResponse({"detail": "Invalid administrator credentials."}, status=403)
    response = start_session(request, user, {"user": user_data(user)})
    notify_successful_login(user, "admin")
    return response


@ensure_csrf_cookie
def admin_session(request):
    return portal_session(request, IsMarketplaceAdmin())


class AdminCreateSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150)
    name = serializers.CharField(max_length=150)
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(write_only=True, trim_whitespace=False)

    def create(self, validated_data):
        try:
            return admin_service.create_admin(**validated_data)
        except ValidationError as error:
            raise serializers.ValidationError(error.messages)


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


class ContractorApplicationReviewSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["approve", "deny"])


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
    class AssignmentSerializer(serializers.Serializer):
        contractor_id = serializers.IntegerField(min_value=1, required=False)

    serializer = AssignmentSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        booking = admin_service.assign_booking(
            pk, serializer.validated_data.get("contractor_id")
        )
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)
    return Response(BookingSerializer(booking).data)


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
            if payment and payment.mode == "RAZORPAY_TEST"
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
                settlement.created_at.isoformat()
                if settlement else None
            ),
        })

    return Response(records)
