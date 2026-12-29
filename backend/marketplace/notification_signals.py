"""Creation alerts on ORM write paths that do not send booking email.

Register from MarketplaceConfig.ready(). The status-transition alerts are
instead connected to the existing transactional email service so raw-SQL job
updates are not missed or counted twice.
"""
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver

from .models import Booking, BookingComplaint, ContractorApplication, Payment, ProviderSettlement
from .services import notification_service as notify


@receiver(post_save, sender=Booking, dispatch_uid="portal_notice_new_booking")
def new_booking(sender, instance, created=False, raw=False, **kwargs):
    if created and not raw:
        notify.notify_admin("New customer booking",
                            f"Booking {instance.booking_reference} was requested.",
                            booking_id=instance.pk)


@receiver(post_save, sender=ContractorApplication, dispatch_uid="portal_notice_new_application")
def new_application(sender, instance, created=False, raw=False, **kwargs):
    if created and not raw:
        notify.notify_admin("New contractor registration",
                            "A new contractor application is awaiting review.",
                            section="Applications")


@receiver(post_save, sender=BookingComplaint, dispatch_uid="portal_notice_new_complaint")
def new_complaint(sender, instance, created=False, raw=False, **kwargs):
    if created and not raw:
        notify.notify_admin("Customer complaint",
                            f"Booking {instance.booking.booking_reference} has a new complaint.",
                            section="Complaints", booking_id=instance.booking_id)


@receiver(post_save, sender=Payment, dispatch_uid="portal_notice_payment")
def payment_recorded(sender, instance, created=False, raw=False, **kwargs):
    if created and not raw:
        booking = instance.booking
        notify.notify_admin("Payment recorded",
                            f"A payment record was created for booking {booking.booking_reference}.",
                            section="Finance", booking_id=booking.pk)
        if booking.contractor_id:
            notify.notify_contractor(booking.contractor.user_id, "Payment recorded",
                                     f"Check the payment record for booking {booking.booking_reference}.",
                                     section="FINANCE", booking_id=booking.pk)


@receiver(pre_save, sender=ProviderSettlement, dispatch_uid="portal_notice_settlement_before")
def settlement_before(sender, instance, raw=False, update_fields=None, **kwargs):
    instance._portal_previous_transfer = None
    if not raw and instance.pk and (update_fields is None or "transfer_status" in update_fields):
        instance._portal_previous_transfer = sender.objects.filter(pk=instance.pk).values_list(
            "transfer_status", flat=True,
        ).first()


@receiver(post_save, sender=ProviderSettlement, dispatch_uid="portal_notice_settlement")
def settlement_changed(sender, instance, created=False, raw=False, update_fields=None, **kwargs):
    if raw:
        return
    previous = getattr(instance, "_portal_previous_transfer", None)
    if not created and (
        (update_fields is not None and "transfer_status" not in update_fields)
        or previous is None or previous == instance.transfer_status
    ):
        return
    notify.notify_contractor(
        instance.contractor.user_id,
        "Settlement update",
        f"Settlement status for booking {instance.booking.booking_reference}: {instance.transfer_status}.",
        section="FINANCE", booking_id=instance.booking_id,
    )
