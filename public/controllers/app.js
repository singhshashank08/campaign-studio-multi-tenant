function setTab(t){
  activeTab=t;
  [["tabCal","viewCal","cal"],["tabLane","viewLane","lane"],["tabSheet","viewSheet","sheet"]].forEach(([b,v,k])=>{
    document.getElementById(b).classList.toggle("on",k===t);
    document.getElementById(v).style.display = k===t?"":"none";
  });
  if(ready)renderAll();
}
document.getElementById("tabCal").onclick=()=>setTab("cal");
document.getElementById("tabLane").onclick=()=>setTab("lane");
document.getElementById("tabSheet").onclick=()=>setTab("sheet");
document.getElementById("prev").onclick=()=>{view.m--;if(view.m<0){view.m=11;view.y--;}renderAll();};
document.getElementById("next").onclick=()=>{view.m++;if(view.m>11){view.m=0;view.y++;}renderAll();};
document.getElementById("newBtn").onclick=()=>openModal(null,inMonth({date:TODAY})?TODAY:iso(view.y,view.m,1));
document.getElementById("addRow").onclick=()=>openModal(null,iso(view.y,view.m,1));
document.getElementById("search").oninput=e=>{search=e.target.value;renderAll();};
document.getElementById("appSeg").querySelectorAll("button").forEach(b=>b.onclick=()=>{
  appFilter=b.dataset.a;
  document.getElementById("appSeg").querySelectorAll("button").forEach(x=>x.classList.toggle("on",x===b));
  renderAll();
});

document.getElementById("exportBtn").onclick=()=>{
 if(!ready)return;
 db.rpc("log_workspace_export",{scope:workspace.id}).then(()=>{});
 const q=v=>{const value=String(v??'');return '"'+(/^[=+@\-\t\r\n]/.test(value)?"'":'')+value.replace(/"/g,'""')+'"';};
 const csv=[[...COLS.map(c=>q(c.k==='completed'?'completed':c.t)),q('completed_by')].join(','),...campaigns.slice().sort((a,b)=>a.date.localeCompare(b.date)).map(c=>[...COLS.map(col=>q(col.k==='kpi'?KPIS[c.kpi].label:col.k==='format'?FORMATS[c.format].label:col.k==='app'?APPS[c.app].label:col.k==='completed'?Boolean(c.completed):c[col.k])),q(c.completed_by?person(c.completed_by):'')].join(','))].join('\r\n');
 const url=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='Flow-Jamaica-campaigns.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
let tTimer;
function toast(msg,undo){
  const t=document.getElementById("toast"); t.textContent=msg; t.classList.add("on");
  if(undo){const b=document.createElement("button");b.className="btn";b.textContent="Undo";b.onclick=()=>{t.classList.remove("on");undo();};t.append(b);}
  clearTimeout(tTimer); tTimer=setTimeout(()=>t.classList.remove("on"),undo?5000:2400);
}
for(const [id,assign] of [["formatSeg",v=>formatFilter=v],["completeSeg",v=>completionFilter=v]]){
  $(id).querySelectorAll("button").forEach(btn=>btn.onclick=()=>{
    assign(btn.dataset.value);
    $(id).querySelectorAll("button").forEach(b=>b.classList.toggle("on",b===btn));
    renderAll();
  });
}
let sheetTimer;
function queueSheetRender(){
  clearTimeout(sheetTimer);
  sheetTimer=setTimeout(()=>{if(!document.querySelector("#tbody :focus"))renderSheet();},180);
}
$("tbody").addEventListener("focusout",queueSheetRender);
$("workspaceSearch").oninput=e=>{workspaceQuery=e.target.value;renderAll();};
$("monthJump").onchange=e=>{if(e.target.value){goTo(e.target.value+"-01");renderAll();}};
$("todayBtn").onclick=()=>{goTo(TODAY);renderAll();};
$("emptyNew").onclick=()=>$("newBtn").click();
$("resetFilters").onclick=()=>{
  filters=new Set(Object.keys(KPIS));workspaceQuery="";search="";
  $("search").value="";$("workspaceSearch").value="";
  appFilter=formatFilter=completionFilter="all";
  for(const group of ["appSeg","formatSeg","completeSeg"]){
    $(group).querySelectorAll("button").forEach((button,index)=>button.classList.toggle("on",index===0));
  }
  renderAll();
};
setTab("cal");startAuth();
