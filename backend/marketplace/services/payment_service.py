from django.db import transaction

from .. import repositories
from ..models import Booking
from .service_errors import RecordNotFound, WorkflowError


def record_demo_payment(pk, customer):
    with transaction.atomic():
        booking = repositories.lock_customer_booking(pk, customer)
        if booking is None:
            raise RecordNotFound
        if repositories.payment_for_booking(booking):
            return booking
        if booking.status != Booking.Status.SERVICE_COMPLETED or not booking.contractor_id:
            raise WorkflowError("Payment is available after the provider completes the service.")
        repositories.create_payment(booking)
        booking.status = Booking.Status.PAID
        repositories.save_booking(booking, ["status"])
    return repositories.booking_with_payment_data(pk)


def record_demo_settlement(pk):
    with transaction.atomic():
        booking = repositories.lock_booking(pk)
        if booking is None:
            raise RecordNotFound
        if repositories.settlement_for_booking(booking):
            return booking
        payment = repositories.payment_for_booking(booking)
        if (
            booking.status != Booking.Status.PAID
            or not booking.contractor_id
            or payment is None
            or payment.amount != booking.price
        ):
            raise WorkflowError("A recorded customer payment is required before settlement.")
        repositories.create_settlement(booking)
        booking.status = Booking.Status.COMPLETED
        repositories.save_booking(booking, ["status"])
    return repositories.booking_with_payment_data(pk)


def submit_review(pk, customer, validated_data):
    with transaction.atomic():
        booking = repositories.lock_customer_booking(pk, customer)
        if booking is None:
            raise RecordNotFound
        if booking.status != Booking.Status.COMPLETED or not repositories.settlement_for_booking(booking):
            raise WorkflowError("Reviews are available after booking closure.")
        if repositories.review_for_booking(booking):
            raise WorkflowError("Review already submitted.", status_code=409)
        repositories.create_review(booking, validated_data)
    return repositories.booking_with_payment_data(pk)
