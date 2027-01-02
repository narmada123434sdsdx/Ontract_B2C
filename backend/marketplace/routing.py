from django.urls import path

from .consumers import PortalUpdatesConsumer

websocket_urlpatterns = [
    path("ws/admin/", PortalUpdatesConsumer.as_asgi()),
    path("ws/customer/", PortalUpdatesConsumer.as_asgi()),
    path("ws/contractor/", PortalUpdatesConsumer.as_asgi()),
]
