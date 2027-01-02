import { useEffect, useRef } from "react";
import api from "./apiClient";

export default function usePortalRealtime({ portal, enabled, onChange, onConnectionChange }) {
  const onChangeRef = useRef(onChange);
  const onConnectionChangeRef = useRef(onConnectionChange);
  onChangeRef.current = onChange;
  onConnectionChangeRef.current = onConnectionChange;

  useEffect(() => {
    if (!enabled) return undefined;

    let disposed = false;
    let connecting = false;
    let socket = null;
    let reconnectTimer = null;
    let heartbeatTimer = null;
    let updateTimer = null;
    let pendingResource = "data";
    let reconnectDelay = 1000;

    function scheduleUpdate(resource = "connected") {
      pendingResource = resource;
      if (updateTimer) return;
      updateTimer = window.setTimeout(() => {
        updateTimer = null;
        if (!disposed) onChangeRef.current?.(pendingResource);
      }, 120);
    }

    function reconnect() {
      if (disposed || reconnectTimer) return;
      const delay = reconnectDelay + Math.floor(Math.random() * 300);
      reconnectDelay = Math.min(reconnectDelay * 2, 30_000);
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        void connect();
      }, delay);
    }

    async function connect() {
      if (disposed || connecting) return;
      connecting = true;
      try {
        const sessionPath = portal === "customer" ? "session/" : `${portal}/session/`;
        const session = await api(sessionPath);
        connecting = false;
        if (disposed || !session?.user) return;
        const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
        socket = new WebSocket(`${protocol}//${window.location.host}/ws/${portal}/`);
        socket.onopen = () => {
          reconnectDelay = 1000;
          onConnectionChangeRef.current?.(true);
          scheduleUpdate();
          heartbeatTimer = window.setInterval(() => {
            if (socket?.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ type: "ping" }));
            }
          }, 25_000);
        };
        socket.onmessage = event => {
          try {
            const message = JSON.parse(event.data);
            if (message?.type === "portal.changed") scheduleUpdate(message.resource);
          } catch {
            // Ignore malformed frames without dropping a healthy connection.
          }
        };
        socket.onclose = () => {
          window.clearInterval(heartbeatTimer);
          heartbeatTimer = null;
          if (disposed) return;
          onConnectionChangeRef.current?.(false);
          reconnect();
        };
        socket.onerror = () => socket?.close();
      } catch {
        connecting = false;
        if (!disposed) {
          onConnectionChangeRef.current?.(false);
          reconnect();
        }
      }
    }

    function resume() {
      if (document.visibilityState !== "visible") return;
      if (socket?.readyState === WebSocket.OPEN) scheduleUpdate("resume");
      else if (!socket || socket.readyState === WebSocket.CLOSED) void connect();
    }

    void connect();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("focus", resume);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("focus", resume);
      window.clearTimeout(reconnectTimer);
      window.clearTimeout(updateTimer);
      window.clearInterval(heartbeatTimer);
      socket?.close(1000, "Portal closed");
    };
  }, [enabled, portal]);
}
