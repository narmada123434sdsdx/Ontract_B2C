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
