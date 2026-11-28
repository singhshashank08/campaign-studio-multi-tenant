function renderAll(){ renderLegend(); renderKpis(); updateWorkspaceSummary(); if(!document.querySelector("#grid .dragging")) renderCalendar(); if(!document.querySelector("#laneTable .dragging")) renderLane(); queueSheetRender(); status(); window.flowOperations?.decorate(); window.flowProduct?.paint(); }

function renderLegend(){
  const el = document.getElementById("legend");
  el.innerHTML = Object.entries(KPIS).map(([k,t])=>{
    const n = campaigns.filter(c=>c.kpi===k && inMonth(c)).length;
    return `<button class="lg ${filters.has(k)?"on":"off"}" data-t="${k}">
      <span class="dot" style="background:${css(t.fg)}"></span>${t.label}<span style="opacity:.6">${n}</span></button>`;
  }).join("");
  el.querySelectorAll(".lg").forEach(b=>b.onclick=()=>{
    const k=b.dataset.t; filters.has(k)?filters.delete(k):filters.add(k); renderAll();
  });
}

function renderKpis(){
  const ms = campaigns.filter(c=>inMonth(c)&&visible(c));
  const days = new Set(ms.map(c=>c.date)).size;
  const pushN = ms.filter(c=>c.format==="push").length;
  const tkN   = ms.filter(c=>c.format==="takeover").length;
  const caN   = ms.filter(c=>c.format==="carousel").length;
  const done=ms.filter(c=>c.completed).length;
  const byDay={}; ms.forEach(c=>byDay[c.date]=(byDay[c.date]||0)+1);
  const peak = Object.entries(byDay).sort((a,b)=>b[1]-a[1])[0];
  document.getElementById("kpis").innerHTML = `
    <div class="kpi"><b>${ms.length}</b><span>Campaign items</span></div>
    <div class="kpi"><b>${days}</b><span>Active days</span></div>
    <div class="kpi"><b>${done} of ${ms.length} (${ms.length?Math.round(done/ms.length*100):0}%)</b><span>Completed</span></div>
    <div class="kpi"><b>${pushN}/${tkN}/${caN}</b><span>Push / Tkvr / Caro</span></div>
    <div class="kpi"><b>${ms.filter(c=>c.status==="Proposed").length}</b><span>Proposals</span></div>
    <div class="kpi"><b>${peak?(new Date(peak[0]+"T00:00:00").getDate()+" "+new Date(peak[0]+"T00:00:00").toLocaleString("en-US",{month:"short"})+" · "+peak[1]):"—"}</b><span>Busiest day</span></div>`;
}

/* React owns the calendar. The workspace controllers supply data and mutations. */
function renderCalendar(){
  const label=new Date(view.y,view.m,1).toLocaleString("en-US",{month:"long",year:"numeric"});
  $("monthLabel").textContent=label;
  window.flowCalendar.render({
    year:view.y, month:view.m, label, today:TODAY, holidays:HOLIDAYS, ready:canEdit(), zoneLabel:window.flowProduct?.zoneLabel()||"",
    days:campaigns.filter(visible).sort(order), kpis:KPIS, formats:FORMATS, apps:APPS,
    badge:id=>window.flowOperations?.readiness(id)||'Draft',
    open:id=>{if(Date.now()>suppressClickUntil)window.flowProduct.openCampaign(id);},
    create:day=>{if(ready)openModal(null,day);},
    complete:(id,done)=>updateField(id,"completed",done),
    move:(id,date)=>updateField(id,"date",date),
    drop:droppable, touch:touchStart
  });
}

function chip(c,mini){
  const t=KPIS[c.kpi];
  const b=document.createElement("div");
  b.tabIndex=0; b.setAttribute("role","group"); b.dataset.id=c.id;
  b.className="ev planned"; b.classList.toggle("finished",Boolean(c.completed)); if(c.status==="Proposed") b.classList.add("proposal");
  b.style.background=css(t.bg); b.style.color=css(t.fg); b.draggable=canEdit();
  b.innerHTML=`<button type="button" class="doneCheck" aria-label="${c.completed?"Mark not completed":"Mark completed"}" aria-pressed="${Boolean(c.completed)}">${c.completed?"✓":""}</button><span class="bar" style="background:${css(t.fg)}"></span>
    <span class="fm">${FORMATS[c.format].short}</span>
    <span class="nm">${esc(c.header||c.name)}</span>
    <span class="ap">${c.status==="Proposed"?"PROP":APPS[c.app].short}</span>`;
  b.title=`${c.audience?c.audience+" — ":""}${c.name}\n${KPIS[c.kpi].label} · ${FORMATS[c.format].label} · ${APPS[c.app].label}\n${c.status}`;
  b.onclick=()=>{if(Date.now()>suppressClickUntil)window.flowProduct.openCampaign(c.id);};
  b.onkeydown=e=>{if(e.target===b&&["Enter"," "].includes(e.key)){e.preventDefault();window.flowProduct.openCampaign(c.id);}};
  b.querySelector(".doneCheck").disabled=!canEdit();
  b.querySelector(".doneCheck").onclick=e=>{e.stopPropagation();updateField(c.id,"completed",!c.completed);};
  window.flowOperations?.chip(b,c);
  b.onpointerdown=e=>{if(canEdit())touchStart(e,c.id);};
  b.addEventListener("dragstart",e=>{e.dataTransfer.setData("application/x-flow-campaign",c.id);e.dataTransfer.effectAllowed="copyMove";b.classList.add("dragging");});
  b.addEventListener("dragend",()=>b.classList.remove("dragging"));
  return b;
}

