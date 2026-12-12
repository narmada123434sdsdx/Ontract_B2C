from django.db import transaction

from ..repositories import booking_repository, payment_repository
from ..models import Booking
from .service_errors import RecordNotFound, WorkflowError


def record_demo_payment(pk, customer):
    with transaction.atomic():
        booking = booking_repository.lock_customer_booking(pk, customer)
        if booking is None:
            raise RecordNotFound
        if payment_repository.payment_for_booking(booking):
            return booking
        if booking.status != Booking.Status.SERVICE_COMPLETED or not booking.contractor_id:
            raise WorkflowError("Payment is available after the provider completes the service.")
        payment_repository.create_payment(booking)
        booking.status = Booking.Status.PAID
        booking_repository.save_booking(booking, ["status"])
    return payment_repository.booking_with_payment_data(pk)


def record_demo_settlement(pk):
    with transaction.atomic():
        booking = booking_repository.lock_booking(pk)
        if booking is None:
            raise RecordNotFound
        if payment_repository.settlement_for_booking(booking):
            return booking
        payment = payment_repository.payment_for_booking(booking)
        if (
            booking.status != Booking.Status.PAID
            or not booking.contractor_id
            or payment is None
            or payment.amount != booking.price
        ):
            raise WorkflowError("A recorded customer payment is required before settlement.")
        if not payment_repository.review_for_booking(booking):
            raise WorkflowError("Customer rating is required before closure.")
        payment_repository.create_settlement(booking)
        booking.status = Booking.Status.COMPLETED
        booking_repository.save_booking(booking, ["status"])
    return payment_repository.booking_with_payment_data(pk)


def submit_review(pk, customer, validated_data):
    with transaction.atomic():
        booking = booking_repository.lock_customer_booking(pk, customer)
        if booking is None:
            raise RecordNotFound
        if booking.status not in (Booking.Status.PAID, Booking.Status.COMPLETED) or not payment_repository.payment_for_booking(booking):
            raise WorkflowError("Reviews are available after payment.")
        if payment_repository.review_for_booking(booking):
            raise WorkflowError("Review already submitted.", status_code=409)
        payment_repository.create_review(booking, validated_data)
    return payment_repository.booking_with_payment_data(pk)
