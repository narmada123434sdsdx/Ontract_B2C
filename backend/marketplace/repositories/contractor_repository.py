from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import make_password
from django.db import connection, transaction
from django.utils import timezone

from ..models import Booking, Contractor, ContractorApplication


def create_contractor_application(name, email, password, phone, category):
    # Use Django's password hasher; never store plaintext passwords.
    with transaction.atomic(), connection.cursor() as cursor:
        cursor.execute("""
            INSERT INTO auth_user
                (username, email, first_name, last_name, password, is_active,
                 is_staff, is_superuser, date_joined, role)
            VALUES (%s, %s, %s, '', %s, FALSE, FALSE, FALSE, %s, 'contractor')
            RETURNING id
        """, [email, email, name, make_password(password), timezone.now()])
        user_id = cursor.fetchone()[0]
        cursor.execute("""
            INSERT INTO marketplace_contractorapplication
                (user_id, category_id, phone, status, created_at)
            VALUES (%s, %s, %s, %s, %s) RETURNING id
        """, [user_id, category.pk, phone, ContractorApplication.Status.PENDING, timezone.now()])
        pk = cursor.fetchone()[0]
    return next(iter(ContractorApplication.objects.raw(
        "SELECT * FROM marketplace_contractorapplication WHERE id = %s", [pk])))


def contractor_applications():
    return ContractorApplication.objects.raw(
        "SELECT * FROM marketplace_contractorapplication ORDER BY created_at DESC")


def lock_contractor_application(pk):
    return next(iter(ContractorApplication.objects.raw(
        "SELECT * FROM marketplace_contractorapplication WHERE id = %s FOR UPDATE", [pk])), None)


def record_application_review(application, action, reviewer):
    approved = action == "approve"
    status = ContractorApplication.Status.APPROVED if approved else ContractorApplication.Status.DENIED
    now = timezone.now()
    with connection.cursor() as cursor:
        if approved:
            contractor = Contractor.objects.create(
                user_id=application.user_id,
                category_id=application.category_id,
                phone=application.phone,
            )
            contractor.categories.add(application.category_id)
        cursor.execute("UPDATE auth_user SET is_active = %s WHERE id = %s", [approved, application.user_id])
        cursor.execute("""
            UPDATE marketplace_contractorapplication
            SET status = %s, reviewed_at = %s, reviewed_by_id = %s WHERE id = %s
        """, [status, now, reviewer.pk, application.pk])
    application.status = status
    application.reviewed_at = now
    application.reviewed_by = reviewer


def lock_eligible_contractor(booking, contractor_id=None):
    sql = """SELECT c.* FROM marketplace_contractor c
        JOIN auth_user u ON u.id = c.user_id
        WHERE u.is_active AND NOT u.is_staff
        AND (c.category_id = %s OR EXISTS (
            SELECT 1 FROM marketplace_contractor_categories cc
            WHERE cc.contractor_id = c.id AND cc.category_id = %s
        ))"""
    params = [booking.service.category_id, booking.service.category_id]
    if contractor_id is not None:
        sql += " AND c.id = %s"
        params.append(contractor_id)
    else:
        sql += """ AND NOT EXISTS (SELECT 1 FROM marketplace_booking b
            WHERE b.contractor_id = c.id AND b.scheduled_date = %s
            AND b.scheduled_time = %s AND b.status IN ('ASSIGNED', 'IN_PROGRESS'))"""
        params.extend([booking.scheduled_date, booking.scheduled_time])
    sql += " ORDER BY c.id LIMIT 1 FOR UPDATE OF c"
    return next(iter(Contractor.objects.raw(sql, params)), None)


def contractor_has_booking_at_time(contractor, booking):
    with connection.cursor() as cursor:
        cursor.execute("""SELECT EXISTS (SELECT 1 FROM marketplace_booking
            WHERE contractor_id = %s AND scheduled_date = %s AND scheduled_time = %s
            AND status IN ('ASSIGNED', 'IN_PROGRESS'))""",
            [contractor.pk, booking.scheduled_date, booking.scheduled_time])
        return cursor.fetchone()[0]


def save_job_status(booking):
    with connection.cursor() as cursor:
        cursor.execute("UPDATE marketplace_booking SET status = %s, contractor_id = %s WHERE id = %s",
                       [booking.status, booking.contractor_id, booking.pk])


def create_booking_assignment(booking, contractor):
    booking.contractor = contractor
    booking.status = Booking.Status.ASSIGNED
    save_job_status(booking)
    with connection.cursor() as cursor:
        cursor.execute("""INSERT INTO marketplace_bookingassignment
            (booking_id, contractor_id, status, created_at,
             attempt_number, ranking_snapshot)
            VALUES (%s, %s, %s, %s, 1, '{}'::jsonb)""",
            [booking.pk, contractor.pk, "ASSIGNED", timezone.now()])


def contractor_bookings(contractor):
    return Booking.objects.raw("SELECT * FROM marketplace_booking WHERE contractor_id = %s ORDER BY created_at DESC", [contractor.pk])


def lock_contractor_booking(pk, contractor):
    return next(iter(Booking.objects.raw("SELECT * FROM marketplace_booking WHERE id = %s AND contractor_id = %s FOR UPDATE", [pk, contractor.pk])), None)


def change_assignment_statuses(booking, statuses, new_status, contractor):
    with connection.cursor() as cursor:
        cursor.execute("""UPDATE marketplace_bookingassignment SET status = %s
            WHERE booking_id = %s AND contractor_id = %s AND status = ANY(%s)""",
            [new_status, booking.pk, contractor.pk, list(statuses)])
