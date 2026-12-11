from django.urls import path
from . import views
urlpatterns = [path("session/", views.session_info), path("register/", views.register), path("login/", views.sign_in), path("logout/", views.sign_out), path("categories/", views.categories), path("services/", views.services), path("bookings/", views.bookings), path("bookings/<int:pk>/cancel/", views.cancel)]

urlpatterns += [
    path("admin/session/", views.admin_session),
    path("admin/login/", views.admin_sign_in),
    path("admin/overview/", views.admin_overview),
    path("admin/bookings/", views.admin_bookings),
    path("admin/bookings/<int:pk>/status/", views.admin_booking_status),
    path("admin/customers/", views.admin_customers),
    path("admin/services/", views.admin_services),
    path("admin/services/<int:pk>/", views.admin_service_update),
    path("admin/categories/", views.admin_categories),
    path("admin/categories/<int:pk>/", views.admin_category_update),
]

urlpatterns += [
    path("admin/contractors/", views.admin_contractors),
    path("admin/bookings/<int:pk>/assign/", views.admin_assign),
    path("contractor/session/", views.contractor_session),
    path("contractor/login/", views.contractor_login),
    path("contractor/jobs/", views.contractor_jobs),
    path("contractor/jobs/<int:pk>/action/", views.contractor_action),
]

urlpatterns += [
    path("bookings/<int:pk>/pay-demo/", views.demo_payment),
    path("bookings/<int:pk>/review/", views.review_booking),
    path("admin/bookings/<int:pk>/settle-demo/", views.demo_settlement),
    path("admin/finance/", views.admin_finance),
]
