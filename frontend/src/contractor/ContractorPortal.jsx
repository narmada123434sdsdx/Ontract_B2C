import ContractorDashboard from "./pages/ContractorDashboard";
import ContractorFinance from "./pages/ContractorFinance";
import ContractorProfile from "./pages/ContractorProfile";
import "./styles/contractor.css";
import React, { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { actions } from "./redux/contractorSlice";
import api from "./contractorApi";
import ContractorNavbar from "./components/ContractorNavbar";
import ContractorSidebar from "./components/ContractorSidebar";
import ContractorLogin from "./pages/ContractorLogin";
import ContractorSignup from "./pages/ContractorSignup";
import OtpVerification from "../shared/OtpVerification";
import NotificationBell from "../shared/NotificationBell";
import usePortalRealtime from "../shared/usePortalRealtime";

export default function ContractorPortal() {
    const dispatch = useDispatch();

    const user = useSelector(
        state => state.contractor.user
    );

    const setUser = value =>
        dispatch(actions.setUser(value));

    const jobs = useSelector(
        state => state.contractor.jobs
    );

    const setJobs = value =>
        dispatch(actions.setJobs(value));

    const [ready, setReady] = useState(false);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [filter, setFilter] = useState("ALL");
    const [section, setSection] = useState("JOBS");
    const [categories, setCategories] = useState([]);
    const [submitted, setSubmitted] = useState(false);
    const [otpChallenge, setOtpChallenge] = useState(null);
    const [finance, setFinance] = useState(null);

    const isSignup =
        window.location.pathname === "/contractor/signup";

    usePortalRealtime({
        portal: "contractor",
        enabled: ready && Boolean(user) && !isSignup,
        onChange: resource => {
            window.dispatchEvent(new CustomEvent("ontract:portal-data-changed", {
                detail: { resource },
            }));
            if (section === "PROFILE") {
                window.dispatchEvent(new Event("ontract:contractor-profile-changed"));
            } else {
                void load(true);
            }
        },
    });

    // Load contractor jobs
    async function load(silent = false) {
        if (!silent) setBusy(true);
        setError("");

        try {
            const [financeSummary, jobRows] = await Promise.all([
                api("contractor/finance/"),
                api("contractor/jobs/"),
            ]);
            setJobs(jobRows);
            setFinance(financeSummary);
        } catch (e) {
            setError(e.message);
        } finally {
            if (!silent) setBusy(false);
        }
    }

    // Restore contractor session
    useEffect(() => {
        Promise.all([
            api("contractor/session/"),

            isSignup
                ? api("categories/")
                : Promise.resolve([])
        ])
            .then(([r, rows]) => {
                setUser(r.user);
                setCategories(rows);

                if (r.user) {
                    history.replaceState(
                        null,
                        "",
                        "/contractor/dashboard"
                    );

                    load();
                }
            })
            .catch(e => setError(e.message))
            .finally(() => setReady(true));
    }, []);

    // Contractor login
    async function login(e) {
        e.preventDefault();

        setBusy(true);
        setError("");

        try {
            const r = await api(
                "contractor/login/",
                Object.fromEntries(
                    new FormData(e.currentTarget)
                )
            );

            if (r.challengeId) {
                setOtpChallenge(r);
                return;
            }

            setUser(r.user);

            history.replaceState(
                null,
                "",
                "/contractor/dashboard"
            );

            await load();

        } catch (e) {
            setError(e.message);
        } finally {
            setBusy(false);
        }
    }

    async function verifyOtp(event) {
        event.preventDefault();
        if (busy || !otpChallenge) return;
        setBusy(true);
        setError("");
        try {
            const data = new FormData(event.currentTarget);
            const result = await api("otp/verify/", {
                challengeId: otpChallenge.challengeId,
                otp: data.get("otp"),
            });
            setOtpChallenge(null);
            setUser(result.user);
            history.replaceState(null, "", "/contractor/dashboard");
            await load();
        } catch (requestError) {
            setError(requestError.message);
        } finally {
            setBusy(false);
        }
    }

    async function resendOtp() {
        if (busy || !otpChallenge) return;
        setBusy(true);
        setError("");
        try {
            setOtpChallenge(await api("otp/resend/", {
                challengeId: otpChallenge.challengeId,
            }));
        } catch (requestError) {
            setError(requestError.message);
        } finally {
            setBusy(false);
        }
    }

    // Contractor registration with multiple categories
    async function signup(e) {
        e.preventDefault();

        if (busy) return;

        const form = new FormData(e.currentTarget);

        const data = Object.fromEntries(form);

        // Collect ALL selected category IDs
        data.category_ids = form
            .getAll("category_ids")
            .map(Number);

        if (!data.category_ids.length) {
            setError(
                "Select at least one service category."
            );
            return;
        }

        setBusy(true);
        setError("");

        try {
            await api(
                "contractor/register/",
                data
            );

            setSubmitted(true);

        } catch (e) {
            setError(e.message);
        } finally {
            setBusy(false);
        }
    }

    // Accept, reject or complete assigned job
    async function action(id, action) {
        if (
            !window.confirm(
                "Do you want to " + action + " this job?"
            )
        ) return;

        setBusy(true);
        setError("");

        try {
            await api(
                "contractor/jobs/" + id + "/action/",
                { action }
            );

            await load();

        } catch (e) {
            setError(e.message);
        } finally {
            setBusy(false);
        }
    }

    // Contractor logout
    async function logout() {
        try {
            await api("logout/", {});

            setUser(null);
            setJobs([]);

            history.replaceState(
                null,
                "",
                "/contractor/login"
            );

        } catch (e) {
            setError(e.message);
        }
    }

    // Loading state
    if (!ready) {
        return (
            <div className="ad-login">
                Loading contractor portal…
            </div>
        );
    }

    // Login and registration
    if (!user) {
        return isSignup ? (
            <ContractorSignup
                categories={categories}
                signup={signup}
                error={error}
                busy={busy}
                submitted={submitted}
            />
        ) : (
            otpChallenge ? (
                <div className="ad-login">
                    <div className="ad-login-card">
                        <OtpVerification
                            challenge={otpChallenge}
                            verify={verifyOtp}
                            resend={resendOtp}
                            cancel={() => { setOtpChallenge(null); setError(""); }}
                            error={error}
                            busy={busy}
                        />
                    </div>
                </div>
            ) : (
                <ContractorLogin
                    login={login}
                    error={error}
                    busy={busy}
                />
            )
        );
    }

    // Filter contractor assignments
    const visible = jobs.filter(
        j => filter === "ALL" || j.status === filter
    );

    // Contractor dashboard
    return (
        <div className="ad-shell">

            <ContractorSidebar
                section={section}
                setSection={setSection}
                filter={filter}
                setFilter={setFilter}
            />

            <div className="ad-work">

                <div className="oc-portal-notification-header">
                    <div className="oc-portal-nav">
                <ContractorNavbar
                    user={user}
                    busy={busy}
                    logout={logout}
                />
                    </div>
                    <NotificationBell
                        key={user.id || user.username}
                        role="contractor"
                        api={api}
                        onNavigate={(item) => {
                            setSection(["PROFILE", "FINANCE", "JOBS"].includes(item.section) ? item.section : "JOBS");
                            setFilter("ALL");
                            load();
                        }}
                    />
                </div>

                {section === "PROFILE" ? <ContractorProfile onRefresh={load} /> : section === "FINANCE" ? <ContractorFinance
                    finance={finance}
                    jobs={jobs}
                    busy={busy}
                    load={load}
                /> : <ContractorDashboard
                    load={load}
                    busy={busy}
                    error={error}
                    jobs={jobs}
                    canWork={finance?.can_work}
                    finance={finance}
                    setFilter={setFilter}
                    filter={filter}
                    visible={visible}
                    action={action}
                />}

            </div>

        </div>
    );
}
