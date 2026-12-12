import { store } from "../redux/store";
import { clearSession } from "../redux/authActions";

const credentials = /^(?:login|register|admin\/login|contractor\/login)\/$/;
const sessionEndpoint = /^(?:(?:admin|contractor)\/)?session\/$/;
const publicCatalog = /^(categories|services)\/$/;
const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("ontract-auth");
let sessionId = null;
let generation = 0;
let refreshInFlight;

function clearAuthentication() {
    sessionId = null;
    generation++;
    store.dispatch(clearSession());
}

channel?.addEventListener("message", clearAuthentication);

function withAuthLock(operation) {
    return navigator.locks ? navigator.locks.request("ontract-auth", operation) : operation();
}

function csrfToken() {
    return document.cookie.split("; ").find(cookie => cookie.startsWith("csrftoken="))?.slice(10);
}

async function request(path, data, expectedSession) {
    const headers = {};
    if (expectedSession) headers["X-Ontract-Session"] = expectedSession;
    if (data !== undefined) {
        headers["Content-Type"] = "application/json";
        headers["X-CSRFToken"] = csrfToken() || "";
    }
    const response = await fetch("/api/" + path, {
        credentials: "same-origin",
        cache: "no-store",
        headers,
        ...(data === undefined ? {} : { method: "POST", body: JSON.stringify(data) }),
    });
    const json = await response.json().catch(() => null);
    if (!response.ok) {
        const error = new Error(json?.detail || (json && Object.values(json).flat().join(" "))
            || (response.status === 403 ? "Request forbidden. Reload the page and try again." : "Request failed."));
        error.status = response.status;
        error.code = json?.code;
        throw error;
    }
    if (json === null) throw new Error("The server returned an unexpected response.");
    return json;
}

function refresh(expected = null) {
    if (!refreshInFlight) {
        refreshInFlight = withAuthLock(async () => {
            try {
                return await request("refresh/", {}, expected);
            } catch (error) {
                if (error.status !== 409 || error.code === "session_changed") throw error;
                // An older browser without Web Locks can lose a refresh race in another tab.
                await new Promise(resolve => setTimeout(resolve, 250));
                return request("refresh/", {}, expected);
            }
        }).finally(() => { refreshInFlight = null; });
    }
    return refreshInFlight;
}

async function restore(path) {
    const version = generation;
    let result = await request(path);
    if (result.canRefresh) {
        try {
            await refresh();
            result = await request(path);
        } catch (error) {
            if (error.status !== 401) throw error;
        }
    }
    if (version !== generation) return { user: null };
    sessionId = result.sessionId || null;
    return result;
}

export default async function api(path, data) {
    if (sessionEndpoint.test(path)) return restore(path);
    if (credentials.test(path) || path === "logout/") {
        const expected = path === "logout/" ? sessionId : null;
        return withAuthLock(async () => {
            if (!csrfToken()) await request("session/");
            try {
                const result = await request(path, data, expected);
                clearAuthentication();
                sessionId = result.sessionId || null;
                channel?.postMessage("changed");
                return result;
            } catch (error) {
                if (error.code === "session_changed" && sessionId === expected) clearAuthentication();
                throw error;
            }
        });
    }
    if (path === "contractor/register/") {
        if (!csrfToken()) await request("session/");
        return request(path, data);
    }
    if (publicCatalog.test(path)) return request(path, data);

    const expected = sessionId;
    if (!expected) throw new Error("Please sign in again.");
    const version = generation;
    try {
        let result;
        try {
            result = await request(path, data, expected);
        } catch (error) {
            if (error.status !== 401 || version !== generation) throw error;
            const refreshed = await refresh(expected);
            if (refreshed.sessionId !== expected || version !== generation) {
                throw Object.assign(new Error("Your session changed. Please sign in again."), { code: "session_changed" });
            }
            result = await request(path, data, expected);
        }
        if (version !== generation) throw new Error("Your session changed. Please sign in again.");
        return result;
    } catch (error) {
        if (version === generation && (error.status === 401 || error.code === "session_changed")) {
            clearAuthentication();
        }
        throw error;
    }
}
