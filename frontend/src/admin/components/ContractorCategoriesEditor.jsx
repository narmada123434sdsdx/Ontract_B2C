import React, {useState} from "react";
import api from "../adminApi";

export default function ContractorCategoriesEditor({contractor, onSaved}) {
    const [open, setOpen] = useState(false);
    const [categories, setCategories] = useState([]);
    const [selected, setSelected] = useState([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function edit() {
        setOpen(true);
        setBusy(true);
        setError("");
        setCategories([]);
        setSelected((contractor.category_ids || [contractor.category_id]).map(Number));
        try {
            const rows = await api("admin/categories/");
            setCategories(rows);
        } catch (e) {
            setError(e.message);
        } finally {
            setBusy(false);
        }
    }
    async function save(e) {
        e.preventDefault();
        if (!selected.length || busy) return;
        setBusy(true);
        setError("");
        try {
            await api("admin/contractors/" + contractor.id + "/categories/", {
                category_ids: selected
            });
            setOpen(false);
            await onSaved?.();
        } catch(e) {
            setError(e.message);
        } finally {
            setBusy(false);
        }
    }
    return <div>
        <div>{contractor.category_name || "No categories"}</div>
        <button type="button" onClick={edit} style={{marginTop:8}}>Edit categories</button>
        {open && <div style={{position:"fixed",inset:0,zIndex:1000,background:"rgba(0,50,42,.48)",display:"grid",placeItems:"center",padding:16}}
            onClick={() => !busy && setOpen(false)}>
            <div role="dialog" aria-modal="true" aria-label="Edit contractor categories"
                onClick={e => e.stopPropagation()}
                style={{background:"white",borderRadius:16,padding:24,width:"min(460px, 100%)",maxHeight:"85vh",overflow:"auto",boxShadow:"0 20px 60px rgba(0,0,0,.18)",color:"#103e35",textAlign:"left"}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12}}>
                    <h2 style={{margin:0,fontSize:20}}>Edit categories</h2>
                    <button type="button" disabled={busy} onClick={() => setOpen(false)} aria-label="Close">×</button>
                </div>
                <p style={{margin:"8px 0 4px",fontWeight:700}}>{contractor.name}</p>
                <small>{contractor.email}</small>
                <form onSubmit={save}>
                    <fieldset disabled={busy} style={{border:"1px solid #d9e4df",borderRadius:10,padding:12,margin:"16px 0"}}>
                        <legend>Approved service categories</legend>
                        {categories.map(c => {
                            const id = Number(c.id);
                            return <label key={id} style={{display:"flex",alignItems:"center",gap:10,padding:"9px 0"}}>
                                <input type="checkbox" checked={selected.includes(id)}
                                    onChange={e => {
                                        const checked = e.target.checked;
                                        setSelected(prev => checked ? [...prev,id] : prev.filter(v=>v!==id));
                                    }}
                                    style={{width:18,height:18,accentColor:"#006454",margin:0}}/>
                                {c.name}
                            </label>;
                        })}
                        {busy && !categories.length && <p>Loading categories…</p>}
                        {!busy && !categories.length && <p>No categories loaded.</p>}
                    </fieldset>
                    <small>Existing assigned jobs and payment history will not change.</small>
                    {error && <p className="ad-error" role="alert">{error}</p>}
                    <div style={{display:"flex",justifyContent:"flex-end",gap:8,marginTop:18}}>
                        <button type="button" disabled={busy} onClick={()=>setOpen(false)}>Cancel</button>
                        <button className="ad-primary" disabled={busy || !selected.length || !categories.length} type="submit">{busy?"Saving…":"Save categories"}</button>
                    </div>
                </form>
            </div>
        </div>}
    </div>;
}
