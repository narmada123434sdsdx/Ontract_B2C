from django.conf import settings
from django.db import models

from .catalog import Category


class AdminProfile(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, primary_key=True, on_delete=models.PROTECT, related_name="admin_profile")
    full_name = models.CharField(max_length=150, blank=True)
    email = models.EmailField(blank=True)
    class Meta:
        db_table = "marketplace_admin"
    def __str__(self): return self.full_name or self.user.username

class Customer(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, primary_key=True, on_delete=models.PROTECT, related_name="customer_profile")
    full_name = models.CharField(max_length=150, blank=True)
    email = models.EmailField(blank=True)
    def __str__(self): return self.full_name or self.user.username

class Contractor(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="contractor_profile")
    category = models.ForeignKey(Category, on_delete=models.PROTECT)
    phone = models.CharField(max_length=15)
    def __str__(self): return self.user.first_name or self.user.username