/* ---- swimlane ---- */
function renderLane(){
  const dim=new Date(view.y,view.m+1,0).getDate();
  const days=[...Array(dim)].map((_,i)=>iso(view.y,view.m,i+1));
  const t=document.getElementById("laneTable");
  const mon=new Date(view.y,view.m,1).toLocaleString("en-US",{month:"short"});

  let head=`<thead><tr><th class="lanehd">Success KPI</th>`+days.map(k=>{
    const d=new Date(k+"T00:00:00");
    return `<th class="${isWE(k)?"we":""}"><b>${d.getDate()} ${mon}</b>${d.toLocaleString("en-US",{weekday:"short"})}
      ${HOLIDAYS[k]?`<span class="hd" title="${esc(HOLIDAYS[k])}">${esc(HOLIDAYS[k])}</span>`:""}</th>`;
  }).join("")+`</tr></thead>`;

  let body="<tbody>";
  Object.entries(KPIS).forEach(([k,meta])=>{
    if(!filters.has(k)) return;
    const row=campaigns.filter(c=>c.kpi===k&&inMonth(c)&&visible(c));
    const completed=row.filter(c=>c.completed).length;
    body+=`<tr><td class="lanehd"><span class="dot" style="background:${css(meta.fg)}"></span>${meta.label}<progress aria-label="${meta.label} completed" value="${completed}" max="${row.length||1}" title="${completed} of ${row.length} completed"></progress></td>`;
    days.forEach(key=>{ body+=`<td class="lcell ${isWE(key)?"we":""}" data-k="${k}" data-d="${key}"></td>`; });
    body+="</tr>";
  });
  const totals=days.map(key=>campaigns.filter(c=>c.date===key&&visible(c)).length);
  body+=`<tr class="totrow"><td class="lanehd">Items that day</td>`+
        totals.map(n=>`<td class="${n?"":"zero"}">${n||"–"}</td>`).join("")+`</tr></tbody>`;
  t.innerHTML=head+body;

  t.querySelectorAll("td.lcell").forEach(td=>{
    const k=td.dataset.k,key=td.dataset.d;
    campaigns.filter(c=>c.date===key&&c.kpi===k&&visible(c)).sort(order).forEach(c=>td.appendChild(chip(c)));
    const a=document.createElement("button"); a.className="ladd"; a.textContent="+";
    a.onclick=()=>openModal(null,key,k); td.appendChild(a);
    droppable(td,key,k);
  });
}

/* ---- sheet ---- */
const COLS=[
  {k:"date",t:"Date",w:118,type:"date"},
  {k:"kpi",t:"Success KPI",w:150,opts:Object.keys(KPIS),lab:k=>KPIS[k].label},
  {k:"format",t:"Format",w:150,opts:Object.keys(FORMATS),lab:k=>FORMATS[k].label},
  {k:"app",t:"App",w:110,opts:Object.keys(APPS),lab:k=>APPS[k].label},
  {k:"audience",t:"Audience",w:170},
  {k:"name",t:"Campaign",w:250},
  {k:"header",t:"Header text",w:220,lim:"h"},
  {k:"body",t:"Body text",w:300,lim:"b",area:true},
  {k:"cta",t:"CTA",w:130,lim:"c"},
  {k:"creative",t:"Creative link",w:200},
  {k:"owner",t:"Owner",w:120},
  {k:"status",t:"Status",w:132,opts:STATUS,lab:k=>k},
  {k:"notes",t:"Notes",w:200},
  {k:"completed",t:"Completed",w:110,type:"checkbox"}
];

