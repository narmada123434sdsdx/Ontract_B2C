from django.urls import path

from .routes import (
    admin_routes,
    availability_routes,
    cart_routes,
    contractor_routes,
    customer_routes,
    homepage_routes,
    payment_routes,
    contractor_management_routes,
    otp_routes,
    customer_profile_routes,
    reschedule_routes,
    notification_routes,
)


# =========================================================
# CUSTOMER API ROUTES
# =========================================================

urlpatterns = [
    path("session/", customer_routes.session_info),
    path("address/", customer_routes.save_address),
    path("register/", customer_routes.register),
    path("login/", customer_routes.sign_in),
    path("otp/verify/", otp_routes.otp_verify),
    path("otp/resend/", otp_routes.otp_resend),
    path("refresh/", customer_routes.refresh),
    path("logout/", customer_routes.sign_out),
    path("categories/", customer_routes.categories),
    path("services/", customer_routes.services),
    path("services/featured/", customer_routes.featured_services),
    path(
        "services/<int:pk>/slots/",
        availability_routes.available_slots,
    ),
    path("bookings/", customer_routes.bookings),
    path(
        "bookings/<int:pk>/cancel/",
        customer_routes.cancel,
    ),
    path(
        "bookings/<int:pk>/reschedule/",
        reschedule_routes.reschedule_booking,
        name="customer_booking_reschedule",
    ),
    path("bookings/cart/", cart_routes.checkout_cart),
    path("bookings/<int:pk>/complaint/", payment_routes.booking_complaint),
    path("bookings/<int:pk>/accept-correction/", payment_routes.accept_corrected_work),
    path("complaints/photos/<int:pk>/", payment_routes.complaint_photo),
    path("profile/", customer_profile_routes.customer_profile_details),
]


# =========================================================
# ADMIN API ROUTES
# =========================================================

urlpatterns += [
    path("admin/session/", admin_routes.admin_session),
    path("admin/login/", admin_routes.admin_sign_in),
    path("admin/refresh/", customer_routes.refresh),
    path("admin/logout/", customer_routes.sign_out),
    path("admin/admins/", admin_routes.admin_admins),
    path("admin/overview/", admin_routes.admin_overview),
    path("admin/complaints/", admin_routes.admin_complaints),
    path("admin/complaints/<int:pk>/action/", admin_routes.admin_complaint_action),

    # Booking management
    path("admin/bookings/", admin_routes.admin_bookings),
    path(
        "admin/bookings/<int:pk>/auto-assign/",
        admin_routes.admin_auto_assign,
    ),
    path(
        "admin/bookings/<int:pk>/auto-assignment/",
        admin_routes.admin_auto_assignment_status,
    ),
    path(
        "admin/bookings/<int:pk>/auto-assignment/stop/",
        admin_routes.admin_stop_auto_assign,
    ),
    path(
        "admin/bookings/<int:pk>/status/",
        admin_routes.admin_booking_status,
    ),
    path(
        "admin/bookings/<int:pk>/available-contractors/",
        availability_routes.available_contractors,
    ),
    path(
        "admin/bookings/<int:pk>/assign/",
        admin_routes.admin_assign,
    ),

    # Customer management
    path(
        "admin/customers/",
        admin_routes.admin_customers,
    ),

    # Service management
    path("admin/services/", admin_routes.admin_services),
    path(
        "admin/services/<int:pk>/",
        admin_routes.admin_service_update,
    ),

    # Category management
    path("admin/categories/", admin_routes.admin_categories),
    path(
        "admin/categories/<int:pk>/",
        admin_routes.admin_category_update,
    ),

    # Existing contractor routes
    path(
        "admin/contractors/",
        admin_routes.admin_contractors,
    ),
    path(
        "admin/contractors/<int:pk>/categories/",
        admin_routes.admin_contractor_categories,
    ),

    # Contractor applications
    path(
        "admin/contractor-applications/",
        admin_routes.admin_contractor_applications,
    ),
    path(
        "admin/contractor-applications/<int:pk>/review/",
        admin_routes.admin_review_contractor_application,
    ),

    # Finance management
    path(
        "admin/bookings/<int:pk>/settle-demo/",
        payment_routes.demo_settlement,
    ),
    path(
        "admin/bookings/<int:pk>/simulate-contractor-payout/",
        payment_routes.test_contractor_payout,
    ),
    path(
        "admin/finance/",
        admin_routes.admin_finance,
    ),
    path(
        "admin/contractors/<int:pk>/payouts/",
        payment_routes.admin_contractor_batch_payout,
    ),
    path("admin/route-onboarding/", admin_routes.admin_route_onboarding),
    path("admin/route-onboarding/<int:pk>/review/", admin_routes.admin_review_route_onboarding),
]


