from django.db import migrations, models
from django.utils import timezone


def prepare_active_codes(apps, schema_editor):
    if schema_editor.connection.vendor == "postgresql":
        schema_editor.execute("SET CONSTRAINTS ALL IMMEDIATE")
    codes = apps.get_model("marketplace", "LoginOTPChallenge").objects.using(
        schema_editor.connection.alias
    )
    codes.filter(
        models.Q(verified=True) | models.Q(consumed_at__isnull=False)
        | models.Q(expires_at__lte=timezone.now())
    ).delete()
    seen = set()
    for code in codes.select_related("user").order_by("-created_at").iterator():
        key = (code.user_id, code.portal)
        email = code.user.email.strip()
        if key in seen or not email:
            code.delete()
            continue
        seen.add(key)
        codes.filter(pk=code.pk).update(email=email, otp_hash=code.otp_hash if code.email_sent else "")



class Migration(migrations.Migration):
    dependencies = [
        ("marketplace", "0012_loginotpchallenge_email_sent"),
    ]

    operations = [
        migrations.AddField(
            model_name="loginotpchallenge", name="email",
            field=models.EmailField(max_length=254, default=""), preserve_default=False,
        ),
        migrations.RunPython(prepare_active_codes, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="loginotpchallenge", name="otp_hash",
            field=models.CharField(max_length=64, blank=True),
        ),
        migrations.AddConstraint(
            model_name="loginotpchallenge",
            constraint=models.UniqueConstraint(fields=("user", "portal"), name="unique_login_otp_per_portal"),
        ),
        migrations.AlterModelTable(
            name="loginotpchallenge",
            table="otp_codes_t",
        ),
        migrations.RemoveField(
            model_name="loginotpchallenge",
            name="verified",
        ),
        migrations.RemoveField(
            model_name="loginotpchallenge",
            name="consumed_at",
        ),
    ]
