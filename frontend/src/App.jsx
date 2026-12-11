import React from "react";
import AdminPortal from "./admin/AdminPortal";
import ContractorPortal from "./contractor/ContractorPortal";
import CustomerPortal from "./customer/CustomerPortal";
export default function App(){ const path=window.location.pathname; return /^\/admin(?:\/|$)/.test(path)?<div className="admin-portal"><AdminPortal/></div>:/^\/contractor(?:\/|$)/.test(path)?<div className="contractor-portal"><ContractorPortal/></div>:<div className="customer-portal"><CustomerPortal/></div>; }
