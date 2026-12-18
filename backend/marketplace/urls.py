
from django.urls import path

from .routes import (
    admin_routes,
    contractor_routes,
    customer_routes,
    payment_routes,
    homepage_routes,
)


# =========================================================
# CUSTOMER API ROUTES
# =========================================================

urlpatterns = [

    path("session/", customer_routes.session_info),
    path("register/", customer_routes.register),
    path("login/", customer_routes.sign_in),
    path("refresh/", customer_routes.refresh),
    path("logout/", customer_routes.sign_out),

    path("categories/", customer_routes.categories),
    path("services/", customer_routes.services),

    path(
        "services/featured/",
        customer_routes.featured_services,
    ),

    path("bookings/", customer_routes.bookings),

    path(
        "bookings/<int:pk>/cancel/",
        customer_routes.cancel,
    ),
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
    path("admin/bookings/", admin_routes.admin_bookings),

    path(
        "admin/bookings/<int:pk>/status/",
        admin_routes.admin_booking_status,
    ),

    path("admin/customers/", admin_routes.admin_customers),

    path("admin/services/", admin_routes.admin_services),

    path(
        "admin/services/<int:pk>/",
        admin_routes.admin_service_update,
    ),

    path(
        "admin/categories/",
        admin_routes.admin_categories,
    ),

    path(
        "admin/categories/<int:pk>/",
        admin_routes.admin_category_update,
    ),

    path(
        "admin/contractors/",
        admin_routes.admin_contractors,
    ),

    path(
        "admin/contractor-applications/",
        admin_routes.admin_contractor_applications,
    ),

    path(
        "admin/contractor-applications/<int:pk>/review/",
        admin_routes.admin_review_contractor_application,
    ),

    path(
        "admin/bookings/<int:pk>/assign/",
        admin_routes.admin_assign,
    ),

    path(
        "admin/bookings/<int:pk>/settle-demo/",
        payment_routes.demo_settlement,
    ),

    path(
        "admin/finance/",
        admin_routes.admin_finance,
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
        "contractor/jobs/<int:pk>/action/",
        contractor_routes.contractor_action,
    ),
]


# =========================================================
# PAYMENT AND REVIEW API ROUTES
# =========================================================

urlpatterns += [

    path(
        "bookings/<int:pk>/pay-demo/",
        payment_routes.demo_payment,
    ),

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