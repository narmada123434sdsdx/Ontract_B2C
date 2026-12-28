import logging
from django.http import FileResponse, Http404

from django.conf import settings

from rest_framework.decorators import (
    api_view,
    permission_classes,
    authentication_classes,
)
from rest_framework.authentication import BaseAuthentication

from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from ..request_serializers import (
    ReviewInput,
    PaymentOrderInput,
    PaymentVerificationInput,
)
from ..models import BookingComplaintPhoto
from ..jwt_sessions import find_session, is_active, read_claims

from ..serializers import BookingSerializer

from ..services import (
    account_service,
    complaint_service,
    payment_service,
    payment_webhook_service,
    payment_recovery_service,
)

from ..exceptions import (
    RecordNotFound,
    WorkflowError,
)

from .request_helpers import (
    IsCustomer,
    IsMarketplaceAdmin,
    service_error_response,
)


logger = logging.getLogger(__name__)


class ComplaintPhotoAuthentication(BaseAuthentication):
    """Complaint photos are shared across three authenticated portals."""

    def authenticate(self, request):
        for portal in ("admin", "customer", "contractor"):
            session = find_session(
                read_claims(request, "access", portal=portal)
            )
            if is_active(session):
                return session.user, session
        return None

    def authenticate_header(self, request):
        return 'Cookie realm="ontract"'


# =========================================================
# CREATE PAYMENT ORDER
# =========================================================

@api_view(["POST"])
@permission_classes([IsCustomer])
def create_payment_order(request, pk):

    serializer = PaymentOrderInput(
        data=request.data
    )

    serializer.is_valid(raise_exception=True)

    try:
        customer = account_service.customer_profile(
            request.user
        )

        result = payment_service.create_payment_order(
            pk=pk,
            customer=customer,
            idempotency_key=serializer.validated_data[
                "idempotency_key"
            ],
        )

    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)

    return Response(result, status=200)


# =========================================================
# CHECK AND RECOVER PAYMENT STATUS
# =========================================================

@api_view(["POST"])
@permission_classes([IsCustomer])
def payment_status(request, pk):

    try:
        customer = account_service.customer_profile(
            request.user
        )

        result = (
            payment_recovery_service.recover_customer_payment(
                pk=pk,
                customer=customer,
            )
        )

    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)

    return Response(
        result,
        status=200,
        headers={
            "Cache-Control": "no-store",
        },
    )


# =========================================================
# VERIFY CUSTOMER PAYMENT
# =========================================================

@api_view(["POST"])
@permission_classes([IsCustomer])
def verify_payment(request, pk):

    serializer = PaymentVerificationInput(
        data=request.data
    )

    serializer.is_valid(raise_exception=True)

    try:
        customer = account_service.customer_profile(
            request.user
        )

        booking = payment_service.verify_customer_payment(
            pk=pk,
            customer=customer,
            **serializer.validated_data,
        )

    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)

    return Response(
        BookingSerializer(booking).data,
        status=200,
    )


# =========================================================
# RAZORPAY WEBHOOK
# =========================================================

@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
def razorpay_webhook(request):

    try:
        result = (
            payment_webhook_service.receive_webhook(
                raw_body=request.body,
                signature=request.headers.get(
                    "X-Razorpay-Signature", ""
                ),
                event_id=request.headers.get(
                    "X-Razorpay-Event-Id", ""
                ),
            )
        )

    except WorkflowError as error:
        return service_error_response(error)

    return Response(result, status=200)


# =========================================================
# EXISTING DEMO PAYMENT
# =========================================================

@api_view(["POST"])
@permission_classes([IsCustomer])
def demo_payment(request, pk):

    if not settings.DEMO_PAYMENTS_ENABLED:
        return Response(
            {"detail": "Demo payments are disabled."},
            status=403,
        )

    try:
        booking = payment_service.record_demo_payment(
            pk,
            account_service.customer_profile(
                request.user
            ),
        )

    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)

    return Response(
        BookingSerializer(booking).data
    )


# =========================================================
# EXISTING DEMO SETTLEMENT
# =========================================================

@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def demo_settlement(request, pk):

    if not settings.DEMO_PAYMENTS_ENABLED:
        return Response(
            {"detail": "Demo settlements are disabled."},
            status=403,
        )

    try:
        booking = payment_service.record_demo_settlement(
            pk
        )

    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)

    return Response(
        BookingSerializer(booking).data
    )


@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def test_contractor_payout(request, pk):
    try:
        from ..models import Booking
        booking = Booking.objects.filter(pk=pk).first()
        if booking is None:
            raise RecordNotFound
        result = payment_service.transfer_contractor_pending(booking.contractor_id, request.user)
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)
    return Response(result)


# =========================================================
# ADMIN CONTRACTOR BATCH PAYOUT
# =========================================================

@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_contractor_batch_payout(request, pk):
    # This URL carries a contractor ID, not a booking ID. Delegate all
    # eligibility, amount, gateway-mode and settlement rules to the
    # existing payment service used by test_contractor_payout.
    from ..models import Contractor

    try:
        if not Contractor.objects.filter(pk=pk).exists():
            raise RecordNotFound

        result = payment_service.transfer_contractor_pending(
            pk,
            request.user,
        )

    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)

    return Response(result)


# =========================================================
# EXISTING CUSTOMER REVIEW
# =========================================================

@api_view(["POST"])
@permission_classes([IsCustomer])
def review_booking(request, pk):

    serializer = ReviewInput(data=request.data)

    serializer.is_valid(raise_exception=True)

    try:
        booking = payment_service.submit_review(
            pk,
            account_service.customer_profile(request.user),
            serializer.validated_data,
        )

    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)

    return Response(
        BookingSerializer(booking).data,
        status=201,
    )


@api_view(["POST"])
@permission_classes([IsCustomer])
def booking_complaint(request, pk):
    try:
        booking = complaint_service.submit_complaint(
            pk,
            account_service.customer_profile(request.user),
            request.data.get("description", ""),
            request.FILES.getlist("photos"),
        )
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)
    return Response(BookingSerializer(booking, context={"request": request}).data, status=201)


@api_view(["POST"])
@permission_classes([IsCustomer])
def accept_corrected_work(request, pk):
    try:
        booking = complaint_service.customer_accept_correction(
            pk, account_service.customer_profile(request.user)
        )
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)
    return Response(BookingSerializer(booking, context={"request": request}).data)


@api_view(["GET"])
@permission_classes([])
@authentication_classes([ComplaintPhotoAuthentication])
def complaint_photo(request, pk):
    if not request.user.is_authenticated or not request.user.is_active:
        raise Http404
    photo = (
        BookingComplaintPhoto.objects.select_related(
            "complaint__booking__customer__user",
            "complaint__booking__contractor__user",
        ).filter(pk=pk).first()
    )
    if photo is None:
        raise Http404
    booking = photo.complaint.booking
    allowed = (
        account_service.has_admin_profile(request.user)
        or (account_service.has_customer_profile(request.user) and booking.customer.user_id == request.user.pk)
        or (account_service.has_contractor_profile(request.user) and booking.contractor_id is not None and booking.contractor.user_id == request.user.pk)
    )
    if not allowed:
        raise Http404
    response = FileResponse(photo.image.open("rb"), content_type="image/webp")
    response["Cache-Control"] = "private, no-store"
    response["X-Content-Type-Options"] = "nosniff"
    return response