# =========================================================
# CONTRACTOR MANAGEMENT API ROUTES
# =========================================================

urlpatterns += [
    path(
        "admin/contractor-management/",
        contractor_management_routes.contractor_management,
    ),
    path(
        "admin/contractor-management/<int:pk>/",
        contractor_management_routes.contractor_management_detail,
    ),
    path(
        "admin/contractor-management/<int:pk>/status/",
        contractor_management_routes.contractor_management_status,
    ),
]


# =========================================================
# CONTRACTOR API ROUTES
# =========================================================

urlpatterns += [
    path(
        "contractor/session/",
        contractor_routes.contractor_session,
    ),
    path(
        "contractor/register/",
        contractor_routes.contractor_register,
    ),
    path(
        "contractor/login/",
        contractor_routes.contractor_login,
    ),
    path(
        "contractor/refresh/",
        customer_routes.refresh,
    ),
    path(
        "contractor/logout/",
        customer_routes.sign_out,
    ),
    path(
        "contractor/jobs/",
        contractor_routes.contractor_jobs,
    ),
    path(
        "contractor/finance/",
        contractor_routes.contractor_finance,
    ),
    path("contractor/profile/", contractor_routes.contractor_profile),
    path("contractor/bank-details/", contractor_routes.contractor_submit_bank_details),
    path(
        "contractor/jobs/<int:pk>/action/",
        contractor_routes.contractor_action,
    ),
]


# =========================================================
# PAYMENT RECOVERY API
# =========================================================

urlpatterns += [
    path(
        "bookings/<int:pk>/payment/status/",
        payment_routes.payment_status,
        name="customer_payment_status",
    ),
]


# =========================================================
# PAYMENT AND REVIEW API ROUTES
# =========================================================

urlpatterns += [
    # Razorpay order creation
    path(
        "bookings/<int:pk>/payment/order/",
        payment_routes.create_payment_order,
        name="create-payment-order",
    ),

    # Razorpay payment verification
    path(
        "bookings/<int:pk>/payment/verify/",
        payment_routes.verify_payment,
        name="verify-payment",
    ),

    # Razorpay server-to-server webhook
    path(
        "payments/webhooks/razorpay/",
        payment_routes.razorpay_webhook,
        name="razorpay-webhook",
    ),

    # Existing demo payment
    path(
        "bookings/<int:pk>/pay-demo/",
        payment_routes.demo_payment,
    ),

    # Existing customer review
    path(
        "bookings/<int:pk>/review/",
        payment_routes.review_booking,
    ),
]


# =========================================================
# HOMEPAGE BANNER API ROUTES
# =========================================================

urlpatterns += [
    path(
        "homepage/banners/",
        homepage_routes.customer_homepage_banners,
    ),
    path(
        "admin/homepage/banners/",
        homepage_routes.admin_homepage_banners,
    ),
    path(
        "admin/homepage/banners/<int:pk>/",
        homepage_routes.admin_homepage_banner_detail,
    ),
]


# ROLE-BASED NOTIFICATIONS AND CUSTOMER PUSH
urlpatterns += notification_routes.urlpatterns
