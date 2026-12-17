import React from "react";
export default function AdminPagination({total,page,pageSize,setPage,setPageSize}) {
  const pages = Math.max(1, Math.ceil(total/pageSize));
  return <div className="ad-pagination">
    <span>{total ? `Showing ${(page-1)*pageSize+1}–${Math.min(page*pageSize,total)} of ${total}` : "0 records"}</span>
    <div><label>Rows <select aria-label="Rows per page" value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));setPage(1)}}>{[10,25,50].map(n=><option key={n}>{n}</option>)}</select></label><button disabled={page<=1} onClick={()=>setPage(page-1)}>Previous</button><span>{page} / {pages}</span><button disabled={page>=pages} onClick={()=>setPage(page+1)}>Next</button></div>
  </div>;
}