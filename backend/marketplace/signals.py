from django.conf import settings
from django.apps import apps
from django.db.models.signals import post_delete, post_save
from django.db import connection
from django.dispatch import receiver

from .models import AdminProfile, Contractor, ContractorApplication, Customer
from .realtime import publish_portal_data_change


def _set_role(user_id, role):
    with connection.cursor() as cursor:
        cursor.execute(
            "UPDATE auth_user SET role = %s WHERE id = %s",
            [role, user_id],
        )


# Keep admin/customer details aligned with Django authentication records.
@receiver(post_save, sender=settings.AUTH_USER_MODEL)
def sync_user_profiles(sender, instance, raw=False, **kwargs):
    if raw:
        return
    details = {"full_name": instance.first_name or instance.username, "email": instance.email}
    if instance.is_staff:
        _set_role(instance.pk, "admin")
        AdminProfile.objects.update_or_create(user=instance, defaults=details)
    else:
        AdminProfile.objects.filter(user=instance).delete()
        if (
            Contractor.objects.filter(user=instance).exists()
            or ContractorApplication.objects.filter(user=instance).exists()
        ):
            _set_role(instance.pk, "contractor")
        else:
            _set_role(instance.pk, "customer")
    Customer.objects.filter(user=instance).update(**details)


@receiver(post_save, sender=Customer)
def mark_customer_role(sender, instance, raw=False, **kwargs):
    if not raw:
        _set_role(instance.user_id, "customer")


@receiver(post_save, sender=Contractor)
def mark_contractor_role(sender, instance, raw=False, **kwargs):
    if not raw:
        _set_role(instance.user_id, "contractor")


@receiver(post_save, sender=ContractorApplication)
def mark_contractor_applicant_role(sender, instance, raw=False, **kwargs):
    if not raw:
        _set_role(instance.user_id, "contractor")


def publish_model_change(sender, instance, raw=False, **kwargs):
    if not raw:
        publish_portal_data_change(sender._meta.label_lower)


def publish_model_delete(sender, instance, **kwargs):
    publish_portal_data_change(sender._meta.label_lower)


# Capture ORM writes made by API services and background workers. High-frequency
# internals are excluded; successful API write requests are also covered by the
# middleware for queryset updates that bypass model signals.
_REALTIME_EXCLUDED_MODELS = {
    "AutoAssignmentWorkerHeartbeat",
    "JWTSession",
    "LoginOTPChallenge",
    "ProfileEmailOTPChallenge",
    "CustomerPushSubscription",
    "OutboxEvent",
    "PaymentWebhookEvent",
}
for model in apps.get_app_config("marketplace").get_models():
    if model.__name__ in _REALTIME_EXCLUDED_MODELS:
        continue
    post_save.connect(
        publish_model_change,
        sender=model,
        dispatch_uid=f"portal_realtime_save_{model._meta.label_lower}",
    )
    post_delete.connect(
        publish_model_delete,
        sender=model,
        dispatch_uid=f"portal_realtime_delete_{model._meta.label_lower}",
    )

post_save.connect(
    publish_model_change,
    sender=apps.get_model(settings.AUTH_USER_MODEL),
    dispatch_uid="portal_realtime_save_auth_user",
)
post_delete.connect(
    publish_model_delete,
    sender=apps.get_model(settings.AUTH_USER_MODEL),
    dispatch_uid="portal_realtime_delete_auth_user",
)
