import ContractorDashboard from "./pages/ContractorDashboard";
import "./styles/contractor.css";
import React, {useEffect, useState, useRef} from "react";
import {useDispatch, useSelector} from "react-redux";
import {actions} from "./redux/contractorSlice";
import api from "./contractorApi";
import ContractorNavbar from "./components/ContractorNavbar";
import ContractorSidebar from "./components/ContractorSidebar";
import ContractorLogin from "./pages/ContractorLogin";
export default function ContractorPortal(){
    const dispatch = useDispatch();
    const user = useSelector(state => state.contractor.user);
    const setUser = value => dispatch(actions.setUser(value));
    const jobs = useSelector(state => state.contractor.jobs);
    const setJobs = value => dispatch(actions.setJobs(value));
    const [ready, setReady] = useState(false), [error, setError] = useState(""), [busy, setBusy] = useState(false), [filter, setFilter] = useState("ALL");
  async function load(){setBusy(true);setError("");try{setJobs(await api("contractor/jobs/"));}catch(e){setError(e.message);}finally{setBusy(false);}}
  useEffect(()=>{api("contractor/session/").then(r=>{setUser(r.user);if(r.user){history.replaceState(null,"","/contractor/dashboard");load();}}).catch(e=>setError(e.message)).finally(()=>setReady(true));},[]);
  async function login(e){e.preventDefault();setBusy(true);setError("");try{const r=await api("contractor/login/",Object.fromEntries(new FormData(e.currentTarget)));setUser(r.user);history.replaceState(null,"","/contractor/dashboard");await load();}catch(e){setError(e.message);}finally{setBusy(false);}}
  async function action(id,action){if(!window.confirm("Do you want to "+action+" this job?"))return;setBusy(true);setError("");try{await api("contractor/jobs/"+id+"/action/",{action});await load();}catch(e){setError(e.message);}finally{setBusy(false);}}
  async function logout(){try{await api("logout/",{});setUser(null);setJobs([]);history.replaceState(null,"","/contractor/login");}catch(e){setError(e.message);}}
  if(!ready)return <div className="ad-login">Loading contractor portal…</div>;
  if(!user)return <ContractorLogin login={login} error={error} busy={busy} />;
  const visible=jobs.filter(j=>filter==="ALL"||j.status===filter);
  return <div className="ad-shell"><ContractorSidebar filter={filter} setFilter={setFilter} /><div className="ad-work"><ContractorNavbar user={user} busy={busy} logout={logout} /><ContractorDashboard load={load} busy={busy} error={error} jobs={jobs} setFilter={setFilter} filter={filter} visible={visible} action={action} /></div></div>;
}
