from django.db import models

from .accounts import Contractor
from .bookings import Booking


class Payment(models.Model):
    booking = models.OneToOneField(Booking, on_delete=models.PROTECT, related_name="payment")
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    reference = models.UUIDField(unique=True, editable=False)
    mode = models.CharField(max_length=20, default="DEMO")
    created_at = models.DateTimeField(auto_now_add=True)


class ProviderSettlement(models.Model):
    booking = models.OneToOneField(Booking, on_delete=models.PROTECT, related_name="settlement")
    contractor = models.ForeignKey(Contractor, on_delete=models.PROTECT)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    commission = models.DecimalField(max_digits=10, decimal_places=2)
    mode = models.CharField(max_length=20, default="DEMO")
    created_at = models.DateTimeField(auto_now_add=True)
