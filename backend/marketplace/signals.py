from django.conf import settings
from django.db.models.signals import post_save
from django.dispatch import receiver

from .models import AdminProfile, Customer


# Keep admin/customer details aligned with Django authentication records.
@receiver(post_save, sender=settings.AUTH_USER_MODEL)
def sync_user_profiles(sender, instance, raw=False, **kwargs):
    if raw:
        return
    details = {"full_name": instance.first_name or instance.username, "email": instance.email}
    if instance.is_staff:
        AdminProfile.objects.update_or_create(user=instance, defaults=details)
    else:
        AdminProfile.objects.filter(user=instance).delete()
    Customer.objects.filter(user=instance).update(**details)
