"""Customer-facing business operations; shared domain rules remain centralized."""
from .account_service import register_customer, authenticate_customer
from .booking_service import create_booking, cancel_booking, validate_booking
from .catalog_service import list_categories, list_active_services

from ..repositories.customer_repository import customer_profile, customer_bookings
