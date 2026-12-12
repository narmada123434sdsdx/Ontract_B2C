from ..repositories import admin_repository


def overview():
    return admin_repository.overview()


def bookings():
    return admin_repository.list_bookings()


def customers():
    return admin_repository.list_customers()


def contractors():
    return admin_repository.list_contractors()


def finance():
    return admin_repository.finance_bookings()


def booking_has_settlement(booking):
    return admin_repository.booking_has_settlement(booking)

# Admin-facing operations backed by shared domain services.
from .account_service import authenticate_admin, create_admin
from .booking_service import set_admin_booking_status
from .contractor_service import contractor_applications, review_contractor_application, assign_booking
