import json
from datetime import timedelta
from django.contrib.auth import get_user_model
from django.test import Client, TestCase, override_settings
from django.utils import timezone
from .jwt_sessions import ACCESS_COOKIE, REFRESH_COOKIE, cookie_name
from .models import Category, Service, Booking, Customer, AdminProfile, Contractor

@override_settings(LOGIN_OTP_ENABLED=False)
class MarketplaceTests(TestCase):
    def setUp(self):
        cat = Category.objects.create(name="Cleaning", icon="clean")
        self.service = Service.objects.create(category=cat, name="Home clean", price=500, description="Home service")
        self.client = Client(enforce_csrf_checks=True)
        self.client.get("/api/session/")
    def post(self, path, data, client=None):
        c = client or self.client
        return c.post(path, json.dumps(data), content_type="application/json", HTTP_X_CSRFTOKEN=c.cookies["csrftoken"].value)
    @override_settings(LOGIN_EMAIL_ENABLED=False)
    def test_login_identifiers(self):
        for role, path in (("customer", "/api/login/"), ("contractor", "/api/contractor/login/"),
                           ("admin", "/api/admin/login/")):
            user = get_user_model().objects.create_user(
                username=role + "User", email=role + "@example.com",
                password="Example!Pass4589", is_staff=role == "admin",
            )
            if role == "customer":
                Customer.objects.get_or_create(user=user)
            elif role == "contractor":
                Contractor.objects.create(user=user, category=self.service.category, phone="9876543210")
            for key, value in (("username", user.username), ("username", user.email.upper()), ("email", user.email)):
                with self.subTest(role=role, value=value):
                    client = Client(enforce_csrf_checks=True)
                    client.get("/api/session/")
                    response = self.post(path, {key: value, "password": "Example!Pass4589"}, client)
                    self.assertEqual(response.status_code, 200, response.content)

    def create_available_contractor(self):
        user = get_user_model().objects.create_user(
            username="available-contractor@example.com",
            email="available-contractor@example.com",
        )
        return Contractor.objects.create(
            user=user,
            category=self.service.category,
            phone="9876543210",
        )

    def test_customer_saved_address(self):
        address = "12 Garden Road, Hyderabad 500001"
        self.assertEqual(self.post("/api/address/", {"address": address}).status_code, 401)
        for email in ("home@example.com", "other@example.com"):
            response = self.post("/api/register/", {"name":"Demo", "email":email, "password":"Useful!Pass4589"})
            self.assertEqual(response.json()["user"]["saved_address"], "")
            self.assertEqual(self.post("/api/address/", {"address":"short"}).status_code, 400)
            self.assertEqual(self.post("/api/address/", {"address":"  " + address}).status_code, 200)
            self.assertEqual(self.client.get("/api/session/").json()["user"]["saved_address"], address)
            self.post("/api/logout/", {})

    def test_customer_flow_and_ownership(self):
        self.create_available_contractor()
        self.assertEqual(self.client.get("/api/services/").status_code, 200)
        self.assertEqual(self.client.get("/api/bookings/").status_code, 401)
        self.assertEqual(self.post("/api/register/", {"name":"Demo","email":"demo@example.com","password":"Useful!Pass4589"}).status_code, 201)
        date = (timezone.localdate()+timedelta(days=1)).isoformat()
        data = {"service":self.service.pk,"scheduled_date":date,"scheduled_time":"10:00","address":"House 12, Hyderabad","phone":"9876543210","price":1,"status":"COMPLETED"}
        r = self.post("/api/bookings/", data)
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["price"], "500.00")
        self.assertEqual(r.json()["status"], "PENDING")
        self.assertEqual(r.json()["provider_amount"], "500.00")
        pk = r.json()["id"]
        self.assertEqual(len(self.client.get("/api/bookings/").json()), 1)
        other = Client(enforce_csrf_checks=True)
        other.get("/api/session/")
        self.assertEqual(self.post("/api/register/", {"name":"Other","email":"other@example.com","password":"Useful!Pass4589"},other).status_code,201)
        self.assertEqual(other.get("/api/bookings/").json(), [])
        self.assertEqual(self.post(f"/api/bookings/{pk}/cancel/",{},other).status_code,404)
        self.assertEqual(self.post(f"/api/bookings/{pk}/cancel/",{}).status_code,200)
        self.assertEqual(Booking.objects.get(pk=pk).status,"CANCELLED")
    def test_booking_price_commission_snapshot(self):
        self.create_available_contractor()
        self.service.commission_percent=20
        self.service.specifications="Clean filter"
        self.service.save()
        self.assertEqual(self.post("/api/register/", {"name":"Demo","email":"demo@example.com","password":"Useful!Pass4589"}).status_code,201)
        data={"service":self.service.pk,"scheduled_date":(timezone.localdate()+timedelta(days=1)).isoformat(),"scheduled_time":"10:00","address":"House 12, Hyderabad","phone":"9876543210","commission_amount":1}
        r=self.post("/api/bookings/", data)
        self.assertEqual(r.status_code,201,r.content)
        self.assertEqual(r.json()["commission_amount"],"100.00")
        self.assertEqual(r.json()["provider_amount"],"400.00")
        self.service.price=1000
        self.service.commission_percent=30
        self.service.save()
        booking=Booking.objects.get(pk=r.json()["id"])
        self.assertEqual(booking.price,500)
        self.assertEqual(booking.commission_amount,100)
        self.assertEqual(booking.specifications,"Clean filter")
    def test_csrf_and_invalid_data(self):
        self.assertEqual(self.client.post("/api/register/",{},content_type="application/json").status_code,403)
        self.assertEqual(self.post("/api/register/", {"name":"Demo","email":"demo@example.com","password":"Useful!Pass4589"}).status_code,201)
        r=self.post("/api/bookings/", {"service":self.service.pk,"scheduled_date":"2000-01-01","scheduled_time":"10:00","address":"House 12, Hyderabad","phone":"9876543210"})
        self.assertEqual(r.status_code,400)

    def test_custom_admin_access_and_status(self):
        from datetime import time
        User = get_user_model()
        customer = User.objects.create_user(username="customer@example.com", email="customer@example.com", password="Customer!4589")
        User.objects.create_superuser(username="Narmada", password="Admin!Pass4589")
        booking = Booking.objects.create(customer=Customer.objects.create(user=customer,full_name=customer.username,email=customer.email), service=self.service, price=500,
            scheduled_date=timezone.localdate()+timedelta(days=1), scheduled_time=time(10),
            address="House 12, Hyderabad", phone="9876543210")
        self.assertEqual(self.client.get("/api/admin/overview/").status_code,401)
        self.assertEqual(self.post("/api/login/", {"email": customer.email, "password": "Customer!4589"}).status_code, 200)
        self.assertIsNone(self.client.get("/api/admin/session/").json()["user"])
        for section in ("overview","bookings","customers","services","categories","admins"):
            self.assertEqual(self.client.get("/api/admin/"+section+"/").status_code,401)
        self.assertEqual(self.post("/api/admin/login/", {"username":"customer","password":"Customer!4589"}).status_code,403)
        self.assertEqual(self.post("/api/admin/login/", {"username":"Narmada","password":"Admin!Pass4589"}).status_code,200)
        self.assertEqual(self.client.get("/api/admin/overview/").json()["pending"],1)
        self.assertTrue(AdminProfile.objects.filter(user__username="Narmada").exists())
        self.assertTrue(Customer.objects.filter(user=customer).exists())
        self.assertEqual(self.client.get("/api/admin/bookings/").json()[0]["customer_name"], customer.username)
        path=f"/api/admin/bookings/{booking.pk}/status/"
        self.assertEqual(self.post(path, {"status":"COMPLETED"}).status_code,400)
        self.assertEqual(self.post(path, {"status":"CONFIRMED"}).status_code,200)
        self.assertEqual(self.post(path, {"status":"COMPLETED"}).status_code,400)
        self.assertEqual(self.client.get("/api/admin/overview/").json()["confirmed"],1)
        cat=self.post("/api/admin/categories/", {"name":"Plumbing","icon":"P"})
        self.assertEqual(cat.status_code,201)
        service=self.post("/api/admin/services/", {"name":"Tap repair","category":cat.json()["id"],"price":"250.00","description":"Repair","duration_minutes":30,"active":True})
        self.assertEqual(service.status_code,201,service.content)
        self.assertEqual(self.post(f"/api/admin/services/{service.json()['id']}/", {"active":False}).status_code,200)
        self.assertEqual(len(self.client.get("/api/services/").json()),1)

    def test_public_admin_signup_endpoint_is_removed(self):
        self.assertEqual(self.post("/api/admin/register/", {}).status_code, 404)

    def test_signed_in_admin_can_create_another_admin(self):
        User = get_user_model()
        first_admin = User.objects.create_superuser(
            username="first-admin",
            email="first-admin@example.com",
            password="Secure!First4589",
        )
        data = {
            "name": "Second Admin",
            "username": "second-admin",
            "email": "second@example.com",
            "password": "Secure!Second4589",
        }

        self.assertEqual(self.post("/api/admin/admins/", data).status_code, 401)
        self.assertEqual(self.post("/api/admin/login/", {
            "username": first_admin.username,
            "password": "Secure!First4589",
        }).status_code, 200)

        csrfless_client = Client(enforce_csrf_checks=True)
        csrfless_client.cookies.update(self.client.cookies)
        csrfless = csrfless_client.post(
            "/api/admin/admins/",
            json.dumps({**data, "username": "csrf-bypass"}),
            content_type="application/json",
        )
        self.assertEqual(csrfless.status_code, 403)
        self.assertFalse(User.objects.filter(username="csrf-bypass").exists())

        created = self.post("/api/admin/admins/", data)
        self.assertEqual(created.status_code, 201, created.content)
        self.assertNotIn("password", created.json())
        second_admin = User.objects.get(username="second-admin")
        self.assertTrue(second_admin.is_staff)
        self.assertFalse(second_admin.is_superuser)
        self.assertTrue(AdminProfile.objects.filter(user=second_admin).exists())

        second_client = Client(enforce_csrf_checks=True)
        second_client.get("/api/admin/session/")
        login = self.post("/api/admin/login/", {
            "username": second_admin.username,
            "password": data["password"],
        }, second_client)
        self.assertEqual(login.status_code, 200, login.content)
        self.assertTrue(
            login.cookies[cookie_name("admin", "access")]["httponly"]
        )
        self.assertTrue(
            login.cookies[cookie_name("admin", "refresh")]["httponly"]
        )
        self.assertEqual(second_client.get("/api/admin/overview/").status_code, 200)

    def test_contractor_signup_requires_admin_approval(self):
        from .models import Contractor, ContractorApplication

        application_data = {
            "name": "Pending Partner",
            "email": "pending-partner@example.com",
            "password": "Secure!Partner4589",
            "phone": "9876543210",
            "category": self.service.category_id,
        }
        no_csrf = Client(enforce_csrf_checks=True)
        self.assertEqual(no_csrf.post(
            "/api/contractor/register/",
            json.dumps(application_data),
            content_type="application/json",
        ).status_code, 403)
        self.assertEqual(self.post("/api/contractor/register/", application_data).status_code, 201)

        applicant = get_user_model().objects.get(username=application_data["email"])
        self.assertFalse(applicant.is_active)
        self.assertFalse(Contractor.objects.filter(user=applicant).exists())
        self.assertEqual(self.post("/api/contractor/login/", {
            "email": application_data["email"],
            "password": application_data["password"],
        }).status_code, 403)
        self.assertEqual(self.post(
            "/api/admin/contractor-applications/1/review/",
            {"action": "approve"},
        ).status_code, 401)

        admin = get_user_model().objects.create_superuser(
            username="application-admin",
            password="Secure!Admin4589",
        )
        self.assertEqual(self.post("/api/admin/login/", {
            "username": admin.username,
            "password": "Secure!Admin4589",
        }).status_code, 200)
        applications = self.client.get("/api/admin/contractor-applications/")
        self.assertEqual(applications.status_code, 200)
        self.assertEqual(self.client.get("/api/admin/overview/").json()["pending_applications"], 1)
        application_id = applications.json()[0]["id"]
        from django.core import mail

        review_url = f"/api/admin/contractor-applications/{application_id}/review/"
        with self.captureOnCommitCallbacks(execute=True):
            approved = self.post(review_url, {"action": "approve"})
            self.assertEqual(len(mail.outbox), 0)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, [application_data["email"]])
        self.assertIn("profile has been approved", mail.outbox[0].subject)
        self.assertIn("sign in", mail.outbox[0].body)
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.post(review_url, {"action": "approve"}).status_code, 409)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(approved.status_code, 200, approved.content)
        self.assertEqual(approved.json()["status"], ContractorApplication.Status.APPROVED)
        self.assertEqual(self.client.get("/api/admin/overview/").json()["pending_applications"], 0)
        applicant.refresh_from_db()
        self.assertTrue(applicant.is_active)
        contractor = Contractor.objects.get(user=applicant)
        self.assertEqual(contractor.category_id, self.service.category_id)

        approved_client = Client(enforce_csrf_checks=True)
        approved_client.get("/api/contractor/session/")
        login = self.post("/api/contractor/login/", {
            "email": application_data["email"],
            "password": application_data["password"],
        }, approved_client)
        self.assertEqual(login.status_code, 200, login.content)
        self.assertTrue(
            login.cookies[cookie_name("contractor", "access")]["httponly"]
        )
        self.assertTrue(
            login.cookies[cookie_name("contractor", "refresh")]["httponly"]
        )
        self.assertEqual(approved_client.get("/api/contractor/jobs/").status_code, 200)
        self.assertEqual(self.post(
            f"/api/admin/contractor-applications/{application_id}/review/",
            {"action": "deny"},
        ).status_code, 409)

        denied_data = {
            **application_data,
            "name": "Denied Partner",
            "email": "denied-partner@example.com",
        }
        denied_client = Client(enforce_csrf_checks=True)
        denied_client.get("/api/contractor/session/")
        self.assertEqual(self.post(
            "/api/contractor/register/", denied_data, denied_client
        ).status_code, 201)
        denied_application = self.client.get("/api/admin/contractor-applications/").json()[0]
        self.assertEqual(denied_application["email"], denied_data["email"])
        denied = self.post(
            f"/api/admin/contractor-applications/{denied_application['id']}/review/",
            {"action": "deny"},
        )
        self.assertEqual(denied.status_code, 200, denied.content)
        denied_user = get_user_model().objects.get(username=denied_data["email"])
        self.assertFalse(denied_user.is_active)
        self.assertFalse(Contractor.objects.filter(user=denied_user).exists())
        self.assertEqual(self.post(
            "/api/contractor/register/", denied_data, denied_client
        ).status_code, 400)
        self.assertEqual(self.post("/api/contractor/login/", {
            "email": denied_data["email"],
            "password": denied_data["password"],
        }, denied_client).status_code, 403)

    def test_admin_cannot_directly_create_contractor(self):
        User = get_user_model()
        User.objects.create_superuser(username="no-bypass", password="Admin!Pass4589")
        self.assertEqual(self.post("/api/admin/login/", {"username":"no-bypass", "password":"Admin!Pass4589"}).status_code, 200)
        self.assertEqual(self.client.get("/api/admin/contractors/").status_code, 200)
        response = self.post("/api/admin/contractors/", {"name":"Bypass", "email":"bypass@example.com", "password":"Cloud!River4589", "phone":"9876543210", "category":self.service.category_id})
        self.assertEqual(response.status_code, 405)
        self.assertFalse(User.objects.filter(username="bypass@example.com").exists())

    @override_settings(
        EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
        LOGIN_EMAIL_ENABLED=False,
        DEMO_PAYMENTS_ENABLED=True,
        RAZORPAY_ENABLED=False,
    )
    def test_contractor_assignment_and_access(self):
        from django.core import mail
        from .serializers import CustomerBookingSerializer
        from datetime import time
        from .models import Contractor
        User = get_user_model()
        customer = User.objects.create_user(username="buyer@example.com", email="buyer@example.com", password="Customer!4589")
        admin = User.objects.create_superuser(username="operator", password="Admin!Pass4589")
        self.assertEqual(self.post("/api/admin/login/", {"username": admin.username, "password": "Admin!Pass4589"}).status_code, 200)
        cat = self.service.category
        def create(email):
            data = {"name":"Partner","email":email,"password":"Cloud!River4589","phone":"9876543210","category":cat.id}
            applicant = Client(enforce_csrf_checks=True)
            applicant.get("/api/contractor/session/")
            r = self.post("/api/contractor/register/", data, applicant)
            self.assertEqual(r.status_code, 201, r.content)
            application = next(row for row in self.client.get("/api/admin/contractor-applications/").json() if row["email"] == email)
            r = self.post(f"/api/admin/contractor-applications/{application['id']}/review/", {"action":"approve"})
            self.assertEqual(r.status_code, 200, r.content)
            return Contractor.objects.get(user__username=email).pk
        c1=create("partner1@example.com")
        c2=create("partner2@example.com")
        b=Booking.objects.create(customer=Customer.objects.create(user=customer,full_name=customer.username,email=customer.email),service=self.service,price=500,provider_amount=400,commission_amount=100,commission_percent=20,scheduled_date=timezone.localdate()+timedelta(days=1),scheduled_time=time(10),address="House 12, Hyderabad",phone="9876543210")
        assign=f"/api/admin/bookings/{b.pk}/assign/"
        self.assertEqual(self.post(assign,{"contractor_id":c1}).status_code,400)
        before = len(mail.outbox)
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.post(f"/api/admin/bookings/{b.pk}/status/",{"status":"CONFIRMED"}).status_code,200)
        self.assertEqual(len(mail.outbox), before + 1)
        self.assertEqual(mail.outbox[-1].to, [customer.email])
        self.assertIn("confirmed", mail.outbox[-1].subject)
        self.assertNotIn("partner1@example.com", mail.outbox[-1].body)
        before = len(mail.outbox)
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.post(assign,{"contractor_id":c1}).status_code,200)
        self.assertEqual(len(mail.outbox), before + 1)
        assignment_email = mail.outbox[-1]
        self.assertEqual(assignment_email.to, ["partner1@example.com"])
        self.assertIn(b.booking_reference, assignment_email.subject)
        for detail in (b.service.name, b.address, b.phone, customer.email, "10:00 AM IST"):
            self.assertIn(detail, assignment_email.body)
        self.assertEqual(self.client.get("/api/admin/customers/").json()[0]["id"],customer.id)
        self.assertEqual(len(self.client.get("/api/admin/customers/").json()),1)
        worker=Client(enforce_csrf_checks=True)
        worker.get("/api/contractor/session/")
        self.assertEqual(self.post("/api/contractor/login/",{"email":"partner2@example.com","password":"Cloud!River4589"},worker).status_code,200)
        action=f"/api/contractor/jobs/{b.pk}/action/"
        self.assertEqual(worker.get("/api/contractor/jobs/").json(),[])
        self.assertEqual(self.post(action,{"action":"accept"},worker).status_code,404)
        self.assertEqual(worker.get("/api/bookings/").status_code,401)
        self.assertEqual(worker.get("/api/admin/overview/").status_code,401)
        self.assertEqual(self.post("/api/contractor/login/",{"email":"partner1@example.com","password":"Cloud!River4589"},worker).status_code,200)
        self.assertEqual(len(worker.get("/api/contractor/jobs/").json()),1)
        self.assertEqual(self.post(action,{"action":"reject"},worker).status_code,200)
        self.assertEqual(worker.get("/api/contractor/jobs/").json(),[])
        before = len(mail.outbox)
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.post(assign,{}).status_code,200)
        self.assertEqual(len(mail.outbox), before + 1)
        assignment_email = mail.outbox[-1]
        self.assertEqual(assignment_email.to, ["partner2@example.com"])
        self.assertIn(b.booking_reference, assignment_email.subject)
        for detail in (b.service.name, b.address, b.phone, customer.email, "10:00 AM IST"):
            self.assertIn(detail, assignment_email.body)

        b.refresh_from_db()
        self.assertEqual(b.contractor_id, c2)
        self.assertIsNone(CustomerBookingSerializer(b).data["contractor_contact"])

        # Rejected contractor cannot access the reassigned job.
        self.assertEqual(
            self.post(action, {"action": "accept"}, worker).status_code,
            404,
        )

        self.assertEqual(self.post(
            "/api/contractor/login/",
            {
                "email": "partner2@example.com",
                "password": "Cloud!River4589",
            },
            worker,
        ).status_code, 200)

        self.assertEqual(self.post(action,{"action":"complete"},worker).status_code,400)
        before = len(mail.outbox)
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.post(action,{"action":"accept"},worker).json()["status"],"IN_PROGRESS")
        self.assertEqual(len(mail.outbox), before + 1)
        self.assertEqual(mail.outbox[-1].to, [customer.email])
        self.assertIn("partner2@example.com", mail.outbox[-1].body)
        self.assertIn("9876543210", mail.outbox[-1].body)
        self.assertEqual(self.post(action,{"action":"complete"},worker).json()["status"],"SERVICE_COMPLETED")
        buyer=Client(enforce_csrf_checks=True)
        buyer.get("/api/session/")
        self.assertEqual(self.post("/api/login/", {"email": customer.email, "password": "Customer!4589"}, buyer).status_code, 200)
        self.assertEqual(buyer.get("/api/bookings/").json()[0]["status"],"SERVICE_COMPLETED")
        self.assertEqual(buyer.get("/api/bookings/").json()[0]["contractor_contact"]["email"], "partner2@example.com")
        settle=f"/api/admin/bookings/{b.pk}/settle-demo/"
        pay=f"/api/bookings/{b.pk}/pay-demo/"
        self.assertEqual(self.post(settle,{}).status_code,400)
        self.assertEqual(self.post(pay,{"amount":1},buyer).json()["status"],"PAID")
        self.assertEqual(self.post(pay,{},buyer).status_code,200)
        self.assertEqual(self.post(settle,{}).status_code,400)
        self.assertEqual(self.post(f"/api/bookings/{b.pk}/review/",{"rating":5},buyer).status_code,201)
        self.assertEqual(self.post(settle,{}).json()["status"],"COMPLETED")
        self.assertEqual(self.post(settle,{}).status_code,200)
        from .models import Payment, ProviderSettlement, Review
        self.assertEqual(Payment.objects.get(booking=b).amount,500)
        self.assertEqual(Payment.objects.count(),1)
        self.assertEqual(ProviderSettlement.objects.count(),1)
        self.assertEqual(ProviderSettlement.objects.get(booking=b).amount,400)
        self.assertEqual(ProviderSettlement.objects.get(booking=b).commission,100)
        self.assertEqual(Review.objects.get(booking=b).rating,5)
        stats = self.client.get("/api/admin/overview/").json()
        self.assertEqual(float(stats["demo_payments"]), 500.0)
        self.assertEqual(float(stats["demo_commission"]), 100.0)
        self.assertEqual(buyer.get("/api/contractor/jobs/").status_code,401)


    @override_settings(JWT_ACCESS_SECONDS=0)
    def test_cookie_jwt_rotation_and_revocation(self):
        registration = self.post("/api/register/", {
            "name": "Demo", "email": "demo@example.com", "password": "Useful!Pass4589",
        })
        self.assertEqual(registration.status_code, 201)
        for name in (ACCESS_COOKIE, REFRESH_COOKIE):
            self.assertTrue(registration.cookies[name]["httponly"])
            self.assertEqual(registration.cookies[name]["samesite"], "Lax")
            self.assertNotIn(registration.cookies[name].value, registration.content.decode())
        self.assertEqual(self.client.get("/api/bookings/").status_code, 401)
        self.assertTrue(self.client.get("/api/session/").json()["canRefresh"])
        self.assertEqual(self.client.post("/api/refresh/").status_code, 403)
        self.assertEqual(self.client.post("/api/logout/").status_code, 403)

        mismatch = self.client.post("/api/refresh/", "{}", content_type="application/json", HTTP_X_CSRFTOKEN=self.client.cookies["csrftoken"].value, HTTP_X_ONTRACT_SESSION="wrong-session")
        self.assertEqual(mismatch.status_code, 409)
        previous_refresh = self.client.cookies[REFRESH_COOKIE].value
        with self.settings(JWT_ACCESS_SECONDS=300):
            refreshed = self.post("/api/refresh/", {})
        self.assertEqual(refreshed.status_code, 200)
        self.assertNotEqual(self.client.cookies[REFRESH_COOKIE].value, previous_refresh)
        self.assertEqual(self.client.get("/api/bookings/").status_code, 200)
        self.assertEqual(self.client.post("/api/bookings/", {}).status_code, 403)
        self.assertEqual(self.client.get("/api/bookings/", HTTP_X_ONTRACT_SESSION="old-session").status_code, 409)

        replay = Client(enforce_csrf_checks=True)
        replay.get("/api/session/")
        replay.cookies[REFRESH_COOKIE] = previous_refresh
        self.assertEqual(self.post("/api/refresh/", {}, replay).status_code, 409)
        replay.cookies[ACCESS_COOKIE] = self.client.cookies[ACCESS_COOKIE].value
        self.assertEqual(self.post("/api/logout/", {}).status_code, 200)
        self.assertEqual(self.client.cookies[REFRESH_COOKIE]["max-age"], 0)
        self.assertEqual(replay.get("/api/bookings/").status_code, 401)
        self.assertEqual(self.post("/api/refresh/", {}, replay).status_code, 401)

    @override_settings(LOGIN_EMAIL_ENABLED=True, EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend", DEFAULT_FROM_EMAIL="notifications@example.com")
    def test_login_notification_for_each_portal(self):
        from django.core import mail
        from .models import Contractor
        User = get_user_model()
        password = "Strong!MailPass4589"
        admin = User.objects.create_superuser(username="mailadmin", email="admin@example.com", password=password)
        customer = User.objects.create_user(username="customer-mail@example.com", email="customer-mail@example.com", password=password)
        Customer.objects.create(user=customer, full_name="Mail Customer", email=customer.email)
        worker = User.objects.create_user(username="worker-mail@example.com", email="worker-mail@example.com", password=password)
        Contractor.objects.create(user=worker, category=self.service.category, phone="9876543210")

        for path, credentials, recipient, role in (
            ("/api/admin/login/", {"username": admin.username}, admin.email, "Administrator"),
            ("/api/login/", {"email": customer.email}, customer.email, "Customer"),
            ("/api/contractor/login/", {"email": worker.email}, worker.email, "Contractor"),
        ):
            client = Client(enforce_csrf_checks=True)
            client.get("/api/session/")
            mail.outbox.clear()
            with self.captureOnCommitCallbacks(execute=True):
                failed = self.post(path, {**credentials, "password": "incorrect"}, client)
            self.assertIn(failed.status_code, (401, 403))
            self.assertEqual(len(mail.outbox), 0)
            with self.captureOnCommitCallbacks(execute=True):
                response = self.post(path, {**credentials, "password": password}, client)
            self.assertEqual(response.status_code, 200, response.content)
            self.assertEqual(len(mail.outbox), 1)
            message = mail.outbox[0]
            self.assertEqual(message.to, [recipient])
            self.assertIn(role, message.subject)
            self.assertNotIn(password, message.body)
            self.assertIn("Date and time:", message.body)
            with self.captureOnCommitCallbacks(execute=True):
                refresh_path = path.replace("/login/", "/refresh/")
                self.assertEqual(
                    self.post(refresh_path, {}, client).status_code,
                    200,
                )
            self.assertEqual(len(mail.outbox), 1)

    @override_settings(LOGIN_EMAIL_ENABLED=True)
    def test_mail_failure_preserves_login(self):
        from unittest.mock import patch
        admin = get_user_model().objects.create_superuser(username="mail-failure", email="admin@example.com", password="Strong!Admin4589")
        with patch("marketplace.services.email_service.send_mail", side_effect=OSError("SMTP unavailable")):
            with self.captureOnCommitCallbacks(execute=True):
                response = self.post("/api/admin/login/", {"username":admin.username, "password":"Strong!Admin4589"})
        self.assertEqual(response.status_code, 200)
        self.assertIn(cookie_name("admin", "access"), response.cookies)
        self.assertEqual(self.client.get("/api/admin/overview/").status_code, 200)

    @override_settings(
        LOGIN_OTP_ENABLED=True,
        EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    )
    def test_customer_login_requires_valid_otp(self):
        from unittest.mock import patch
        from .models import Customer, LoginOTPChallenge

        user = get_user_model().objects.create_user(
            username="otp-customer@example.com",
            email="otp-customer@example.com",
            password="Strong!Otp4589",
        )
        Customer.objects.create(
            user=user,
            full_name="OTP Customer",
            email=user.email,
        )

        with patch("marketplace.services.otp_service.generate_otp", return_value="123456"):
            login = self.post("/api/login/", {
                "email": user.email,
                "password": "Strong!Otp4589",
            })

        self.assertEqual(login.status_code, 202, login.content)
        self.assertNotIn("developmentOtp", login.json())
        challenge_id = login.json()["challengeId"]
        challenge = LoginOTPChallenge.objects.get(id=challenge_id)
        self.assertEqual(challenge.email, user.email)
        self.assertNotEqual(challenge.otp_hash, "123456")
        self.assertIsNone(challenge.otp_code)
        self.assertNotIn("user", login.json())
        self.assertEqual(
            self.post("/api/otp/verify/", {
                "challengeId": challenge_id,
                "otp": "000000",
            }).status_code,
            400,
        )
        challenge.refresh_from_db()
        self.assertEqual(challenge.attempts, 1)
        resend = self.post("/api/otp/resend/", {"challengeId": challenge_id})
        self.assertEqual(resend.status_code, 429)
        verified = self.post("/api/otp/verify/", {
            "challengeId": challenge_id,
            "otp": "123456",
        })
        self.assertEqual(verified.status_code, 200, verified.content)
        self.assertIn("user", verified.json())
        self.assertIn(cookie_name("customer", "access"), verified.cookies)
        self.assertFalse(LoginOTPChallenge.objects.filter(id=challenge_id).exists())

    @override_settings(
        LOGIN_OTP_ENABLED=True,
        EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    )
    def test_expired_login_otp_is_rejected(self):
        from unittest.mock import patch
        from .models import LoginOTPChallenge

        user = get_user_model().objects.create_superuser(
            username="otp-admin",
            email="otp-admin@example.com",
            password="Strong!OtpAdmin4589",
        )
        with patch("marketplace.services.otp_service.generate_otp", return_value="654321"):
            login = self.post("/api/admin/login/", {
                "username": user.username,
                "password": "Strong!OtpAdmin4589",
            })
        self.assertEqual(login.status_code, 202, login.content)
        challenge = LoginOTPChallenge.objects.get(id=login.json()["challengeId"])
        challenge.expires_at = timezone.now() - timedelta(seconds=1)
        challenge.save(update_fields=["expires_at"])

        expired = self.post("/api/otp/verify/", {
            "challengeId": str(challenge.id),
            "otp": "654321",
        })
        self.assertEqual(expired.status_code, 400)
        self.assertNotIn(cookie_name("admin", "access"), expired.cookies)
        self.assertFalse(LoginOTPChallenge.objects.filter(id=challenge.id).exists())

    @override_settings(DEBUG=True, STORE_DEBUG_OTP=True)
    def test_failed_otp_delivery_clears_code(self):
        from unittest.mock import patch
        from .services.otp_service import create_challenge

        customer = get_user_model().objects.create_user(
            username="failed-delivery", email="failed-delivery@example.com",
        )
        with patch("marketplace.services.email_service.send_mail", side_effect=OSError("SMTP down")):
            challenge = create_challenge(customer, "customer")
        challenge.refresh_from_db()
        self.assertFalse(challenge.email_sent)
        self.assertEqual(challenge.otp_hash, "")
        self.assertIsNone(challenge.otp_code)

    def test_expired_otp_purge_command_deletes_rows(self):
        from django.core.management import call_command
        from .models import LoginOTPChallenge

        user = get_user_model().objects.create_user(
            username="purge-otp@example.com",
            email="purge-otp@example.com",
            password="Strong!Purge4589",
        )
        challenge = LoginOTPChallenge.objects.create(
            user=user,
            portal="customer",
            email=user.email,
            otp_hash="a" * 64,
            expires_at=timezone.now() - timedelta(seconds=1),
            resend_available_at=timezone.now(),
        )

        call_command("purge_expired_otps")

        self.assertFalse(LoginOTPChallenge.objects.filter(id=challenge.id).exists())

    @override_settings(
        LOGIN_OTP_ENABLED=True,
        EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
        OTP_MAX_ATTEMPTS=5,
    )
    def test_invalid_otp_attempts_persist_and_remove_challenge_at_limit(self):
        from unittest.mock import patch
        from .models import LoginOTPChallenge
        from .services.otp_service import create_challenge

        user = get_user_model().objects.create_user(
            username="attempt-limit@example.com",
            email="attempt-limit@example.com",
            password="Strong!Attempts4589",
        )
        with patch("marketplace.services.otp_service.generate_otp", return_value="123456"):
            challenge = create_challenge(user, "customer")

        for attempt in range(5):
            response = self.post("/api/otp/verify/", {
                "challengeId": str(challenge.id),
                "otp": "000000",
            })
            self.assertEqual(response.status_code, 429 if attempt == 4 else 400)

        self.assertFalse(LoginOTPChallenge.objects.filter(id=challenge.id).exists())

    @override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
    @override_settings(DEBUG=True, STORE_DEBUG_OTP=True)
    def test_otp_rotation_and_expired_resend(self):
        from unittest.mock import patch
        from .models import LoginOTPChallenge
        from .services.otp_service import create_challenge, resend_challenge, verify_challenge

        user = get_user_model().objects.create_user(username="rotate", email="rotate@example.com")
        with patch("marketplace.services.otp_service.generate_otp", side_effect=["123456", "654321"]):
            original = create_challenge(user, "customer")
            LoginOTPChallenge.objects.filter(pk=original.pk).update(resend_available_at=timezone.now())
            current = resend_challenge(original.pk)
        current.refresh_from_db()
        self.assertEqual(current.otp_code, "654321")
        self.assertEqual(current.email, user.email)
        self.assertNotEqual(original.otp_hash, current.otp_hash)
        with self.assertRaisesMessage(ValueError, "invalid"):
            verify_challenge(current.pk, "123456")
        LoginOTPChallenge.objects.filter(pk=current.pk).update(expires_at=timezone.now())
        with self.assertRaisesMessage(ValueError, "invalid_or_expired"):
            resend_challenge(current.pk)
        self.assertFalse(LoginOTPChallenge.objects.filter(pk=current.pk).exists())
