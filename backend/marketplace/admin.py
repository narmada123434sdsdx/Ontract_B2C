from django.contrib import admin
from .models import Category, Service, Booking, Customer, AdminProfile, Contractor
admin.site.site_header = "Ontract B2C Administration"
admin.site.site_title = "Ontract Admin"
@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ("name", "icon")
@admin.register(Service)
class ServiceAdmin(admin.ModelAdmin):
    list_display = ("name", "category", "price", "active")
    list_filter = ("category", "active")
    search_fields = ("name",)
@admin.register(Booking)
class BookingAdmin(admin.ModelAdmin):
    list_display = ("id", "customer", "service", "scheduled_date", "scheduled_time", "price", "status")
    list_filter = ("status", "scheduled_date")
    search_fields = ("customer__email", "service__name", "phone")
    readonly_fields = ("customer", "service", "price", "contractor", "status", "specifications", "commission_percent", "commission_amount", "provider_amount", "created_at", "scheduled_date", "scheduled_time", "address", "phone")
    def has_add_permission(self, request): return False
    def has_delete_permission(self, request, obj=None): return False


@admin.register(AdminProfile)
class AdminProfileAdmin(admin.ModelAdmin):
    list_display = ("user", "full_name", "email")
    readonly_fields = ("user", "full_name", "email")
    def has_add_permission(self, request): return False
    def has_delete_permission(self, request, obj=None): return False

@admin.register(Customer)
class CustomerAdmin(admin.ModelAdmin):
    list_display = ("user", "full_name", "email")
    readonly_fields = ("user", "full_name", "email")
    def has_add_permission(self, request): return False
    def has_delete_permission(self, request, obj=None): return False

@admin.register(Contractor)
class ContractorAdmin(admin.ModelAdmin):
    list_display = ("user", "category", "phone", "razorpay_account_status", "razorpay_admin_approved")
    readonly_fields = ("user", "category", "phone", "razorpay_account_id", "razorpay_account_status", "razorpay_admin_approved", "payout_bank_last4", "payout_bank_ifsc", "route_onboarding_key")
    def has_add_permission(self, request): return False
    def has_delete_permission(self, request, obj=None): return False
