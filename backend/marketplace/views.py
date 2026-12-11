from django.contrib.auth import authenticate, login, logout, get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.conf import settings
from uuid import uuid4
from django.http import JsonResponse
from django.views.decorators.csrf import ensure_csrf_cookie, csrf_protect
from django.views.decorators.http import require_POST
from django.shortcuts import get_object_or_404
import json
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, BasePermission

class IsCustomer(BasePermission):
    def has_permission(self, request, view):
        u = request.user
        return u.is_authenticated and u.is_active and not u.is_staff and not hasattr(u, "contractor_profile") and hasattr(u, "customer_profile")
from rest_framework.response import Response
from .models import Category, Service, Booking, Contractor, Customer, AdminProfile, Payment, ProviderSettlement, BookingAssignment, Review
from .serializers import CategorySerializer, ServiceSerializer, BookingSerializer

def user_data(user):
    return {"id": user.pk, "username": user.username, "name": user.first_name or user.username} if user.is_authenticated else None

@ensure_csrf_cookie
def session_info(request):
    return JsonResponse({"user": user_data(request.user) if IsCustomer().has_permission(request, None) else None})

def body(request):
    try:
        data = json.loads(request.body)
        return data if isinstance(data, dict) else {}
    except (ValueError, UnicodeDecodeError):
        return {}

@require_POST
@csrf_protect
def register(request):
    data = body(request)
    username = str(data.get("email", "")).strip().lower()
    name = str(data.get("name", "")).strip()
    password = data.get("password")
    from django.core.validators import validate_email
    try:
        validate_email(username)
        if not name or len(name) > 150 or len(username) > 150 or not isinstance(password, str):
            raise ValidationError("Provide a valid name, email and password.")
        user = get_user_model()(username=username, email=username, first_name=name)
        validate_password(password, user)
        with transaction.atomic():
            user.set_password(password)
            user.save()
            Customer.objects.create(user=user, full_name=name, email=username)
    except ValidationError as e:
        return JsonResponse({"detail": " ".join(e.messages)}, status=400)
    except IntegrityError:
        return JsonResponse({"detail": "Email already registered."}, status=409)
    login(request, user)
    return JsonResponse({"user": user_data(user)}, status=201)

@require_POST
@csrf_protect
def sign_in(request):
    data = body(request)
    user = authenticate(request, username=str(data.get("email", "")).strip().lower(), password=data.get("password"))
    if user is None or user.is_staff or hasattr(user, "contractor_profile") or not hasattr(user, "customer_profile"):
        return JsonResponse({"detail": "Invalid email or password."}, status=401)
    login(request, user)
    return JsonResponse({"user": user_data(user)})

@require_POST
@csrf_protect
def sign_out(request):
    logout(request)
    return JsonResponse({"user": None})

@api_view(["GET"])
@permission_classes([AllowAny])
def categories(request):
    return Response(CategorySerializer(Category.objects.order_by("id"), many=True).data)

@api_view(["GET"])
@permission_classes([AllowAny])
def services(request):
    qs = Service.objects.filter(active=True).select_related("category").order_by("id")
    return Response(ServiceSerializer(qs, many=True).data)

@api_view(["GET", "POST"])
@permission_classes([IsCustomer])
def bookings(request):
    if request.method == "GET":
        qs = Booking.objects.filter(customer=request.user.customer_profile).select_related("service").order_by("-created_at")
        return Response(BookingSerializer(qs, many=True).data)
    serializer = BookingSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    serializer.save(customer=request.user.customer_profile)
    return Response(serializer.data, status=201)

@api_view(["POST"])
@permission_classes([IsCustomer])
def cancel(request, pk):
    with transaction.atomic():
        booking = get_object_or_404(Booking.objects.select_for_update(), pk=pk, customer=request.user.customer_profile)
        if booking.status != Booking.Status.PENDING:
            return Response({"detail": "Only pending bookings can be cancelled."}, status=400)
        booking.status = Booking.Status.CANCELLED
        booking.save(update_fields=["status"])
    return Response(BookingSerializer(booking).data)


# Custom administration API: the customer API remains separate.
from rest_framework.permissions import IsAdminUser

class IsMarketplaceAdmin(IsAdminUser):
    def has_permission(self, request, view):
        return super().has_permission(request, view) and request.user.is_active and hasattr(request.user, "admin_profile")
from rest_framework import serializers
from django.db.models import Count


