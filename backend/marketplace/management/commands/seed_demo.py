from django.core.management.base import BaseCommand
from marketplace.models import Category, Service
class Command(BaseCommand):
    help = "Populate the local demo service catalog"
    def handle(self, *args, **kwargs):
        data = [
            ("Cleaning", "🧹", "Full home cleaning", "A thorough refresh for your living spaces, kitchen and bathrooms.", 1499, 180),
            ("Electrician", "💡", "Electrical repair", "Switches, sockets, lights and basic electrical troubleshooting.", 299, 60),
            ("Plumbing", "🔧", "Plumbing repair", "Fix leaking taps, clogged drains and minor water fittings.", 349, 60),
            ("AC repair", "❄️", "AC service and cleaning", "Routine indoor unit cleaning and performance inspection.", 599, 60),
            ("Carpentry", "🪵", "Furniture repair", "Door, hinge, cabinet and furniture adjustments.", 399, 60),
            ("Painting", "🎨", "Wall painting consultation", "A home visit to assess walls and provide a painting estimate.", 199, 45),
            ("Cleaning", "🧹", "Bathroom deep clean", "Deep cleaning of tiles, fixtures and surfaces.", 499, 60),
            ("AC repair", "❄️", "AC inspection", "Identify cooling issues and recommend the next steps.", 299, 45),
        ]
        for cat, icon, name, desc, price, mins in data:
            category, _ = Category.objects.get_or_create(name=cat, defaults={"icon":icon})
            Service.objects.update_or_create(name=name, defaults={"category":category,"description":desc,"price":price,"duration_minutes":mins,"active":True})
        self.stdout.write(self.style.SUCCESS("Demo services ready."))
