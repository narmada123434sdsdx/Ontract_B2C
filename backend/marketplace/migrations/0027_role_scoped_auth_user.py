from django.db import migrations


def add_role_scoped_auth_identity(apps, schema_editor):
    """Add durable account roles and replace global username/email uniqueness."""
    with schema_editor.connection.cursor() as cursor:
        cursor.execute(
            "ALTER TABLE auth_user "
            "ADD COLUMN role varchar(16) NOT NULL DEFAULT 'customer'"
        )
        cursor.execute(
            """UPDATE auth_user AS u SET role = 'admin'
               WHERE u.is_staff OR u.is_superuser OR EXISTS (
                   SELECT 1 FROM marketplace_admin AS a WHERE a.user_id = u.id
               )"""
        )
        cursor.execute(
            """UPDATE auth_user AS u SET role = 'contractor'
               WHERE u.role <> 'admin' AND (
                   EXISTS (
                       SELECT 1 FROM marketplace_contractor AS c
                       WHERE c.user_id = u.id
                   ) OR EXISTS (
                       SELECT 1 FROM marketplace_contractorapplication AS a
                       WHERE a.user_id = u.id
                   )
               )"""
        )

        # Previous releases generated a hash-like username to avoid collisions
        # between portal roles. Restore the submitted email now that role is a
        # first-class part of the identity key.
        cursor.execute("ALTER TABLE auth_user DROP CONSTRAINT auth_user_username_key")
        cursor.execute(
            """UPDATE auth_user
               SET username = lower(email)
               WHERE role IN ('customer', 'contractor')
                 AND email <> ''
                 AND username ~ '^(customer|contractor)_[0-9a-f]{64}(_[0-9]+)?$'"""
        )
        cursor.execute(
            """ALTER TABLE auth_user
               ADD CONSTRAINT auth_user_role_valid
               CHECK (role IN ('admin', 'customer', 'contractor'))"""
        )
        cursor.execute(
            """CREATE UNIQUE INDEX auth_user_username_role_uq
               ON auth_user (username, role)"""
        )
        cursor.execute(
            """CREATE UNIQUE INDEX auth_user_role_email_uq
               ON auth_user (role, lower(email))
               WHERE email <> ''"""
        )


class Migration(migrations.Migration):

    dependencies = [
        ('marketplace', '0026_auto_assignment_worker_heartbeat'),
    ]

    operations = [
        # Intentionally irreversible: after role sharing is used, reverting to
        # global username uniqueness would reject valid customer/contractor/admin
        # identities that share an email address.
        migrations.RunPython(add_role_scoped_auth_identity),
    ]