@require_POST
@csrf_protect
def admin_sign_in(request):
    data = body(request)
    user = authenticate(request, username=str(data.get("username", "")).strip(), password=data.get("password"))
    if not user or not user.is_active or not user.is_staff or not hasattr(user, "admin_profile"):
        return JsonResponse({"detail": "Invalid administrator credentials."}, status=403)
    login(request, user)
    return JsonResponse({"user": user_data(user)})


@ensure_csrf_cookie
def admin_session(request):
    user = request.user
    return JsonResponse({"user": user_data(user) if IsMarketplaceAdmin().has_permission(request, None) else None})


class AdminServiceSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True)
    price = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=0)
    duration_minutes = serializers.IntegerField(min_value=1)
    commission_percent = serializers.DecimalField(max_digits=5, decimal_places=2, min_value=0, max_value=100, required=False)
    active = serializers.BooleanField(default=False)
    class Meta:
        model = Service
        fields = ["id", "category", "category_name", "name", "description", "specifications", "price", "commission_percent", "duration_minutes", "active"]


@api_view(["GET"])
@permission_classes([IsMarketplaceAdmin])
def admin_overview(request):
    qs = Booking.objects.all()
    counts = dict(qs.values_list("status").annotate(total=Count("id")))
    return Response({
        "bookings": qs.count(), "pending": counts.get("PENDING", 0),
        "confirmed": counts.get("CONFIRMED", 0), "completed": counts.get("COMPLETED", 0),
        "cancelled": counts.get("CANCELLED", 0), "assigned": counts.get("ASSIGNED", 0), "in_progress": counts.get("IN_PROGRESS", 0), "contractors": Contractor.objects.count(), "awaiting_payment": counts.get("SERVICE_COMPLETED", 0), "awaiting_settlement": counts.get("PAID", 0),
        "customers": Customer.objects.filter(user__is_staff=False, user__contractor_profile__isnull=True).count(),
        "services": Service.objects.filter(active=True).count(),
    })


@api_view(["GET"])
@permission_classes([IsMarketplaceAdmin])
def admin_bookings(request):
    rows = Booking.objects.select_related("customer__user", "service", "contractor__user").order_by("-created_at")
    return Response([{**BookingSerializer(b).data, "customer_name": str(b.customer),
                      "customer_email": b.customer.email, "contractor_id": b.contractor_id, "contractor_name": str(b.contractor) if b.contractor_id else None, "category_id": b.service.category_id} for b in rows])


@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_booking_status(request, pk):
    allowed = {"PENDING": {"CONFIRMED", "CANCELLED"}, "CONFIRMED": {"CANCELLED"}, "ASSIGNED": {"CANCELLED"}, "IN_PROGRESS": {"CANCELLED"}}
    with transaction.atomic():
        b = get_object_or_404(Booking.objects.select_for_update(), pk=pk)
        status = request.data.get("status")
        if not isinstance(status, str) or status not in allowed.get(b.status, set()):
            return Response({"detail": "Invalid booking status transition."}, status=400)
        b.status = status
        b.save(update_fields=["status"])
        if status == "CANCELLED":
            b.assignment_history.filter(status__in=["ASSIGNED","IN_PROGRESS"]).update(status="CANCELLED")
    return Response(BookingSerializer(b).data)


@api_view(["GET"])
@permission_classes([IsMarketplaceAdmin])
def admin_customers(request):
    qs = Customer.objects.filter(user__is_staff=False, user__contractor_profile__isnull=True).select_related("user").annotate(booking_count=Count("bookings")).order_by("-user__date_joined")
    return Response([{"id": u.pk, "name": str(u), "email": u.email,
                      "active": u.user.is_active, "booking_count": u.booking_count} for u in qs])


