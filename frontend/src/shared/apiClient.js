
import { store } from "../redux/store";
import { clearSession } from "../redux/authActions";

const credentials =
    /^(?:login|register|admin\/login|contractor\/login|otp\/verify|otp\/resend)\/$/;

const sessionEndpoint =
    /^(?:(?:admin|contractor)\/)?session\/$/;

const publicCatalog =
    /^(categories|services|services\/featured|homepage\/banners)\/$/;


// Identify the current portal
const pathname = window.location.pathname;

const portal = /^\/admin(?:\/|$)/.test(pathname)
    ? "admin"
    : /^\/contractor(?:\/|$)/.test(pathname)
        ? "contractor"
        : "customer";


// Separate API paths for each portal
const portalPath = path =>
    portal === "customer"
        ? path
        : portal + "/" + path;


// Separate authentication channels
const channel = typeof BroadcastChannel === "undefined"
    ? null
    : new BroadcastChannel("ontract-auth-" + portal);

let sessionId = null;
let generation = 0;
let refreshInFlight;


// Clear current portal authentication
function clearAuthentication() {
    sessionId = null;
    generation++;

    store.dispatch(clearSession());
}


channel?.addEventListener(
    "message",
    clearAuthentication
);


// Prevent simultaneous authentication operations
function withAuthLock(operation) {
    return navigator.locks
        ? navigator.locks.request(
            "ontract-auth",
            operation
        )
        : operation();
}


// Get CSRF token
function csrfToken() {
    return document.cookie
        .split("; ")
        .find(cookie =>
            cookie.startsWith("csrftoken=")
        )
        ?.slice(10);
}


// Common API request function
// Supports both JSON and multipart file uploads
async function request(
    path,
    data,
    expectedSession
) {
    const headers = {};

    // Detect multipart FormData requests
    const isFormData =
        typeof FormData !== "undefined" &&
        data instanceof FormData;

    // Preserve session verification
    if (expectedSession) {
        headers["X-Ontract-Session"] =
            expectedSession;
    }

    if (data !== undefined) {

        // Set JSON content type only for normal requests.
        // For FormData, the browser automatically sets
        // multipart/form-data with the correct boundary.
        if (!isFormData) {
            headers["Content-Type"] =
                "application/json";
        }

        // CSRF protection for both JSON and file uploads
        headers["X-CSRFToken"] =
            csrfToken() || "";
    }

    const response = await fetch(
        "/api/" + path,
        {
            credentials: "same-origin",
            cache: "no-store",
            headers,

            ...(data === undefined
                ? {}
                : {
                    method: "POST",

                    // Send files directly without JSON conversion
                    body: isFormData
                        ? data
                        : JSON.stringify(data)
                })
        }
    );

    const json = await response
        .json()
        .catch(() => null);

    if (!response.ok) {

        const error = new Error(
            json?.detail ||
            (
                json &&
                Object.values(json)
                    .flat()
                    .join(" ")
            ) ||
            (
                response.status === 403
                    ? "Request forbidden. Reload the page and try again."
                    : "Request failed."
            )
        );

        error.status = response.status;
        error.code = json?.code;

        throw error;
    }

    if (json === null) {
        throw new Error(
            "The server returned an unexpected response."
        );
    }

    return json;
}


// Automatic JWT refresh
function refresh(expected = null) {

    if (!refreshInFlight) {

        refreshInFlight = withAuthLock(
            async () => {

                try {

                    return await request(
                        portalPath("refresh/"),
                        {},
                        expected
                    );

                } catch (error) {

                    if (
                        error.status !== 409 ||
                        error.code === "session_changed"
                    ) {
                        throw error;
                    }

                    await new Promise(resolve =>
                        setTimeout(resolve, 250)
                    );

                    return request(
                        portalPath("refresh/"),
                        {},
                        expected
                    );
                }
            }
        ).finally(() => {
            refreshInFlight = null;
        });
    }

    return refreshInFlight;
}


// Restore session after page refresh
async function restore(path) {

    const version = generation;

    let result = await request(path);

    if (result.canRefresh) {

        try {

            await refresh();

            result = await request(path);

        } catch (error) {

            if (error.status !== 401) {
                throw error;
            }
        }
    }

    if (version !== generation) {
        return { user: null };
    }

    sessionId = result.sessionId || null;

    return result;
}


// Main API client
export default async function api(path, data) {

    // Restore customer, admin or contractor session
    if (sessionEndpoint.test(path)) {
        return restore(path);
    }


    // Login, registration and logout
    if (
        credentials.test(path) ||
        path === "logout/"
    ) {

        const expected =
            path === "logout/"
                ? sessionId
                : null;

        return withAuthLock(async () => {

            if (!csrfToken()) {
                await request(
                    portalPath("session/")
                );
            }

            try {

                const result = await request(
                    path === "logout/"
                        ? portalPath(path)
                        : path,
                    data,
                    expected
                );

                clearAuthentication();

                sessionId =
                    result.sessionId || null;

                channel?.postMessage("changed");

                return result;

            } catch (error) {

                if (
                    error.code === "session_changed" &&
                    sessionId === expected
                ) {
                    clearAuthentication();
                }

                throw error;
            }
        });
    }


    // Contractor registration
    if (path === "contractor/register/") {

        if (!csrfToken()) {
            await request(
                portalPath("session/")
            );
        }

        return request(path, data);
    }


    // Public categories, services and featured services
    if (publicCatalog.test(path)) {
        return request(path, data);
    }


    // Protected API requests
    const expected = sessionId;

    if (!expected) {
        throw new Error(
            "Please sign in again."
        );
    }

    const version = generation;

    try {

        let result;

        try {

            result = await request(
                path,
                data,
                expected
            );

        } catch (error) {

            // Refresh access token when expired
            if (
                error.status !== 401 ||
                version !== generation
            ) {
                throw error;
            }

            const refreshed =
                await refresh(expected);

            if (
                refreshed.sessionId !== expected ||
                version !== generation
            ) {

                throw Object.assign(
                    new Error(
                        "Your session changed. Please sign in again."
                    ),
                    {
                        code: "session_changed"
                    }
                );
            }


            // Retry original API request.
            // Supports both JSON and FormData requests.
            result = await request(
                path,
                data,
                expected
            );
        }

        if (version !== generation) {
            throw new Error(
                "Your session changed. Please sign in again."
            );
        }

        return result;

    } catch (error) {

        if (
            version === generation &&
            (
                error.status === 401 ||
                error.code === "session_changed"
            )
        ) {
            clearAuthentication();
        }

        throw error;
    }
}
