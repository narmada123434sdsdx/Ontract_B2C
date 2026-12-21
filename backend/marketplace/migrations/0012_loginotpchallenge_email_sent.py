from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("marketplace", "0011_loginotpchallenge"),
    ]

    operations = [
        migrations.AddField(
            model_name="loginotpchallenge",
            name="email_sent",
            field=models.BooleanField(default=False),
        ),
    ]
