function openModal(id,presetDate,presetKpi,copyFrom){
  if(!canEdit())return;
  let src=id?campaigns.find(x=>x.id===id):null;
  const isNew=!src;
  const draft = isNew
    ? copyFrom ? {...dataOf(copyFrom),id:uid(),import_batch_id:null,completed:false,status:copyFrom.previous_status||(copyFrom.status==="Done"?"Planned":copyFrom.status),name:copyFrom.templateName?(copyFrom.name||copyFrom.templateName):(copyFrom.name||copyFrom.header||"Campaign")+" (copy)"} : {id:uid(),date:presetDate||iso(view.y,view.m,1),kpi:presetKpi||"mtu",format:"push",app:"new",
       audience:"",name:"New campaign",status:"Planned",header:"",body:"",cta:"",creative:"",owner:"",notes:""}
    : {...src};

  const m=document.getElementById("modal");
  const field=(k,label,o={})=>{
    const lim=o.lim?FORMATS[draft.format][o.lim]:0;
    const n=(draft[k]||"").length;
    const limHtml=o.lim?`<span class="lim ${n>lim?"over":""}" data-for="${k}">${n}/${lim}</span>`:"";
    const inp=o.area?`<textarea data-k="${k}">${esc(draft[k])}</textarea>`
                    :`<input data-k="${k}" type="${o.type||"text"}" value="${esc(draft[k])}"/>`;
    return `<div class="f ${o.full?"full":""}"><label>${label}${limHtml}</label>${inp}</div>`;
  };
  const sel=(k,label,opts,lab,full)=>
    `<div class="f ${full?"full":""}"><label>${label}</label><select data-k="${k}">
      ${opts.map(o=>`<option value="${o}" ${draft[k]===o?"selected":""}>${lab(o)}</option>`).join("")}</select></div>`;

  m.innerHTML=`
    <div class="mhead">
      <div class="swatch" id="mSwatch"></div>
      <div style="flex:1"><h3 id="mTitle"></h3><p id="mSub"></p></div>
      ${isNew?"":'<button class="btn" id="mOps">Operations</button><button class="btn" id="mEdit">Edit campaign</button>'}
      <button class="btn" id="mClose">Close</button>
    </div>
    <div id="campaignBrief" class="brief"></div>
    <div class="modal-team"><label><input id="mDone" type="checkbox" ${draft.completed?"checked":""}> Completed</label>
      <small id="doneMeta"></small><small id="editMeta">${src?.updated_at?"Last edited by "+esc(person(src.updated_by))+" · "+esc(stamp(src.updated_at)):""}</small>
    </div>
    <details id="editDetails" ${isNew?"open":""}><summary class="edit-toggle">Edit campaign details &amp; communication</summary><div class="mbody">
      ${field("name","Campaign name",{full:true})}
      ${sel("kpi","Success KPI",Object.keys(KPIS),k=>KPIS[k].label)}
      ${sel("format","Format",Object.keys(FORMATS),k=>FORMATS[k].label)}
      ${sel("app","App",Object.keys(APPS),k=>APPS[k].label)}
      ${field("date","Scheduled date",{type:"date"})}
      ${field("audience","Audience / segment")}
      ${sel("status","Status",STATUS,k=>k)}
      ${field("header","Header text",{full:true,lim:"h"})}
      ${field("body","Body text",{full:true,lim:"b",area:true})}
      ${field("cta","CTA label",{lim:"c"})}
      ${field("creative","Creative image URL")}
      ${field("owner","Owner")}
      ${field("notes","Notes")}
      <div class="preview">
        <div class="plabel">Live preview — <span id="pvCh"></span></div>
        <div id="pvBox"></div>
      </div>
    </div>
    </details>
    <div class="mfoot">
      ${isNew?"":`<button class="btn danger" id="mDel">Delete</button><button class="btn" id="mDuplicate">Duplicate</button>`}
      <span class="hint" id="mHol"></span>
      <div class="spacer" style="flex:1"></div>
      <button class="btn" id="mCancel">Cancel</button>
      <button class="btn primary" id="mSave">${isNew?"Create campaign":"Save changes"}</button>
    </div>`;

  function preview(){
    const f=draft.format;
    const H=esc(draft.header)||`<span style="color:#98a2b3">Header text…</span>`;
    const B=esc(draft.body)||`<span style="color:#98a2b3">Body text appears here…</span>`;
    const C=esc(draft.cta);
    if(f==="push") return `<div class="pv push"><div class="ic">${APPS[draft.app].short}</div>
      <div style="flex:1;min-width:0"><div class="pt">${H}</div><div class="pb">${B}</div>${C?`<div class="pc">${C}</div>`:""}</div></div>`;
    if(f==="takeover") return `<div class="pv takeover"><div class="hero">CREATIVE — FULL-SCREEN TAKEOVER</div>
      <div class="tbody"><div class="pt">${H}</div><div class="pb">${B}</div>${C?`<div class="pc">${C}</div>`:""}</div></div>`;
    return `<div class="pv carousel"><div class="rail">
      <div class="slide"><div class="pt">${H}</div><div class="pb">${B}</div>${C?`<div class="pc">${C}</div>`:""}</div>
      <div class="slide ghost"><div class="pt">Slide 2</div><div class="pb">Next card in the rail…</div></div>
      </div><div class="dots"><i></i><i></i><i></i></div></div>`;
  }

  const metrics={switch:["Drive migration to My Flow+","Unique users migrating to the new app"],mau:["Activate and engage app users","Unique successful account links; MAU contribution"],mtu:["Drive successful in-app transactions","Monthly unique transacting users (MTU); successful payments or top-ups"],feat:["Increase self-service feature adoption","Unique users completing the promoted feature action"],fmc:["Convert eligible users into mobile-line purchasers","Successful FMC/eSIM orders; funnel conversion rate"]};
  function artwork(){
    const title=(draft.header||draft.name).slice(0,95);
    const words=title.split(/\s+/);let lines=[''];for(const w of words){if((lines[lines.length-1]+' '+w).length>23&&lines[lines.length-1])lines.push(w);else lines[lines.length-1]+=(lines[lines.length-1]?' ':'')+w;}
    const xml=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
    const glyph={switch:'↗',mau:'✓',mtu:'$',feat:'⚡',fmc:'+'}[draft.kpi];
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 410"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#003c8f"/><stop offset="1" stop-color="#007fc9"/></linearGradient></defs><rect width="600" height="410" fill="url(#g)"/><circle cx="590" cy="70" r="170" fill="#24b8e6" opacity=".25"/><circle cx="480" cy="380" r="190" fill="#31c8f0" opacity=".15"/><text x="32" y="49" fill="white" font-family="Arial" font-weight="bold" font-size="24">My Flow+</text><text x="32" y="78" fill="#a8eaff" font-family="Arial" font-size="12" letter-spacing="2">JAMAICA · ${xml(FORMATS[draft.format].label.toUpperCase())}</text><g font-family="Arial" font-weight="bold" font-size="31" fill="white">${lines.slice(0,5).map((l,i)=>`<text x="32" y="${130+i*37}">${xml(l)}</text>`).join('')}</g><g transform="translate(440 115) rotate(9 55 100)"><rect width="110" height="202" rx="20" fill="#102a43" stroke="#b8e8ff" stroke-width="3"/><rect x="7" y="12" width="96" height="178" rx="13" fill="#fff"/><circle cx="55" cy="88" r="35" fill="#e5f5ff"/><text x="55" y="105" text-anchor="middle" font-family="Arial" font-size="49" font-weight="bold" fill="#005eb8">${glyph}</text><rect x="22" y="146" width="66" height="9" rx="4" fill="#bde5f8"/><rect x="30" y="162" width="50" height="7" rx="3" fill="#d9edf7"/></g><rect x="32" y="336" width="${Math.min(330,Math.max(110,(draft.cta||'').length*10+34))}" height="40" rx="9" fill="white"/><text x="49" y="362" font-family="Arial" font-size="17" font-weight="bold" fill="#005eb8">${xml(draft.cta||'My Flow+')}</text></svg>`;
    return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
  }
  function renderBrief(){
    const [objective,metric]=metrics[draft.kpi];
    const actual=draft.image_data||(/^https?:\/\//i.test(draft.creative||'')?draft.creative:'');
    document.getElementById('campaignBrief').innerHTML=`<div class="art"><img id="campaignArt" alt="Campaign creative preview"><div class="art-foot"><span id="artLabel">${actual?'Attached creative':'Illustrative concept · not approved artwork'}</span><label class="btn" style="cursor:pointer">Upload image<input id="artUpload" type="file" accept="image/*" hidden></label></div>${actual?'<button class="btn" id="removeArt" style="margin:0 15px 12px">Remove image</button>':''}</div><div class="brief-copy"><div><div class="brief-label">Customer communication · ${esc(draft.status)}</div><h2>${esc(draft.header||draft.name)}</h2><p>${esc(draft.body||'Subtitle / body not supplied')}</p></div>${draft.cta?`<span class="brief-cta">${esc(draft.cta)}</span>`:''}<div class="brief-stat"><div class="brief-label">Target audience</div><b>${esc(draft.audience||'Not specified')}</b></div><div class="brief-grid"><div class="brief-stat"><div class="brief-label">Growth KPI</div><b style="color:${css(KPIS[draft.kpi].fg)}">${esc(KPIS[draft.kpi].label)}</b></div><div class="brief-stat"><div class="brief-label">Channel / date</div><b>${esc(FORMATS[draft.format].label)}</b><p>${pretty(draft.date)} · ${esc(APPS[draft.app].label)}</p></div></div><div class="brief-stat"><div class="brief-label">Campaign purpose · suggested measurement</div><b>${esc(objective)}</b><p>${esc(metric)}</p><small class="hint">No numeric target supplied.</small></div></div>`;
    const img=document.getElementById('campaignArt');img.onerror=()=>{img.onerror=null;img.src=artwork();document.getElementById('artLabel').textContent='Image unavailable · illustrative concept';};img.src=actual||artwork();
    const phone=document.createElement('div');
    phone.className='phone phone-'+draft.format;
    phone.innerHTML=phonePreview(draft);
    img.after(phone);
    const rail=phone.querySelector('.phone-rail');
    if(rail){
      const dots=[...phone.querySelectorAll('.phone-dots button')];
      const select=i=>dots.forEach((dot,j)=>dot.setAttribute('aria-current',String(i===j)));
      dots.forEach((dot,i)=>dot.onclick=()=>rail.scrollTo({left:rail.clientWidth*i,behavior:'smooth'}));
      const index=dots.findIndex(dot=>dot.dataset.id===draft.id);
      rail.scrollLeft=rail.clientWidth*Math.max(0,index);
      select(Math.max(0,index));
      rail.onscroll=()=>select(Math.round(rail.scrollLeft/rail.clientWidth));
    }
    document.getElementById('artUpload').onchange=e=>{const f=e.target.files[0];if(!f)return;if(!['image/png','image/jpeg','image/webp','image/gif'].includes(f.type)){toast('Choose a PNG, JPG, WebP or GIF');return;}if(f.size>2000000){toast('Use an image under 2 MB');return;}const reader=new FileReader();reader.onload=()=>{draft.image_data=reader.result;renderBrief();};reader.readAsDataURL(f);};
    const remove=document.getElementById('removeArt');if(remove)remove.onclick=()=>{draft.image_data='';draft.creative='';const field=m.querySelector('[data-k="creative"]');if(field)field.value='';renderBrief();};
  }

  function sync(){
    renderBrief();
    $("mDone").checked=Boolean(draft.completed);
    $("doneMeta").textContent=draft.completed?(draft.completed_at?person(draft.completed_by)+" · "+stamp(draft.completed_at):"Completes on save"):"";
    m.querySelector('[data-k="status"]').value=draft.status;
    document.getElementById("mTitle").textContent=draft.name||"Untitled";
    document.getElementById("mSub").textContent=
      `${KPIS[draft.kpi].label} · ${FORMATS[draft.format].label} · ${APPS[draft.app].label} · ${pretty(draft.date)}`;
    document.getElementById("mSwatch").style.background=css(KPIS[draft.kpi].fg);
    document.getElementById("pvCh").textContent=FORMATS[draft.format].label;
    document.getElementById("pvBox").innerHTML=preview();
    document.getElementById("mHol").textContent=
      HOLIDAYS[draft.date] ? `📌 ${HOLIDAYS[draft.date]}` : (isWE(draft.date)?"Weekend send":"");
    [["header","h"],["body","b"],["cta","c"]].forEach(([k,lk])=>{
      const lim=FORMATS[draft.format][lk];
      const s=m.querySelector(`.lim[data-for="${k}"]`); if(!s) return;
      const n=(draft[k]||"").length; s.textContent=`${n}/${lim}`; s.classList.toggle("over",n>lim);
    });
  }
  m.querySelectorAll("[data-k]").forEach(el=>{
    const upd=()=>{
      if(el.dataset.k==="status"){
        if(el.value==="Done")setDone(true);
        else if(draft.completed)setDone(false);
        else draft.status=el.value;
      } else draft[el.dataset.k]=el.value;
      sync();
    };
    el.addEventListener("input",upd); el.addEventListener("change",upd);
  });
  function setDone(value){
    if(value&&!draft.completed)draft.previous_status=draft.status;
    if(!value&&draft.completed){draft.status=draft.previous_status||"Planned";draft.completed_at=null;draft.completed_by=null;}
    draft.completed=value;
    if(value)draft.status="Done";
  }
  $("mDone").onchange=e=>{setDone(e.target.checked);sync();};
  m.querySelector("#mSave").onclick=()=>{
    if(!ready)return;
    if(!draft.date){toast("Choose a scheduled date");return;}
    if(!draft.name.trim()&&!draft.header.trim()){toast("Enter a campaign name or title");return;}
    if(isNew||draft.date!==src.date)draft.sort_order=nextOrder(draft.date);
    const values=Object.fromEntries(Object.entries(dataOf(draft)).filter(([k,v])=>v!==src?.[k]));
    if(!isNew && !campaigns.some(c=>c.id===src.id)){toast("This campaign was deleted by a teammate");return;}
    goTo(draft.date);closeModal();
    if(isNew||Object.keys(values).length)changeRows([isNew?insert(draft):patch(src.id,values)],isNew?"Campaign created":"Changes saved",isNew?copyFrom?.templateDetails:undefined);
  };
  m.querySelector("#mCancel").onclick=closeModal;
  if($("mOps")) $("mOps").onclick=()=>{closeModal();window.flowOperations?.open(src.id);};
  if($("mEdit")) $("mEdit").onclick=()=>{
    $("editDetails").open=true;
    m.querySelector('[data-k="name"]').focus();
  };
  if($("mDuplicate")) $("mDuplicate").onclick=()=>openModal(null,null,null,draft);
  m.querySelector("#mClose").onclick=closeModal;
  const del=m.querySelector("#mDel");
  if(del) del.onclick=()=>{closeModal();deleteCampaign(src.id);};

  document.getElementById("scrim").classList.add("on"); m.classList.add("on"); sync();
  m.querySelector(isNew ? '[data-k="name"]' : "#mEdit")?.focus({preventScroll:true});
}
function closeModal(){
  document.getElementById("scrim").classList.remove("on");
  document.getElementById("modal").classList.remove("on");
}
document.getElementById("scrim").onclick=closeModal;
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeModal();});


function phonePreview(draft){
  const card=c=>{
    const source=c.image_data||c.creative;
    const art=/^(https?:\/\/|data:image\/(?:png|jpeg|webp|gif);base64,)/i.test(source||'')
      ?'<img alt="" src="'+esc(source)+'">':'';
    return '<article class="phone-card">'+(c.format==='push'?'':art)+'<b>'+esc(c.header||c.name)+'</b><p>'+esc(c.body)+'</p>'+(c.cta?'<span>'+esc(c.cta)+'</span>':'')+'</article>';
  };
  const brand='<div class="phone-brand">'+(draft.app==='old'?'My Flow':'My Flow+')+'</div>';
  if(draft.format!=='carousel')return brand+card(draft);
  const rows=[...campaigns.filter(c=>c.id!==draft.id&&c.date===draft.date&&c.format==='carousel'),draft].sort(order);
  return brand+'<div class="phone-rail" aria-label="Carousel slides">'+rows.map(card).join('')+'</div><div class="phone-dots">'+rows.map((c,i)=>'<button type="button" data-id="'+esc(c.id)+'" aria-label="Slide '+(i+1)+'"></button>').join('')+'</div>';
}
