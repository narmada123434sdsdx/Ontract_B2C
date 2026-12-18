from datetime import time, timedelta
from decimal import Decimal
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from .models import (
    Booking,
    BookingOrder,
    Category,
    Contractor,
    Customer,
    Service,
)

from .services import (
    availability_service as availability,
    booking_service,
    cart_service,
    contractor_service,
)

from .services.service_errors import WorkflowError


class AvailabilityTests(TestCase):

    def setUp(self):
        User = get_user_model()

        customer_user = User.objects.create_user(
            username="slot-customer"
        )

        self.customer = Customer.objects.create(
            user=customer_user
        )

        self.category = Category.objects.create(
            name="Electrician",
            icon="E",
        )

        self.other = Category.objects.create(
            name="Cleaning",
            icon="C",
        )

        self.electric = Service.objects.create(
            category=self.category,
            name="Repair",
            price=Decimal("299"),
            commission_percent=Decimal("10.18"),
            duration_minutes=60,
        )

        self.cleaning = Service.objects.create(
            category=self.other,
            name="Clean",
            price=Decimal("1499"),
            duration_minutes=180,
        )

        self.second = Service.objects.create(
            category=self.category,
            name="Fan installation",
            price=Decimal("99"),
            duration_minutes=30,
        )

        self.electrician = Contractor.objects.create(
            user=User.objects.create_user(
                username="electrician"
            ),
            category=self.category,
            phone="1234567890",
        )

        self.cleaner = Contractor.objects.create(
            user=User.objects.create_user(
                username="cleaner"
            ),
            category=self.other,
            phone="1234567890",
        )

        self.day = (
            timezone.localdate()
            + timedelta(days=2)
        )

    def booking(self, service, start):
        return booking_service.create_booking({
            "customer": self.customer,
            "service": service,
            "address": "123 test house",
            "phone": "1234567890",
            "scheduled_date": self.day,
            "scheduled_time": start,
        })

    def cart(
        self,
        second_service,
        first_start=time(10),
        second_start=time(11),
    ):
        return {
            "request_id": uuid4(),
            "address": "123 test house",
            "phone": "1234567890",
            "items": [
                {
                    "service": service.pk,
                    "scheduled_date": self.day,
                    "scheduled_time": start,
                    "expected_price": service.price,
                }
                for service, start in [
                    (self.electric, first_start),
                    (second_service, second_start),
                ]
            ],
        }

    # =====================================================
    # HOURLY SLOT AVAILABILITY
    # =====================================================

    def test_hourly_slots_and_overlap(self):
        booking = self.booking(
            self.electric,
            time(10),
        )

        booking_service.set_admin_booking_status(
            booking.pk,
            "CONFIRMED",
        )

        contractor_service.assign_booking(
            booking.pk,
            self.electrician.pk,
        )

        slots = {
            slot["time"]: slot["available"]
            for slot in availability.service_slots(
                self.electric,
                self.day,
            )
        }

        self.assertEqual(
            list(slots),
            [
                f"{hour:02d}:00"
                for hour in range(9, 19)
            ],
        )

        self.assertFalse(slots["10:00"])
        self.assertNotIn("10:30", slots)
        self.assertTrue(slots["11:00"])

    def test_non_hourly_slot_is_rejected(self):
        with self.assertRaises(WorkflowError):
            availability.validate_slot(
                self.day,
                time(10, 30),
                60,
            )

    # =====================================================
    # CONTRACTOR ASSIGNMENT VALIDATION
    # =====================================================

    def test_admin_rechecks_duration_and_category(self):
        self.electric.duration_minutes = 90

        self.electric.save(
            update_fields=["duration_minutes"]
        )

        first = self.booking(
            self.electric,
            time(10),
        )

        second = self.booking(
            self.second,
            time(11),
        )

        for booking in (first, second):
            booking_service.set_admin_booking_status(
                booking.pk,
                "CONFIRMED",
            )

        contractor_service.assign_booking(
            first.pk,
            self.electrician.pk,
        )

        # First booking: 10:00 AM to 11:30 AM.
        # Second booking: 11:00 AM to 11:30 AM.
        # The same contractor cannot perform both.

        with self.assertRaises(WorkflowError):
            contractor_service.assign_booking(
                second.pk,
                self.electrician.pk,
            )

        # Cleaner does not match electrician category.

        with self.assertRaises(WorkflowError):
            contractor_service.assign_booking(
                second.pk,
                self.cleaner.pk,
            )

        second.refresh_from_db()

        self.assertEqual(
            second.status,
            Booking.Status.CONFIRMED,
        )

    # =====================================================
    # CART CHECKOUT AND IDEMPOTENCY
    # =====================================================

    def test_cart_with_matching_categories_and_retry(self):
        data = self.cart(
            self.cleaning,
            time(10),
            time(11),
        )

        order, rows, created = cart_service.checkout(
            self.customer,
            data,
        )

        self.assertTrue(created)
        self.assertEqual(len(rows), 2)

        self.assertTrue(
            all(
                booking.order_id == order.pk
                for booking in rows
            )
        )

        self.assertEqual(
            rows[0].commission_amount,
            Decimal("30.44"),
        )

        self.assertEqual(
            rows[0].booked_duration_minutes,
            60,
        )

        retry, _, created = cart_service.checkout(
            self.customer,
            data,
        )

        self.assertFalse(created)
        self.assertEqual(order.pk, retry.pk)
        self.assertEqual(Booking.objects.count(), 2)

    # =====================================================
    # CART OVERLAP AND ATOMICITY
    # =====================================================

    def test_cart_rejects_overlapping_services(self):
        data = self.cart(
            self.cleaning,
            time(10),
            time(10),
        )

        with self.assertRaises(WorkflowError):
            cart_service.checkout(
                self.customer,
                data,
            )

        self.assertFalse(
            BookingOrder.objects.exists()
        )

        self.assertFalse(
            Booking.objects.exists()
        )

    def test_cart_atomic_when_same_category_has_no_capacity(self):

        existing = self.booking(
            self.electric,
            time(11),
        )

        booking_service.set_admin_booking_status(
            existing.pk,
            "CONFIRMED",
        )

        contractor_service.assign_booking(
            existing.pk,
            self.electrician.pk,
        )

        initial_booking_count = Booking.objects.count()
        initial_order_count = BookingOrder.objects.count()

        data = self.cart(
            self.second,
            time(10),
            time(11),
        )

        with self.assertRaises(WorkflowError) as error:

            cart_service.checkout(
                self.customer,
                data,
            )

        self.assertEqual(
            error.exception.status_code,
            409,
        )

        # Failed checkout must not create a new order.

        self.assertEqual(
            BookingOrder.objects.count(),
            initial_order_count,
        )

        # The failed checkout request must not exist.

        self.assertFalse(
            BookingOrder.objects.filter(
                customer=self.customer,
                request_id=data["request_id"],
            ).exists()
        )

        # Failed checkout must not create any bookings.

        self.assertEqual(
            Booking.objects.count(),
            initial_booking_count,
        )

        # Existing booking must remain unaffected.

        existing.refresh_from_db()

        self.assertEqual(
            existing.status,
            Booking.Status.ASSIGNED,
        )

        self.assertEqual(
            existing.contractor_id,
            self.electrician.pk,
        )
    # =====================================================
    # DISABLED AND REJECTED CONTRACTORS
    # =====================================================

    def test_disabled_and_rejected_contractors(self):
        booking = self.booking(
            self.electric,
            time(10),
        )

        booking_service.set_admin_booking_status(
            booking.pk,
            "CONFIRMED",
        )

        contractor_service.assign_booking(
            booking.pk,
            self.electrician.pk,
        )

        contractor_service.perform_job_action(
            booking.pk,
            self.electrician,
            "reject",
        )

        booking.refresh_from_db()

        self.assertEqual(
            availability.booking_candidates(booking),
            [],
        )

        self.electrician.user.is_active = False

        self.electrician.user.save(
            update_fields=["is_active"]
        )

        self.assertFalse(
            any(
                slot["available"]
                for slot in availability.service_slots(
                    self.electric,
                    self.day,
                )
            )
        )

    # =====================================================
    # BUSINESS OPERATING HOURS
    # =====================================================

    def test_service_must_finish_inside_hours(self):
        with self.assertRaises(WorkflowError):
            availability.validate_slot(
                self.day,
                time(18),
                180,
            )