@api_view(["GET", "POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_services(request):
    if request.method == "GET":
        return Response(AdminServiceSerializer(Service.objects.select_related("category").order_by("id"), many=True).data)
    serializer = AdminServiceSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data, status=201)


@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_service_update(request, pk):
    serializer = AdminServiceSerializer(get_object_or_404(Service, pk=pk), data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data)


@api_view(["GET", "POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_categories(request):
    if request.method == "GET":
        return Response(CategorySerializer(Category.objects.order_by("id"), many=True).data)
    serializer = CategorySerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data, status=201)


@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_category_update(request, pk):
    serializer = CategorySerializer(get_object_or_404(Category, pk=pk), data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data)


class IsContractor(BasePermission):
    def has_permission(self, request, view):
        u = request.user
        return u.is_authenticated and u.is_active and not u.is_staff and hasattr(u, "contractor_profile")


class ContractorCreateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150)
    email = serializers.EmailField(max_length=150)
    password = serializers.CharField(write_only=True, trim_whitespace=False)
    phone = serializers.RegexField(r"^[0-9]{10}$")
    category = serializers.PrimaryKeyRelatedField(queryset=Category.objects.all())

    def validate(self, attrs):
        email = attrs["email"].lower()
        if get_user_model().objects.filter(username__iexact=email).exists():
            raise serializers.ValidationError("Email already registered.")
        user = get_user_model()(username=email, email=email, first_name=attrs["name"])
        try:
            validate_password(attrs["password"], user)
        except ValidationError as exc:
            raise serializers.ValidationError({"password": exc.messages})
        return attrs

    def create(self, attrs):
        with transaction.atomic():
            email = attrs["email"].lower()
            user = get_user_model().objects.create_user(username=email, email=email, first_name=attrs["name"], password=attrs["password"])
            return Contractor.objects.create(user=user, category=attrs["category"], phone=attrs["phone"])


def contractor_data(c):
    return {"id": c.pk, "name": str(c), "email": c.user.email, "phone": c.phone,
            "category_id": c.category_id, "category_name": c.category.name, "active": c.user.is_active}


@api_view(["GET", "POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_contractors(request):
    if request.method == "GET":
        return Response([contractor_data(c) for c in Contractor.objects.select_related("user", "category").order_by("id")])
    serializer = ContractorCreateSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        c = serializer.save()
    except IntegrityError:
        return Response({"detail": "Email already registered."}, status=409)
    return Response(contractor_data(c), status=201)


@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def admin_assign(request, pk):
    class AssignmentSerializer(serializers.Serializer):
        contractor_id = serializers.IntegerField(min_value=1, required=False)
    serializer = AssignmentSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    contractor_id = serializer.validated_data.get("contractor_id")
    with transaction.atomic():
        b = get_object_or_404(Booking.objects.select_for_update(), pk=pk)
        if b.status != Booking.Status.CONFIRMED:
            return Response({"detail": "Confirm the booking before assigning a contractor."}, status=400)
        eligible = Contractor.objects.filter(user__is_active=True, user__is_staff=False, category_id=b.service.category_id)
        if contractor_id is not None:
            c = get_object_or_404(eligible.select_for_update(of=("self",)), pk=contractor_id)
        else:
            # Basic category matching, not a calendar/availability guarantee.
            busy_ids = Booking.objects.filter(scheduled_date=b.scheduled_date, scheduled_time=b.scheduled_time, status__in=["ASSIGNED","IN_PROGRESS"], contractor__isnull=False).values_list("contractor_id", flat=True)
            c = eligible.exclude(pk__in=busy_ids).order_by("pk").first()
            if c is None:
                return Response({"detail": "No matching active contractor found."}, status=400)
            c = get_object_or_404(eligible.select_for_update(of=("self",)), pk=c.pk)
        if Booking.objects.filter(contractor=c, scheduled_date=b.scheduled_date, scheduled_time=b.scheduled_time,
                                  status__in=["ASSIGNED", "IN_PROGRESS"]).exists():
            return Response({"detail": "Contractor already has a booking at this start time. Select another contractor."}, status=409)
        b.contractor = c
        b.status = Booking.Status.ASSIGNED
        b.save(update_fields=["contractor", "status"])
        BookingAssignment.objects.create(booking=b, contractor=c)
    return Response(BookingSerializer(b).data)


@ensure_csrf_cookie
def contractor_session(request):
    u = request.user
    return JsonResponse({"user": user_data(u) if IsContractor().has_permission(request, None) else None})


@require_POST
@csrf_protect
def contractor_login(request):
    data = body(request)
    user = authenticate(request, username=str(data.get("email", "")).strip().lower(), password=data.get("password"))
    if user is None or user.is_staff or not hasattr(user, "contractor_profile"):
        return JsonResponse({"detail": "Invalid contractor credentials."}, status=403)
    login(request, user)
    return JsonResponse({"user": user_data(user)})


@api_view(["GET"])
@permission_classes([IsContractor])
def contractor_jobs(request):
    rows = Booking.objects.filter(contractor=request.user.contractor_profile).select_related("service", "customer__user").order_by("-created_at")
    return Response([{**BookingSerializer(b).data, "customer_name": str(b.customer)} for b in rows])


@api_view(["POST"])
@permission_classes([IsContractor])
def contractor_action(request, pk):
    with transaction.atomic():
        b = get_object_or_404(Booking.objects.select_for_update(), pk=pk, contractor=request.user.contractor_profile)
        action = request.data.get("action")
        if b.status == Booking.Status.ASSIGNED and action == "accept":
            b.status = Booking.Status.IN_PROGRESS
        elif b.status == Booking.Status.ASSIGNED and action == "reject":
            b.status = Booking.Status.CONFIRMED
            b.contractor = None
        elif b.status == Booking.Status.IN_PROGRESS and action == "complete":
            b.status = Booking.Status.SERVICE_COMPLETED
        else:
            return Response({"detail": "Invalid job action."}, status=400)
        b.save(update_fields=["status", "contractor"])
        b.assignment_history.filter(contractor=request.user.contractor_profile, status__in=["ASSIGNED","IN_PROGRESS"]).update(status={"accept":"IN_PROGRESS","reject":"REJECTED","complete":"SERVICE_COMPLETED"}[action])
    return Response(BookingSerializer(b).data)

@api_view(["POST"])
@permission_classes([IsCustomer])
def demo_payment(request, pk):
    if not settings.DEMO_PAYMENTS_ENABLED:
        return Response({"detail": "Demo payments are disabled."}, status=403)
    with transaction.atomic():
        b = get_object_or_404(Booking.objects.select_for_update(), pk=pk, customer=request.user.customer_profile)
        if hasattr(b, "payment"):
            return Response(BookingSerializer(b).data)
        if b.status != Booking.Status.SERVICE_COMPLETED or not b.contractor_id:
            return Response({"detail": "Payment is available after the provider completes the service."}, status=400)
        Payment.objects.create(booking=b, amount=b.price, reference=uuid4())
        b.status = Booking.Status.PAID
        b.save(update_fields=["status"])
    return Response(BookingSerializer(Booking.objects.get(pk=pk)).data)


@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def demo_settlement(request, pk):
    if not settings.DEMO_PAYMENTS_ENABLED:
        return Response({"detail": "Demo settlements are disabled."}, status=403)
    with transaction.atomic():
        b = get_object_or_404(Booking.objects.select_for_update(), pk=pk)
        if hasattr(b, "settlement"):
            return Response(BookingSerializer(b).data)
        if b.status != Booking.Status.PAID or not b.contractor_id or not hasattr(b, "payment") or b.payment.amount != b.price:
            return Response({"detail": "A recorded customer payment is required before settlement."}, status=400)
        ProviderSettlement.objects.create(booking=b, contractor_id=b.contractor_id,
            amount=b.provider_amount, commission=b.commission_amount)
        b.status = Booking.Status.COMPLETED
        b.save(update_fields=["status"])
    return Response(BookingSerializer(Booking.objects.get(pk=pk)).data)


@api_view(["POST"])
@permission_classes([IsCustomer])
def review_booking(request, pk):
    class ReviewInput(serializers.Serializer):
        rating = serializers.IntegerField(min_value=1, max_value=5)
        comment = serializers.CharField(max_length=500, required=False, allow_blank=True)
    serializer = ReviewInput(data=request.data)
    serializer.is_valid(raise_exception=True)
    with transaction.atomic():
        b = get_object_or_404(Booking.objects.select_for_update(), pk=pk, customer=request.user.customer_profile)
        if b.status != Booking.Status.COMPLETED or not hasattr(b, "settlement"):
            return Response({"detail": "Reviews are available after booking closure."}, status=400)
        if hasattr(b, "review"):
            return Response({"detail": "Review already submitted."}, status=409)
        Review.objects.create(booking=b, **serializer.validated_data)
    return Response(BookingSerializer(Booking.objects.get(pk=pk)).data, status=201)


@api_view(["GET"])
@permission_classes([IsMarketplaceAdmin])
def admin_finance(request):
    rows = Booking.objects.filter(payment__isnull=False).select_related("customer", "contractor__user", "payment", "settlement").order_by("-payment__created_at")
    return Response([{"id": b.id, "customer_name": str(b.customer), "contractor_name": str(b.contractor),
        "amount": b.price, "commission": b.commission_amount, "provider_amount": b.provider_amount,
        "reference": str(b.payment.reference), "settlement_status": "DEMO_SETTLED" if hasattr(b,"settlement") else "PENDING"} for b in rows])
