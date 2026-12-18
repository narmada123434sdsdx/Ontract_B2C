from django.urls import path

from .routes import (
    admin_routes,
    contractor_routes,
    customer_routes,
    payment_routes,
    availability_routes,
    cart_routes,
)


# ==========================================
# CUSTOMER ROUTES
# ==========================================

urlpatterns = [
    path("session/", customer_routes.session_info),
    path("register/", customer_routes.register),
    path("login/", customer_routes.sign_in),
    path("refresh/", customer_routes.refresh),
    path("logout/", customer_routes.sign_out),

    path("categories/", customer_routes.categories),
    path("services/", customer_routes.services),

    path("bookings/", customer_routes.bookings),
    path(
        "bookings/<int:pk>/cancel/",
        customer_routes.cancel
    ),

    # Available service time slots
    path(
        "services/<int:pk>/slots/",
        availability_routes.available_slots
    ),

    # Multiple service cart checkout
    path(
        "bookings/cart/",
        cart_routes.checkout_cart
    ),
]


# ==========================================
# ADMIN ROUTES
# ==========================================

urlpatterns += [
    path("admin/session/", admin_routes.admin_session),
    path("admin/login/", admin_routes.admin_sign_in),
    path("admin/refresh/", customer_routes.refresh),
    path("admin/logout/", customer_routes.sign_out),

    path("admin/admins/", admin_routes.admin_admins),
    path("admin/overview/", admin_routes.admin_overview),

    # Booking management
    path("admin/bookings/", admin_routes.admin_bookings),

    path(
        "admin/bookings/<int:pk>/status/",
        admin_routes.admin_booking_status
    ),

    # Available contractors
    path(
        "admin/bookings/<int:pk>/available-contractors/",
        availability_routes.available_contractors
    ),

    # Contractor assignment
    path(
        "admin/bookings/<int:pk>/assign/",
        admin_routes.admin_assign
    ),

    # Customer management
    path("admin/customers/", admin_routes.admin_customers),

    # Service management
    path("admin/services/", admin_routes.admin_services),

    path(
        "admin/services/<int:pk>/",
        admin_routes.admin_service_update
    ),

    # Category management
    path("admin/categories/", admin_routes.admin_categories),

    path(
        "admin/categories/<int:pk>/",
        admin_routes.admin_category_update
    ),

    # Contractor management
    path("admin/contractors/", admin_routes.admin_contractors),

    path(
        "admin/contractor-applications/",
        admin_routes.admin_contractor_applications
    ),

    path(
        "admin/contractor-applications/<int:pk>/review/",
        admin_routes.admin_review_contractor_application
    ),

    # Settlement and finance
    path(
        "admin/bookings/<int:pk>/settle-demo/",
        payment_routes.demo_settlement
    ),

    path("admin/finance/", admin_routes.admin_finance),
]


# ==========================================
# CONTRACTOR ROUTES
# ==========================================

urlpatterns += [
    path(
        "contractor/session/",
        contractor_routes.contractor_session
    ),

    path(
        "contractor/register/",
        contractor_routes.contractor_register
    ),

    path(
        "contractor/login/",
        contractor_routes.contractor_login
    ),

    path("contractor/refresh/", customer_routes.refresh),
    path("contractor/logout/", customer_routes.sign_out),

    path(
        "contractor/jobs/",
        contractor_routes.contractor_jobs
    ),

    path(
        "contractor/jobs/<int:pk>/action/",
        contractor_routes.contractor_action
    ),
]


# ==========================================
# CUSTOMER PAYMENT AND REVIEW ROUTES
# ==========================================

urlpatterns += [
    path(
        "bookings/<int:pk>/pay-demo/",
        payment_routes.demo_payment
    ),

    path(
        "bookings/<int:pk>/review/",
        payment_routes.review_booking
    ),

    path(
    "admin/contractors/<int:pk>/categories/",
    admin_routes.admin_contractor_categories,
    ),
]