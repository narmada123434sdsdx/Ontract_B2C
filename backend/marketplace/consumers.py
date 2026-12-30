from channels.generic.websocket import AsyncJsonWebsocketConsumer


class PortalUpdatesConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        portal = self.scope.get("portal")
        user_id = self.scope.get("portal_user_id")
        if portal not in {"admin", "customer", "contractor"} or user_id is None:
            await self.close(code=4401)
            return

        self.group_name = f"portal.{portal}"
        await self.channel_layer.group_add(self.group_name, self.channel_name)
        await self.accept()

    async def disconnect(self, close_code):
        group_name = getattr(self, "group_name", None)
        if group_name:
            await self.channel_layer.group_discard(group_name, self.channel_name)

    async def receive_json(self, content, **kwargs):
        if isinstance(content, dict) and content.get("type") == "ping":
            await self.send_json({"type": "pong"})

    async def portal_changed(self, event):
        await self.send_json({
            "type": "portal.changed",
            "resource": event.get("resource", "data"),
        })
