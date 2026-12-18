import React, {useState} from "react";
import ServiceSlotPicker, {slotLabel,dateInIndia,slotConflicts,endTimeLabel,durationLabel} from "./ServiceSlotPicker";
import "../styles/cart.css";

export default function CartPage({
  items, unavailable, loading, user, rupees, busy,
  remove, clearUnavailable, continueShopping, signIn, submit
}) {
  const [selections,setSelections] = useState({});
  const [expanded,setExpanded] = useState({});
  const [error,setError] = useState("");
  const groups = [...items.reduce((map,item)=>{
    const id=item.category?.id ?? "other";
    if(!map.has(id)) map.set(id,{name:item.category?.name ?? "Services",items:[]});
    map.get(id).items.push(item);
    return map;
  },new Map()).values()];
  const total = items.reduce((sum,item)=>sum+Math.round(Number(item.price)*100),0)/100;
  const estimatedDuration = item => Number(selections[item.id]?.duration ?? item.duration_minutes);
  const totalDuration = items.reduce((sum,item)=>sum+estimatedDuration(item),0);
  const schedule = items.filter(s=>selections[s.id]?.time).map(s=>({
    id:s.id, name:s.name, date:selections[s.id].date, time:selections[s.id].time,
    duration:Number(selections[s.id].duration ?? s.duration_minutes)
  }));
  const blockedFor = id => schedule.filter(s=>s.id!==id);
  const selectedCount = schedule.filter(s=>!slotConflicts(s.date,s.time,s.duration,blockedFor(s.id))).length;
  const conflicting = schedule.find(s=>slotConflicts(s.date,s.time,s.duration,blockedFor(s.id)));

  function chooseSlot(item, value) {
    const duration=Number(value.duration ?? item.duration_minutes);
    if (value.time && slotConflicts(value.date,value.time,duration,blockedFor(item.id))) {
      setError("Choose a time that does not overlap another service.");
      return;
    }
    setError("");
    setSelections(old=>({...old,[item.id]:value}));
  }

  function checkout(e) {
    e.preventDefault();
    setError("");
    // Validate the actual form fields, including refreshed/unavailable slots.
    const form = new FormData(e.currentTarget);
    const missing = items.find(s=>!form.get("date-"+s.id)||!form.get("time-"+s.id));
    if(missing) {
      setExpanded(old=>({...old,[missing.id]:true}));
      setError("Select an available date and time for "+missing.name+".");
      return;
    }
    const submitted = items.map(s=>({
      id:s.id, date:String(form.get("date-"+s.id)), time:String(form.get("time-"+s.id)),
      duration:Number(selections[s.id]?.duration ?? s.duration_minutes)
    }));
    if(submitted.some(s=>slotConflicts(s.date,s.time,s.duration,submitted.filter(o=>o.id!==s.id)))) {
      setError("Services in one order cannot overlap. Choose separate times.");
      return;
    }
    submit(e);
  }

  return <section className="service-cart">
    <div className="cart-heading">
      <div><h1>Your service cart</h1><p className="muted">{items.length} service{items.length===1?"":"s"} · {groups.length} categor{groups.length===1?"y":"ies"}</p></div>
      <button type="button" className="outline" disabled={busy} onClick={continueShopping}>Add more services</button>
    </div>
    {loading ? <p role="status">Loading your cart…</p> :
    !items.length&&!unavailable ? <div className="empty">Your cart is empty.<button className="primary" onClick={continueShopping}>Explore services</button></div> :
    <form className="cart-layout" onSubmit={checkout}>
      <div className="cart-main">
        {!!unavailable&&<div className="error" role="alert">{unavailable} selected service(s) are unavailable.
          <button type="button" className="outline" disabled={busy} onClick={clearUnavailable}>Remove unavailable services</button>
        </div>}
        {groups.map(group=><section key={group.name} className="cart-category-group">
          <div className="cart-group-heading"><h2>{group.name}</h2><span>{group.items.length} service{group.items.length===1?"":"s"} · Approx. {durationLabel(group.items.reduce((sum,item)=>sum+estimatedDuration(item),0))}</span></div>
          {group.items.map(item=><article className="cart-item" key={item.id}>
            <div className="cart-item-head">
              <div className="cart-category-icon" aria-hidden="true">{item.category?.icon||"✦"}</div>
              <div className="cart-item-name"><h3>{item.name}</h3><small>Estimated duration: {durationLabel(estimatedDuration(item))}</small></div>
              <div className="cart-item-price"><strong>{rupees(item.price)}</strong>
                <button type="button" className="text-button" disabled={busy} onClick={()=>{remove(item.id);setSelections(old=>{const next={...old};delete next[item.id];return next;});}}>Remove</button>
              </div>
            </div>
            {user&&<div className="cart-slot-toggle">
              <div><b>{selections[item.id]?.time?selections[item.id].date+" · "+slotLabel(selections[item.id].time)+" – "+endTimeLabel(selections[item.id].time,selections[item.id].duration??item.duration_minutes):"Select service slot"}</b>
                <small>{selections[item.id]?.time?"Expected service window":"Choose a time that does not overlap other selected services."}</small></div>
              <button type="button" className="outline" disabled={busy} aria-expanded={!!expanded[item.id]}
                onClick={()=>setExpanded(s=>({...s,[item.id]:!s[item.id]}))}>{expanded[item.id]?"Hide slots":selections[item.id]?.time?"Change":"Select"}</button>
            </div>}
            {user&&<div hidden={!expanded[item.id]}>
              <ServiceSlotPicker service={item} value={selections[item.id]||{date:dateInIndia(),time:""}}
                onChange={v=>chooseSlot(item,v)} blocked={blockedFor(item.id)}
                dateName={"date-"+item.id} timeName={"time-"+item.id} busy={busy}/>
            </div>}
          </article>)}
        </section>)}
        {!!items.length&&user&&<article className="cart-address">
          <h2>Service address</h2>
          <label>Address<textarea name="address" minLength={10} maxLength={300} placeholder="House, street, city, PIN" required disabled={busy}/></label>
          <label>Mobile number<input name="phone" type="tel" inputMode="numeric" pattern="[0-9]{10}" maxLength={10} required disabled={busy}/></label>
          <small>Same address for all services.</small>
        </article>}
      </div>
      <aside className="cart-summary">
        <h2>Order summary</h2>
        {items.map(item=><div className="cart-total-row" key={item.id}><span>{item.name}</span><strong>{rupees(item.price)}</strong></div>)}
        <div className="cart-total-row"><span>Total service duration</span><strong>Approx. {durationLabel(totalDuration)}</strong></div>
        <small>Total work time excludes any gaps between appointments.</small>
        <div className="cart-total-row cart-grand-total"><strong>Total</strong><strong>{rupees(total)}</strong></div>
        {user?<><p className="muted">{selectedCount} of {items.length} service times selected</p>
          {(error||conflicting)&&<p className="error" role="alert">{error||"Selected services overlap. Change one of the times."}</p>}
          <button className="primary" type="submit" disabled={busy||!items.length||!!unavailable||selectedCount!==items.length}>
            {busy?"Creating bookings…":"Confirm bookings"}
          </button>
        </>:<button className="primary" type="button" onClick={signIn}>Sign in to select slots</button>}
        <small>One order, separate non-overlapping service appointments. Availability is checked again at submission and assignment. Payment after each service is completed.</small>
      </aside>
    </form>}
  </section>;
}