function renderSheet(){
  document.getElementById("thead").innerHTML =
    COLS.map(c=>`<th data-k="${c.k}" style="width:${c.w}px">${c.t}${sortKey===c.k?(sortDir>0?" ↑":" ↓"):""}</th>`).join("")+`<th style="width:38px"></th>`;
  document.getElementById("thead").querySelectorAll("th[data-k]").forEach(th=>th.onclick=()=>{
    const k=th.dataset.k; sortDir=(sortKey===k)?-sortDir:1; sortKey=k; renderSheet();
  });

  const rows=campaigns.filter(visible).sort((a,b)=>{
    let x=a[sortKey],y=b[sortKey];
    if(sortKey==="kpi"){x=Object.keys(KPIS).indexOf(x);y=Object.keys(KPIS).indexOf(y);}
    return (x>y?1:x<y?-1:0)*sortDir || a.date.localeCompare(b.date);
  });
  document.getElementById("sheetCount").textContent=`${rows.length} of ${campaigns.length} campaigns`;

  const tb=document.getElementById("tbody"); tb.innerHTML="";
  rows.forEach(c=>{
    const tr=document.createElement("tr");
    if(isWE(c.date)) tr.className="we";
    COLS.forEach(col=>{
      const td=document.createElement("td"); td.className="c-"+col.k;
      if(col.type==="checkbox"){
        const box=document.createElement("input");box.type="checkbox";box.checked=Boolean(c.completed);
        box.setAttribute("aria-label","Completed — "+c.name);
        box.onchange=()=>{box.blur();updateField(c.id,col.k,box.checked);};
        td.appendChild(box);
      } else if(col.opts){
        const s=document.createElement("select");
        s.innerHTML=col.opts.map(o=>`<option value="${o}" ${c[col.k]===o?"selected":""}>${col.lab(o)}</option>`).join("");
        if(col.k==="kpi") s.style.color=css(KPIS[c.kpi].fg);
        s.onchange=()=>{s.blur();updateField(c.id,col.k,s.value);};
        td.appendChild(s);
      } else if(col.area){
        const ta=document.createElement("textarea"); ta.rows=1; ta.value=c[col.k]||"";
        ta.oninput=()=>updCount(td,{...c,[col.k]:ta.value},col);
        ta.onblur=()=>{if(ta.value!==(c[col.k]??""))updateField(c.id,col.k,ta.value);}; td.appendChild(ta); td.appendChild(mkCount(c,col));
      } else {
        const i=document.createElement("input"); i.type=col.type||"text"; i.value=c[col.k]??"";
        i.oninput=()=>updCount(td,{...c,[col.k]:i.value},col);
        i.onblur=()=>{if(i.value!==(c[col.k]??"")){if(col.k==="date"&&!i.value)i.value=c.date;else updateField(c.id,col.k,i.value);}}; td.appendChild(i);
        if(col.lim) td.appendChild(mkCount(c,col));
      }
      tr.appendChild(td);
    });
    const del=document.createElement("td");
    const db=document.createElement("button"); db.className="rowdel"; db.textContent="×"; db.title="Delete";
    db.onclick=()=>deleteCampaign(c.id);
    if(canEdit())window.flowOperations?.sheetSelect(del,c);
    else tr.querySelectorAll("input,select,textarea").forEach(input=>input.disabled=true);
    db.disabled=!canEdit();
    del.appendChild(db); tr.appendChild(del); tb.appendChild(tr);
  });
}
function mkCount(c,col){const s=document.createElement("div");s.className="cnt";setCount(s,c,col);return s;}
function setCount(el,c,col){
  const max=FORMATS[c.format][col.lim];
  const n=(c[col.k]||"").length;
  el.textContent=`${n}/${max}`;
  el.classList.toggle("over",n>max);
}
function updCount(td,c,col){const el=td.querySelector(".cnt"); if(el&&col.lim) setCount(el,c,col);}


function updateWorkspaceSummary(){
  const all = campaigns.filter(inMonth);
  const shown = all.filter(visible);
  const complete = all.filter(c=>c.completed).length;
  $("monthOverview").textContent = new Date(view.y,view.m,1).toLocaleString("en-US",{month:"long",year:"numeric"});
  $("monthOverviewCount").textContent = all.length ? complete+" of "+all.length+" completed" : "No campaigns scheduled";
  $("monthOverviewProgress").value = complete;
  $("monthOverviewProgress").max = all.length || 1;
  $("resultCount").textContent = shown.length===all.length ? "" : shown.length+" of "+all.length+" shown";
  $("monthJump").value = iso(view.y,view.m,1).slice(0,7);
}
