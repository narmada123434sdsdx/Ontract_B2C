import React, {useEffect, useState} from "react";
import api from "../customerApi";
import "../styles/cart.css";

const zonedDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit"
});
export function dateInIndia(offset = 0) {
  const parts = Object.fromEntries(zonedDate.formatToParts(Date.now()+offset*86400000)
    .map(p => [p.type, p.value]));
  return parts.year+"-"+parts.month+"-"+parts.day;
}

export function slotLabel(value) {
  if (!value) return "";
  const [h, m] = value.split(":").map(Number);
  return (h%12 || 12)+(m?":"+String(m).padStart(2,"0"):"")+" "+(h<12?"AM":"PM");
}

export function durationLabel(value) {
  const total = Math.max(0,Math.round(Number(value)||0));
  const h = Math.floor(total/60), m = total%60;
  return [h ? h+(h===1?" hr":" hrs") : "", m ? m+" min" : ""].filter(Boolean).join(" ") || "0 min";
}

function minuteOfDay(value) {
  const [hours, minutes] = String(value).split(":").map(Number);
  return hours * 60 + minutes;
}

// Server permits same-day service windows only. An appointment can start
// exactly when another ends. Compare full duration, not just start times.
export function slotConflicts(day, time, duration, blocked = []) {
  if (!time) return false;
  const start = minuteOfDay(time), end = start + Number(duration);
  return blocked.some(other => {
    if (other.date !== day || !other.time) return false;
    const otherStart = minuteOfDay(other.time);
    const otherEnd = otherStart + Number(other.duration);
    return start < otherEnd && otherStart < end;
  });
}

export function endTimeLabel(time, duration) {
  if (!time) return "";
  const end = minuteOfDay(time) + Number(duration);
  const h = Math.floor(end / 60);
  return slotLabel(String(h).padStart(2,"0")+":"+String(end%60).padStart(2,"0"));
}

export default function ServiceSlotPicker({service, value, onChange, busy=false, dateName, timeName, blocked=[]}) {
  const day = value?.date || dateInIndia();
  const time = value?.time || "";
  const [response, setResponse] = useState(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const selected = response?.date === day && response?.service === service.id ? response : null;

  useEffect(() => {
    let active = true;
    setResponse(null);
    setError("");
    api("services/"+service.id+"/slots/?date="+encodeURIComponent(day))
      .then(result => {if (active) setResponse(result);})
      .catch(e => {if (active) setError(e.message);});
    return () => {active=false;};
  }, [service.id, day, refresh]);

  const duration = selected?.duration_minutes ?? service.duration_minutes;
  const conflicts = candidate => slotConflicts(day, candidate, duration, blocked);
  // Render only available, hourly, non-overlapping arrival times.
  const available = selected?.slots?.filter(s =>
    s.available && minuteOfDay(s.time) % 60 === 0 && !conflicts(s.time)
  ) || [];
  const valid = !!time && available.some(s => s.time === time);
  return (
    <div className="on-slot-picker">
      <label>Service date
        <input type="date" value={day} min={dateInIndia()} max={dateInIndia(30)}
          disabled={busy} onChange={e => {if (e.target.value) onChange({date:e.target.value,time:""});}}/>
      </label>
      {dateName && <input type="hidden" name={dateName} value={day}/>}
      {timeName && <input type="hidden" name={timeName} value={valid?time:""}/>}
      <div className="on-slot-header">
        <strong>Available hourly time slots (IST)</strong>
        <button type="button" className="text-button" disabled={busy} onClick={()=>{
          onChange({date:day,time:""});setRefresh(n=>n+1);
        }}>Refresh slots</button>
      </div>
      {error ? <p className="error" role="alert">{error}</p> :
        !selected ? <p role="status" className="muted">Checking contractor availability…</p> :
        <>
          {available.length ? (
            <div className="on-slot-grid" aria-label="Select arrival time">
              {available.map(s=><button key={s.time} type="button" disabled={busy}
                style={{textDecoration:"none"}}
                className={"on-slot"+(valid&&time===s.time?" selected":"")}
                aria-pressed={valid&&time===s.time}
                onClick={()=>onChange({date:day,time:s.time,duration})}>{slotLabel(s.time)}</button>)}
            </div>
          ) : (
            <p className="muted" role="status">No available slots. Choose another date or change another service's time.</p>
          )}
          {!!time&&!valid&&<p className="muted" role="status">Please select a new time.</p>}
        </>
      }
      <small>{valid&&<>Expected finish: {endTimeLabel(time,duration)}. </>}Estimated service duration: {durationLabel(duration)}. Slot is not reserved until admin assignment.</small>
    </div>
  );
}
