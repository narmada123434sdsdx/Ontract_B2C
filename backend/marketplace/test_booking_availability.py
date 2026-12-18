from datetime import time, timedelta
from decimal import Decimal
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from .models import Booking, BookingOrder, Category, Contractor, Customer, Service
from .services import availability_service as availability, booking_service, cart_service, contractor_service
from .services.service_errors import WorkflowError


class AvailabilityTests(TestCase):
    def setUp(self):
        User = get_user_model()
        customer_user = User.objects.create_user(username="slot-customer")
        self.customer = Customer.objects.create(user=customer_user)
        self.category = Category.objects.create(name="Electrician", icon="E")
        self.other = Category.objects.create(name="Cleaning", icon="C")
        self.electric = Service.objects.create(category=self.category, name="Repair", price=Decimal("299"), commission_percent=Decimal("10.18"), duration_minutes=60)
        self.cleaning = Service.objects.create(category=self.other, name="Clean", price=Decimal("1499"), duration_minutes=180)
        self.second = Service.objects.create(category=self.category, name="Fan installation", price=Decimal("99"), duration_minutes=30)
        self.electrician = Contractor.objects.create(user=User.objects.create_user(username="electrician"), category=self.category, phone="1234567890")
        self.cleaner = Contractor.objects.create(user=User.objects.create_user(username="cleaner"), category=self.other, phone="1234567890")
        self.day = timezone.localdate()+timedelta(days=2)

    def booking(self, service, start):
        return booking_service.create_booking({
            "customer": self.customer, "service": service, "address":"123 test house", "phone":"1234567890",
            "scheduled_date":self.day,"scheduled_time":start,
        })

    def cart(self, second_service, first_start=time(10), second_start=time(11)):
        return {
            "request_id":uuid4(), "address":"123 test house", "phone":"1234567890",
            "items":[
                {"service": s.pk,"scheduled_date":self.day,"scheduled_time":start,"expected_price":s.price}
                for s,start in [(self.electric, first_start),(second_service, second_start)]
            ],
        }

    def test_15_minute_slots_and_overlap(self):
        booking = self.booking(self.electric, time(10))
        booking_service.set_admin_booking_status(booking.pk, "CONFIRMED")
        contractor_service.assign_booking(booking.pk, self.electrician.pk)
        slots = {slot["time"]:slot["available"] for slot in availability.service_slots(self.electric,self.day)}
        self.assertFalse(slots["10:00"])
        self.assertFalse(slots["10:30"])
        self.assertTrue(slots["11:00"])

    def test_admin_rechecks_duration_and_category(self):
        first = self.booking(self.electric,time(10))
        second = self.booking(self.second,time(10,30))
        for b in (first, second):
            booking_service.set_admin_booking_status(b.pk,"CONFIRMED")
        contractor_service.assign_booking(first.pk,self.electrician.pk)
        with self.assertRaises(WorkflowError):
            contractor_service.assign_booking(second.pk,self.electrician.pk)
        with self.assertRaises(WorkflowError):
            contractor_service.assign_booking(second.pk,self.cleaner.pk)
        second.refresh_from_db()
        self.assertEqual(second.status,Booking.Status.CONFIRMED)

    def test_cart_with_matching_categories_and_retry(self):
        data = self.cart(self.cleaning, time(10), time(10))
        order, rows, created = cart_service.checkout(self.customer,data)
        self.assertTrue(created)
        self.assertEqual(len(rows),2)
        self.assertTrue(all(b.order_id == order.pk for b in rows))
        self.assertEqual(rows[0].commission_amount,Decimal("30.44"))
        self.assertEqual(rows[0].booked_duration_minutes,60)
        retry,_,created=cart_service.checkout(self.customer,data)
        self.assertFalse(created)
        self.assertEqual(order.pk,retry.pk)
        self.assertEqual(Booking.objects.count(),2)

    def test_cart_atomic_when_same_category_has_no_capacity(self):
        with self.assertRaises(WorkflowError):
            cart_service.checkout(self.customer,self.cart(self.second,time(10),time(10,15)))
        self.assertFalse(BookingOrder.objects.exists())
        self.assertFalse(Booking.objects.exists())

    def test_disabled_and_rejected_contractors(self):
        b=self.booking(self.electric,time(10))
        booking_service.set_admin_booking_status(b.pk,"CONFIRMED")
        contractor_service.assign_booking(b.pk,self.electrician.pk)
        contractor_service.perform_job_action(b.pk,self.electrician,"reject")
        b.refresh_from_db()
        self.assertEqual(availability.booking_candidates(b),[])
        self.electrician.user.is_active=False
        self.electrician.user.save(update_fields=["is_active"])
        self.assertFalse(any(s["available"] for s in availability.service_slots(self.electric,self.day)))

    def test_service_must_finish_inside_hours(self):
        with self.assertRaises(WorkflowError):
            availability.validate_slot(self.day,time(18),180)
