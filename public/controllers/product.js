/* Tenant navigation, command center, campaign drawer, and CPaaS reporting. */
(()=>{
  const countryCatalog=studioCountries;
  const countries=Object.values(countryCatalog).sort((a,b)=>a.name.localeCompare(b.name));
  let worldTenant='', worldSearch='';
  const metricNames={recipients:'Recipients',sent:'Sent',delivered:'Delivered',viewed:'Viewed',clicked:'CTA clicked',converted:'Converted',queued:'Queued',failed:'Failed',dismissed:'Dismissed',revenue_minor:'Revenue (minor units)'};
  const lanes={push:['recipients','sent','delivered','viewed','clicked'],inapp:['recipients','sent','delivered','viewed','clicked']};
  const aliases={
    'campaign id':['campaign id','cpaas campaign id','notification id','campaignid','campaigid','id'],
    date:['date','report date','day'],recipients:['recipients','total recipients','total users','rec'],sent:['sent','sent notifications','total sent'],
    delivered:['delivered','push impressions','impressions','delivered push impression','delivered push impressions'],
    viewed:['viewed','opened','opens','total viewed'],clicked:['clicked','cta clicked','cta clicks','clicked on the cta','clicked on cta','clicks'],
    queued:['queued','queued not yet viewed'],failed:['failed','failed sends'],dismissed:['dismissed','clicked cross','clicked on cross'],
    converted:['converted','conversions'],revenue_minor:['revenue minor','revenue minor units']
  };
  const panel=$('productPanel'), drawer=$('detailsDrawer'), importer=$('resultsDialog');
  let page='overview', tenants=[], accessible=[], reports=[], reportsVersion=0, marketRequest, workspaceError='', summaryFilter='', performanceSource='cumulative', reportSelected='', selectedReportFrom='', selectedReportTo='';
  const flowData=id=>window.flowOperations?.data(id)||{};
  const prefsKey=()=>['studio-prefs',SUPABASE_URL,member?.id,workspace?.id].join('|');
  const get=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}};
  const set=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));}catch{}};
  const option=(value,label,selected)=>'<option value="'+esc(value)+'" '+(value===selected?'selected':'')+'>'+esc(label)+'</option>';
  const num=value=>Number.isFinite(value)?value.toLocaleString('en-US'):'—';
  const ratio=(a,b)=>Number.isFinite(a)&&b>0?(100*a/b).toFixed(1)+'%':'—';
  const contentTitle=c=>c.header||c.name||'Untitled campaign';
  const stage=c=>flowData(c.id).stage||(c.completed?'Reported':c.status==='Live'?'Live':c.status==='Scheduled'?'Scheduled':'Draft');
  const channel=c=>c.format==='push'?'push':'inapp';
  const dateShift=(day,delta)=>{const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+delta);return d.toISOString().slice(0,10);};
  const groupKey=()=>['studio-workspace',SUPABASE_URL,member?.id].join('|');
  const passMeta=()=>countryCatalog[workspace?.country]||countryCatalog.JM;
  function zone(){return workspace?.timezone||passMeta().timezones[0];}
  function zoneLabel(){return passMeta().name+' time';}

  async function refreshMarkets(choice,{fresh=false}={}){
    const identity=member?.id;
    if(!identity)return;
    if(fresh&&marketRequest)await marketRequest.catch(()=>{});
    if(member?.id!==identity)return;
    if(!marketRequest){
      const request=Promise.all([loadRows('tenants'),loadRows('workspaces'),loadRows('workspace_members','workspace_id')]);
      marketRequest=request;
      request.finally(()=>{if(marketRequest===request)marketRequest=null;}).catch(()=>{});
    }
    const [groups,regions,access]=await marketRequest;
    if(member?.id!==identity)return;
    tenants=groups;
    accessible=regions.sort((a,b)=>a.name.localeCompare(b.name)).map(r=>({...r,role:member.super_admin?'admin':access.find(m=>m.user_id===identity&&m.workspace_id===r.id)?.role}));
    const preferred=choice||workspace?.id||get(groupKey(),'');
    const next=accessible.find(r=>r.id===preferred)||accessible[0]||null;
    if(workspace?.id!==next?.id){
      workspaceError='';
      const loading=activateWorkspace(next);
      if(next)set(groupKey(),next.id);
      paint();
      await loading;
      if(member?.id!==identity)return;
    }
    if(next&&workspace?.id===next.id)workspace={...workspace,...next};
    paintNav();
  }
  function paintNav(){
    const container=$('marketList');
    container.innerHTML=tenants.map(t=>{
      const options=accessible.filter(r=>r.tenant_id===t.id);
      return '<div class="tenant-group"><strong>'+esc(t.name)+'</strong>'+options.map(r=>'<button type="button" data-market="'+esc(r.id)+'" '+(workspace?.id===r.id?'aria-current="true"':'')+'><span>'+(countryCatalog[r.country]?.flag||'')+'</span>'+esc(r.name)+'</button>').join('')+(!options.length&&member.super_admin?'<button type="button" class="tenant-add-country" data-add-country="'+esc(t.id)+'">+ Add country</button>':'')+'</div>';
    }).join('')||'<p class="nav-empty">No workspaces assigned</p>';
    container.querySelectorAll('[data-market]').forEach(b=>b.onclick=()=>{
      if(workspace?.id===b.dataset.market)return;
      if(busy){toast('Wait for the current save to finish.');return;}
      refreshMarkets(b.dataset.market).catch(e=>error(e.message));
    });
    container.querySelectorAll('[data-add-country]').forEach(button=>button.onclick=()=>{
      worldTenant=button.dataset.addCountry;worldSearch='';navigate('world');
    });
    $('tenantShortcut').hidden=!member?.super_admin;
    $('worldNav').hidden=!member?.super_admin;
    $('marketHeading').textContent=workspace?.name||'Campaign Studio';
    $('marketZone').textContent=workspace?zoneLabel():'Select a workspace';
    for(const b of $('productNav').querySelectorAll('[data-page]')){
      b.classList.toggle('active',page===b.dataset.page);
      b.setAttribute('aria-current',page===b.dataset.page?'page':'false');
    }
  }
  function reset(){
    page='overview';worldTenant='';worldSearch='';tenants=[];accessible=[];workspaceError='';marketRequest=null;
    clearReports();
    $('studio').dataset.page=page;
    panel.replaceChildren();$('marketList').replaceChildren();
  }
  function clearReports(){
    reports=[];reportsVersion++;reportSelected='';selectedReportFrom='';selectedReportTo='';summaryFilter='';
    if(drawer.open)drawer.close();
    if(importer.open)importer.close();
  }
  async function reloadReports(){
    if(!workspace||!ready)return;
    const scope=workspace.id,version=++reportsVersion;
    try{
      const data=await loadRows('report_snapshots','id',scope);
      if(workspace?.id!==scope||version!==reportsVersion)return;
      reports=data;paint();
    }catch(e){if(version===reportsVersion)error(e.message);}
  }
  function error(message){workspaceError=message;paint();}
  function navigate(target){
    if(!member)return;
    if(target==='world'&&!member.super_admin)return;
    if(target==='operations'){window.flowOperations.open();return;}
    page=target;
    $('studio').dataset.page=target;
    if(target==='calendar')setTab('cal');
    if(target==='campaigns')setTab('sheet');
    paint();
  }
  function heading(title,description,buttons=''){
    return '<header class="product-heading"><div><h1>'+esc(title)+'</h1><p>'+esc(description)+'</p></div><div class="product-actions">'+buttons+'</div></header>';
  }
  const labelMount=()=>workspace?workspace.name===passMeta().name?workspace.name:workspace.name+' · '+passMeta().name:'';
  function paint(){
    if(!member)return;
    paintNav();
    if(panel.contains(document.activeElement)&&['INPUT','SELECT','TEXTAREA'].includes(document.activeElement.tagName))return;
    if(page==='settings')return settings();
    if(page==='world')return worldMarkets();
    if(!workspace){
      panel.innerHTML=heading('Command Center','Select an assigned market to view its campaigns.')+
        '<div class="blank-panel">'+esc(workspaceError|| (member.super_admin?'Add a tenant and country workspace to get started.':'Ask your workspace admin to assign you to a market.'))+'</div>';
      return;
    }
    if(page==='overview')return overview();
    if(page==='performance')return performance();
    if(page==='assets')return assets();
    const prefs=get(prefsKey()+':views',[]);
    panel.innerHTML=heading(page==='calendar'?'Operations Calendar':'Campaigns',labelMount(),
      '<select id="savedView" aria-label="Saved views">'+option('','Saved views','')+prefs.map((v,i)=>option(i,v.name,'')).join('')+'</select><button class="btn" id="saveView">Save current view</button>');
    $('savedView').onchange=e=>{
      const v=prefs[e.target.value];if(!v)return;
      filters=new Set(v.kpis);workspaceQuery=v.search;$('workspaceSearch').value=v.search;
      for(const [id,key] of [['appSeg','app'],['formatSeg','format'],['completeSeg','complete']]){
        [...$(id).querySelectorAll('button')].find(b=>(b.dataset.a||b.dataset.value)===v[key])?.click();
      }
      renderAll();
    };
    $('saveView').onclick=()=>{
      const name=prompt('Name this saved view');if(!name?.trim())return;
      set(prefsKey()+':views',[...prefs.filter(v=>v.name!==name.trim()),{name:name.trim(),kpis:[...filters],search:workspaceQuery,app:appFilter,format:formatFilter,complete:completionFilter}].slice(-20));
      paint();
    };
  }
  function overview(){
    const start=TODAY,end=dateShift(start,6);
    const pendingIds=new Set(reports.map(r=>r.campaign_id));
    const active=campaigns.filter(c=>!c.completed);
    const sets={
      today:active.filter(c=>c.date===start),
      approval:active.filter(c=>stage(c)==='In review'),
      blocked:active.filter(c=>flowData(c.id).blocker),
      results:campaigns.filter(c=>(c.completed||['Live','Reported'].includes(stage(c)))&&!pendingIds.has(c.id)&&!flowData(c.id).metrics)
    };
    sets.qa=active.filter(c=>c.date>=start&&c.date<=dateShift(start,1)&&!['Live','Reported'].includes(stage(c))&&window.flowOperations.readiness(c.id)!=='Ready');
    const names={today:'Launching today',approval:'Needs approval',blocked:'Blocked',results:'Results pending',qa:'Launch QA due'};
    const show=summaryFilter?sets[summaryFilter]:active;
    const cards=show.slice().sort((a,b)=>a.date.localeCompare(b.date)).slice(0,12);
    const week=active.filter(c=>c.date>=start&&c.date<=end).sort((a,b)=>a.date.localeCompare(b.date));
    panel.innerHTML=heading('Command Center','Plan, launch and report · '+labelMount(),'<button class="btn" id="regionalReport">Regional overview</button>')+
      (workspaceError?'<p role="alert">'+esc(workspaceError)+'</p>':'')+
      '<div class="command-kpis">'+Object.entries(sets).map(([id,items])=>'<button data-summary="'+id+'" aria-pressed="'+(summaryFilter===id)+'"><b>'+items.length+'</b><span>'+names[id]+'</span></button>').join('')+'</div>'+
      '<div class="command-grid"><section><h2>'+esc(names[summaryFilter]||'Active campaigns')+'</h2><div class="command-cards">'+(cards.length?cards.map(c=>'<button class="campaign-card" data-open="'+esc(c.id)+'"><span>'+esc(stage(c))+'</span><strong>'+esc(contentTitle(c))+'</strong><small>'+esc(c.date+' · '+FORMATS[c.format].label)+'</small></button>').join(''):'<p>No campaigns in this queue.</p>')+'</div></section>'+
      '<aside class="week-panel"><h2>Next 7 days</h2>'+Array.from({length:7},(_,i)=>{
        const day=dateShift(start,i),list=week.filter(c=>c.date===day);
        return '<button class="week-day" data-day="'+day+'"><span>'+esc(pretty(day))+'</span><b>'+list.length+'</b></button>';
      }).join('')+'<button class="btn" id="commandActivity">Live activity</button></aside></div>';
    panel.querySelectorAll('[data-summary]').forEach(b=>b.onclick=()=>{summaryFilter=summaryFilter===b.dataset.summary?'':b.dataset.summary;overview();});
    panel.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>openCampaign(b.dataset.open));
    panel.querySelectorAll('[data-day]').forEach(b=>b.onclick=()=>{goTo(b.dataset.day);window.flowCalendar.select?.(b.dataset.day);navigate('calendar');});
    $('commandActivity').onclick=()=>$('activityBtn').click();
    $('regionalReport').onclick=regional;
  }
  async function regional(){
    const snapshot=accessible.filter(r=>r.tenant_id===workspace.tenant_id),identity=member.id;
    drawer.innerHTML='<header><h2 id="detailsTitle">Regional overview</h2><button id="closeDetails" class="btn">Close</button></header><p id="regionBody">Loading market totals…</p>';
    $('closeDetails').onclick=()=>drawer.close();
    if(!drawer.open)drawer.showModal();
    try{
      const all=await Promise.all(snapshot.map(async r=>{
        const [items,data,operations]=await Promise.all([loadRows('campaigns','id',r.id),loadRows('report_snapshots','id',r.id),loadRows('campaign_operations','campaign_id',r.id)]);
        const registered=new Set([...data.map(v=>v.campaign_id),...operations.filter(v=>v.details.metrics).map(v=>v.campaign_id)]);
        const upcoming=items.filter(c=>!c.completed&&c.date>=TODAY&&c.date<=dateShift(TODAY,6)).length;
        const blocked=operations.filter(v=>v.details.blocker).length;
        const missing=items.filter(c=>(c.completed||c.status==='Live')&&!registered.has(c.id)).length;
        let count=0,clicks=0,delivered=0;
        for(const entry of data.filter(v=>v.channel==='push'&&v.period==='cumulative'&&Number.isFinite(v.metrics.clicked)&&v.metrics.delivered>0)){
          count++;clicks+=entry.metrics.clicked;delivered+=entry.metrics.delivered;
        }
        return [r.name,upcoming,blocked,missing,count?ratio(clicks,delivered):'—',count?num(clicks):'—',count?num(delivered):'—'];
      }));
      if(member?.id!==identity||!$('regionBody'))return;
      $('regionBody').outerHTML='<div class="regional-table"><table><thead><tr><th>Market</th><th>Next 7 days</th><th>Blocked</th><th>Results due</th><th>Push CTR</th><th>Clicks</th><th>Delivered</th></tr></thead><tbody>'+all.map(row=>'<tr>'+row.map(value=>'<td>'+esc(value)+'</td>').join('')+'</tr>').join('')+'</tbody></table><p>Push comparison uses cumulative reports with both clicks and delivered counts.</p></div>';
    }catch(e){if($('regionBody'))$('regionBody').textContent=e.message;}
  }
  function banner(c){
    const raw=c.image_data||c.creative||'';
    return /^(https?:\/\/[^\s]+|data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+)$/i.test(raw)?'<img alt="Campaign creative" src="'+esc(raw)+'">':'';
  }
  function openCampaign(id,initial='overview'){
    const c=campaigns.find(row=>row.id===id);if(!c)return;
    const controls=[['overview','Overview'],['copy','Copy & creative'],['launch','Launch'],['results','Results']];
    drawer.innerHTML='<header><div><small>'+esc(labelMount())+'</small><h2 id="detailsTitle">'+esc(contentTitle(c))+'</h2></div><button class="btn" id="closeDetails">Close</button></header>'+
      '<nav class="drawer-tabs">'+controls.map(([key,label])=>'<button class="btn" data-drawer="'+key+'">'+label+'</button>').join('')+'</nav><div id="detailsBody"></div>'+
      '<footer>'+(canEdit()?'<button class="btn primary" id="editDetail">Edit campaign</button><button class="btn" id="duplicateDetail">Duplicate into market</button>':'')+'</footer>';
    $('closeDetails').onclick=()=>drawer.close();
    const edit=$('editDetail');if(edit)edit.onclick=()=>{drawer.close();openModal(id);};
    const duplicate=$('duplicateDetail');if(duplicate)duplicate.onclick=()=>{
      const target=$('detailsBody');
      target.innerHTML='<form id="duplicateForm"><label>Destination<select id="targetMarket" required>'+option('','Select a market','')+accessible.filter(r=>r.id!==workspace.id&&r.tenant_id===workspace.tenant_id&&['editor','admin'].includes(r.role)).map(r=>option(r.id,r.name,'')).join('')+'</select></label><p>The copy and creative are duplicated. Audience, approval, and results are left blank.</p><button class="btn primary">Duplicate</button><p id="duplicateMsg" role="status"></p></form>';
      $('duplicateForm').onsubmit=async e=>{
        e.preventDefault();e.submitter.disabled=true;
        const result=await db.rpc('duplicate_campaign_to_workspace',{source_id:id,target:$('targetMarket').value});
        if($('duplicateMsg'))$('duplicateMsg').textContent=result.error?.message||'Draft copied to the destination market.';
        e.submitter.disabled=false;
      };
    };
    const scope=workspace.id;
    const idForm=()=>canEdit()?'<form id="drawerCpaasForm" class="drawer-id-form"><label for="drawerCpaasId">CPaaS campaign ID</label><div><input id="drawerCpaasId" name="cpaas" maxlength="120" value="'+esc(flowData(id).cpaas||'')+'" placeholder="Enter the ID shown in CPaaS"><button class="btn primary" type="submit">Save ID</button></div><small id="drawerCpaasStatus" role="status"></small></form>':'<p>CPaaS campaign ID: '+esc(flowData(id).cpaas||'—')+'</p>';
    function wireCpaas(){
      const form=$('drawerCpaasForm');if(!form)return;
      const status=$('drawerCpaasStatus');
      form.onsubmit=async event=>{
        event.preventDefault();
        if(workspace?.id!==scope||!canEdit())return;
        const value=form.elements.cpaas.value.trim();
        const button=event.submitter;
        if(button)button.disabled=true;
        status.textContent='Saving…';
        try{
          await window.flowOperations.save(id,{cpaas:value});
          if(form.isConnected)status.textContent=value?'CPaaS ID saved. CSV imports can match this campaign.':'CPaaS ID cleared.';
        }catch(error){if(form.isConnected)status.textContent=error.message||'Could not save the CPaaS ID.';}
        finally{if(button)button.disabled=false;}
      };
    }
    function draw(key){
      const d=flowData(id);
      drawer.querySelectorAll('[data-drawer]').forEach(b=>b.classList.toggle('primary',b.dataset.drawer===key));
      const target=$('detailsBody');
      if(key==='copy'){
        target.innerHTML='<h3>Device preview</h3><div class="seg"><button data-device="ios" class="on">iOS</button><button data-device="android">Android</button></div><div class="phone-preview ios"><div><small>'+esc(FORMATS[c.format].label)+'</small>'+banner(c)+'<strong>'+esc(contentTitle(c))+'</strong><p>'+esc(c.body)+'</p><span>'+esc(c.cta)+'</span></div></div><p>Placement and crop preview. Confirm on a test device before launch.</p><p>CTA destination: '+esc(d.destination||'Not recorded')+'</p>';
        target.querySelectorAll('[data-device]').forEach(b=>b.onclick=()=>{
          target.querySelector('.phone-preview').className='phone-preview '+b.dataset.device;
          target.querySelectorAll('[data-device]').forEach(btn=>btn.classList.toggle('on',btn===b));
        });return;
      }
      if(key==='results'){
        target.innerHTML=idForm()+(hasResults(c)?funnel(c,metricsFor(c)): '<p>No results uploaded for this campaign.</p>')+(canEdit()?'<button class="btn primary" id="drawerImport">Upload CPaaS CSV</button>':'');
        wireCpaas();
        if($('drawerImport'))$('drawerImport').onclick=()=>{drawer.close();openImport(id);};
        return;
      }
      if(key==='launch'){
        target.innerHTML='<h3>Launch and approval</h3><dl><dt>Status</dt><dd>'+esc(stage(c))+'</dd><dt>Local send time</dt><dd>'+esc(d.scheduled||'—')+'</dd><dt>Blocker</dt><dd>'+esc(d.blocker||'None recorded')+'</dd></dl>'+
          idForm()+(qa(c,d)?'<p class="launch-warning">'+esc(qa(c,d))+'</p>':'')+(canEdit()?'<button class="btn primary" id="drawerOps">Open launch checklist</button>':'');
        wireCpaas();
        if($('drawerOps'))$('drawerOps').onclick=()=>{drawer.close();window.flowOperations.open(id);};
        return;
      }
      target.innerHTML='<dl><dt>Scheduled day</dt><dd>'+esc(pretty(c.date))+'</dd><dt>Channel</dt><dd>'+esc(FORMATS[c.format].label)+'</dd><dt>App</dt><dd>'+esc(APPS[c.app].label)+'</dd><dt>KPI</dt><dd>'+esc(KPIS[c.kpi].label)+'</dd><dt>Audience</dt><dd>'+esc(c.audience||'—')+'</dd><dt>Owner</dt><dd>'+esc(c.owner||'—')+'</dd><dt>Notes</dt><dd>'+esc(c.notes||'—')+'</dd></dl>'+idForm();
      wireCpaas();
    }
    drawer.querySelectorAll('[data-drawer]').forEach(b=>b.onclick=()=>draw(b.dataset.drawer));
    draw(initial);if(!drawer.open)drawer.showModal();
  }
  function qa(c,d){
    if(c.format!=='push'||workspace?.country!=='JM')return '';
    const day=d.scheduled?.slice(0,10)||c.date;
    const same=campaigns.filter(x=>x.id!==c.id&&x.format==='push'&&(flowData(x.id).scheduled?.slice(0,10)||x.date)===day);
    const alerts=[];
    if(same.length>=3)alerts.push('More than three Jamaica pushes on this date.');
    if(d.lob&&same.some(x=>flowData(x.id).lob===d.lob))alerts.push('Another push is planned for this line of business.');
    if(HOLIDAYS[day]&&!d.festival)alerts.push('Holiday marker: confirm the campaign follows the festival plan.');
    if(d.scheduled&&(!/^\d{4}-/.test(d.scheduled)||d.scheduled.slice(11,16)<'08:00'||d.scheduled.slice(11,16)>'18:00'))alerts.push('Push is outside the 8 AM–6 PM local window.');
    return alerts.join(' ');
  }
  function settings(){
    panel.innerHTML=heading('Workspace settings',labelMount()||'Manage tenants, markets, and access')+
      (workspaceError?'<p role="alert">'+esc(workspaceError)+'</p>':'')+
      '<div class="settings-grid">'+
      (member.super_admin?'<section><h2>Create tenant</h2><form id="createTenant"><label>Tenant name<input name="name" required maxlength="80"></label><button class="btn primary">Add tenant</button></form></section>'+
        tenantManagementCard()+
        '<section><h2>Market workspaces</h2><p>Find a country or territory and add it to a tenant.</p><button type="button" class="btn primary" id="settingsWorld">Open World markets</button></section>'+
        (workspace?'<section><h2>Country owner</h2><p>Current owner: '+esc(workspace.owner_id?person(workspace.owner_id):'Unassigned')+'</p><form id="assignOwner"><label>Team email<input name="email" type="email" required></label><button class="btn primary">Assign owner</button></form><p>Owners receive Country Admin access for this workspace.</p></section>':''):'')+
      (workspace&&workspaceAdmin()?'<section><h2>Manage '+esc(workspace.name)+' access</h2><form id="manageMember"><label>Team email<input name="email" type="email" required></label><label>Access<select name="role"><option value="viewer">Viewer</option><option value="editor">Editor</option>'+(member.super_admin?'<option value="admin">Country admin</option>':'')+'<option value="none">Revoke access</option></select></label><button class="btn primary">Save access</button></form><p>The user must already exist in Supabase Authentication.</p></section>':'')+
      window.flowProfile.markup()+
      '<section><h2>Account</h2><p>'+esc(member.name)+' · '+esc(member.super_admin?'Super admin':workspaceRole||'Team member')+'</p><button id="settingsLogout" class="btn">Sign out</button></section></div><p id="settingsStatus" role="status"></p>';
    window.flowProfile.bind();
    const handlers={
      createTenant:async data=>db.from('tenants').insert({name:data.name.trim()}),
      assignOwner:async data=>db.rpc('assign_workspace_owner',{scope:workspace.id,email_address:data.email}),
      manageMember:async data=>db.rpc('set_workspace_access',{scope:workspace.id,email_address:data.email,access_role:data.role})
    };
    for(const [id,call] of Object.entries(handlers)){
      const form=$(id);if(!form)continue;
      form.onsubmit=async e=>{
        e.preventDefault();e.submitter.disabled=true;
        try{
          const response=await call(Object.fromEntries(new FormData(form)));
          if(response.error)throw response.error;
          if(id==='assignOwner')window.flowProfile.requestDelivery();
          await refreshMarkets(undefined,{fresh:true});
          if(id==='createTenant'){
            const created=tenants.find(t=>t.name===String(new FormData(form).get('name')).trim());
            if(created){worldTenant=created.id;worldSearch='';navigate('world');toast('Tenant created. Add its first country.');return;}
          }
          if(workspace)await refresh();paint();
          if($('settingsStatus'))$('settingsStatus').textContent=id==='assignOwner'?'Owner saved. Email delivery requested.':'Saved.';
        }catch(error){if($('settingsStatus'))$('settingsStatus').textContent=error.message;}
        finally{e.submitter.disabled=false;}
      };
    }
    if($('tenantToDelete')){
      const select=$('tenantToDelete'), remove=$('deleteTenant'), status=$('tenantDeleteStatus');
      select.onchange=()=>{
        const count=accessible.filter(r=>r.tenant_id===select.value).length;
        remove.disabled=!select.value||count>0;
        status.textContent=count?'This tenant has '+count+' country workspace'+(count===1?'':'s')+'.':'';
      };
      select.onchange();
      $('deleteTenantForm').onsubmit=async e=>{
        e.preventDefault();
        const tenant=tenants.find(t=>t.id===select.value);
        if(!tenant||remove.disabled||!member?.super_admin)return;
        if(!confirm('Permanently delete the empty tenant “'+tenant.name+'”?'))return;
        remove.disabled=true;
        try{
          const {error}=await db.rpc('delete_empty_tenant',{tenant:tenant.id});
          if(error)throw error;
          if(worldTenant===tenant.id){worldTenant='';worldSearch='';}
          await refreshMarkets(undefined,{fresh:true});
          if(page==='settings'&&member)settings();
          toast('Deleted tenant: '+tenant.name);
        }catch(error){if(status.isConnected)status.textContent=error.message;remove.disabled=false;}
      };
    }
    if($('settingsWorld'))$('settingsWorld').onclick=()=>navigate('world');
    $('settingsLogout').onclick=()=>$('logout').click();
  }

  function tenantManagementCard(){
    return '<section><h2>Delete empty tenant</h2><form id="deleteTenantForm">'+
      '<label>Tenant<select id="tenantToDelete" required>'+option('','Select a tenant','')+
      tenants.map(t=>option(t.id,t.name,'')).join('')+'</select></label>'+
      '<button class="btn tenant-delete" id="deleteTenant" type="submit" disabled>Delete tenant</button>'+
      '<p id="tenantDeleteStatus" role="status"></p></form><p>Tenants with country workspaces are protected from deletion.</p></section>';
  }
  function worldMarkets(){
    if(!member.super_admin)return;
    worldTenant=tenants.some(t=>t.id===worldTenant)?worldTenant:workspace?.tenant_id||tenants[0]?.id||'';
    panel.innerHTML=heading('World markets','Search '+countries.length+' countries and territories, then add a workspace to a tenant.')+
      '<div class="world-controls"><label>Tenant<select id="worldTenant">'+option('','Select a tenant',worldTenant)+tenants.map(t=>option(t.id,t.name,worldTenant)).join('')+'</select></label>'+
      '<label>Country or territory<input id="worldSearch" type="search" placeholder="Search by name or ISO code" value="'+esc(worldSearch)+'"></label></div><p id="worldCount" role="status"></p><div id="worldList" class="world-grid"></div>';
    const tenant=$('worldTenant'), search=$('worldSearch');
    function list(){
      const query=normalize(worldSearch);
      const filtered=countries.filter(c=>normalize(c.name).includes(query)||c.code.toLowerCase().includes(query));
      $('worldCount').textContent=worldTenant?filtered.length+' markets found':'Create a tenant in Settings before adding markets.';
      const existing=new Map(accessible.filter(r=>r.tenant_id===worldTenant).map(r=>[r.country,r]));
      $('worldList').innerHTML=filtered.map(c=>{
        const configured=existing.get(c.code);
        return '<article><span class="country-flag" aria-hidden="true">'+c.flag+'</span><div><strong>'+esc(c.name)+'</strong><small>'+c.code+'</small></div>'+
          '<button type="button" class="btn '+(configured?'':'primary')+'" data-country="'+c.code+'" '+(!worldTenant?'disabled':'')+'>'+ (configured?'Open':'Add') +'</button></article>';
      }).join('');
      $('worldList').querySelectorAll('[data-country]').forEach(button=>button.onclick=()=>{
        const configured=existing.get(button.dataset.country);
        if(configured){
          if(busy){toast('Wait for the current save to finish.');return;}
          refreshMarkets(configured.id).then(()=>navigate('overview')).catch(e=>error(e.message));
        }else createWorldMarket(countryCatalog[button.dataset.country],worldTenant);
      });
    }
    tenant.onchange=()=>{worldTenant=tenant.value;list();};
    search.oninput=()=>{worldSearch=search.value;list();};
    list();
  }
  function createWorldMarket(country,tenant){
    if(!member?.super_admin||!tenant||!country)return;
    drawer.innerHTML='<header><div><small>NEW MARKET WORKSPACE</small><h2 id="detailsTitle">'+country.flag+' '+esc(country.name)+'</h2></div><button class="btn" id="worldClose">Close</button></header>'+
      '<form id="worldCreate" class="world-create"><label>Workspace name<input name="name" maxlength="80" required value="'+esc(country.name)+'"></label>'+
      '<label>Timezone<select name="timezone">'+country.timezones.map(z=>option(z,z,country.timezones[0])).join('')+'</select></label>'+
      '<button class="btn primary" type="submit">Create workspace</button><p id="worldCreateStatus" role="status"></p></form>';
    $('worldClose').onclick=()=>drawer.close();
    const form=$('worldCreate'), status=$('worldCreateStatus'), identity=member.id;
    form.onsubmit=async event=>{
      event.preventDefault();
      const button=event.submitter;if(button)button.disabled=true;
      const name=form.elements.name.value.trim(),timezone=form.elements.timezone.value;
      try{
        if(!name)throw Error('Enter a workspace name.');
        const {data,error}=await db.rpc('create_market_workspace',{
          tenant,country_code:country.code,workspace_name:name,workspace_timezone:timezone
        });
        if(error)throw error;
        if(member?.id!==identity||!form.isConnected||!drawer.open)return;
        await refreshMarkets(data,{fresh:true});
        if(member?.id!==identity)return;
        if(workspace?.id!==data)throw Error('Workspace was saved. Reopen World markets and select Open beside this country.');
        if(drawer.open&&form.isConnected)drawer.close();
        navigate('settings');
        toast('Workspace open. Assign its country owner in Settings.');
      }catch(error){
        const message=error.code==='PGRST202'?'Run 006_tenant_workspace_management.sql in the live Supabase project, then try again.':error.message||'Could not create the workspace.';
        if(status.isConnected&&drawer.open)status.textContent=message;
        else if(member?.id===identity)toast(message);
      }
      finally{if(button)button.disabled=false;}
    };
    if(!drawer.open)drawer.showModal();
  }

  function snapshotsFor(c){
    return reports.filter(r=>r.campaign_id===c.id&&r.channel===channel(c)&&(performanceSource==='cumulative'?r.period==='cumulative':
      r.period!=='cumulative'&&(!selectedReportFrom||r.period>=selectedReportFrom)&&(!selectedReportTo||r.period<=selectedReportTo)));
  }
  function hasResults(c){return snapshotsFor(c).length>0||(performanceSource==='cumulative'&&Boolean(flowData(c.id).metrics));}
  function cumulativeMetrics(id){return reports.find(row=>row.campaign_id===id&&row.period==='cumulative')?.metrics; }
  function metricsFor(c){
    const list=snapshotsFor(c);
    if(performanceSource==='cumulative')return list[0]?.metrics||flowData(c.id).metrics||{};
    const totals={};
    for(const key of Object.keys(metricNames)){
      if(list.length&&list.every(row=>Number.isFinite(row.metrics[key])))totals[key]=list.reduce((sum,row)=>sum+row.metrics[key],0);
    }
    return totals;
  }
  function funnel(c,m){
    const chain=lanes[channel(c)].concat(Number.isFinite(m.converted)?['converted']:[]);
    const largest=Math.max(1,...chain.map(k=>m[k]||0));
    const steps=chain.map((key,index)=>{
      const count=m[key],prev=index?m[chain[index-1]]:null;
      const gap=Number.isFinite(count)&&Number.isFinite(prev)?prev-count:null;
      const detail=!index?'Starting audience':gap===null?'Adjacent counts unavailable':gap<0?
        'Count exceeds previous stage by '+num(-gap):num(gap)+' drop-off · '+ratio(gap,prev)+' of '+metricNames[chain[index-1]];
      const width=Number.isFinite(count)&&count>0?Math.max(3,100*count/largest):0;
      return '<button type="button" class="funnel-step" style="--step:'+index+';--width:'+width+'%" aria-describedby="funnel-tip-'+index+'">'+(width?'<span class="funnel-shape"></span>':'')+'<span class="funnel-label">'+esc(metricNames[key])+'</span><strong>'+num(count)+'</strong><span role="tooltip" class="funnel-tip" id="funnel-tip-'+index+'">'+esc(detail)+'</span></button>';
    }).join('');
    const denom=channel(c)==='push'?'delivered':'viewed';
    return '<section class="funnel"><div class="funnel-heading"><div><h3>'+esc(contentTitle(c))+'</h3><p>'+esc(channel(c)==='push'?'Push':'In-app')+' · '+esc(c.date)+'</p></div><div><strong>'+ratio(m.clicked,m[denom])+'</strong><small>Clicks ÷ '+denom+'</small></div></div><div class="funnel-stages">'+steps+'</div>'+
      '<div class="funnel-extras">'+['queued','failed','dismissed','revenue_minor'].filter(k=>Number.isFinite(m[k])).map(k=>'<span>'+esc(metricNames[k])+': <b>'+num(m[k])+'</b></span>').join('')+'</div>'+
      '<p class="funnel-note">Hover or focus on a stage to see the drop-off. Counts are taken from the imported report.</p></section>';
  }
  function performance(){
    const rows=campaigns.filter(c=>hasResults(c)||c.completed).sort((a,b)=>b.date.localeCompare(a.date));
    const focused=rows.find(c=>c.id===reportSelected)||rows[0];
    const totals={push:{clicked:0,den:0},inapp:{clicked:0,den:0}};
    for(const c of rows){
      const kind=channel(c),m=metricsFor(c),d=m[kind==='push'?'delivered':'viewed'];
      if(Number.isFinite(m.clicked)&&d>0){totals[kind].clicked+=m.clicked;totals[kind].den+=d;}
    }
    panel.innerHTML=heading('Campaign Performance','CPaaS results · '+labelMount(),(focused?'<button class="btn" id="inspectReport">Open campaign</button>':'')+(canEdit()?'<button class="btn primary" id="openResultsImport">Upload CPaaS CSV</button>':''))+
      '<div class="perf-controls"><label>Reporting mode<select id="performanceSource">'+option('cumulative','Cumulative snapshots',performanceSource)+option('daily','Daily snapshots',performanceSource)+'</select></label>'+
      (performanceSource==='daily'?'<label>From<input type="date" id="reportFrom" value="'+esc(selectedReportFrom)+'"></label><label>To<input type="date" id="reportTo" value="'+esc(selectedReportTo)+'"></label>':'')+'</div>'+
      '<div class="command-kpis"><div><b>'+rows.filter(hasResults).length+'</b><span>Campaigns with results</span></div><div><b>'+ratio(totals.push.clicked,totals.push.den)+'</b><span>Push CTR</span></div><div><b>'+ratio(totals.inapp.clicked,totals.inapp.den)+'</b><span>In-app click rate</span></div></div>'+
      (focused?'<div class="performance-grid"><section>'+funnel(focused,metricsFor(focused))+'</section><section class="report-list"><h2>Campaigns</h2>'+rows.map(c=>{
        const m=metricsFor(c);
        return '<button class="report-row '+(focused.id===c.id?'selected':'')+'" data-result="'+esc(c.id)+'"><span><b>'+esc(contentTitle(c))+'</b><small>'+esc(c.date+' · '+FORMATS[c.format].label)+'</small></span><span>'+ratio(m.clicked,m[channel(c)==='push'?'delivered':'viewed'])+'</span></button>';
      }).join('')+'</section></div>':'<p class="blank-panel">Upload a CPaaS report to see campaign funnels.</p>');
    if($('openResultsImport'))$('openResultsImport').onclick=()=>openImport();
    if($('inspectReport'))$('inspectReport').onclick=()=>openCampaign(focused.id,'results');
    $('performanceSource').onchange=e=>{performanceSource=e.target.value;performance();};
    if($('reportFrom'))$('reportFrom').onchange=e=>{selectedReportFrom=e.target.value;performance();};
    if($('reportTo'))$('reportTo').onchange=e=>{selectedReportTo=e.target.value;performance();};
    panel.querySelectorAll('[data-result]').forEach(b=>b.onclick=()=>{reportSelected=b.dataset.result;performance();});
  }
  async function assets(){
    if(panel.firstElementChild?.dataset.assets===workspace?.id)return;
    const scope=workspace.id;
    panel.innerHTML=heading('Creative assets','Approved or reusable creative · '+labelMount());
    panel.firstElementChild.dataset.assets=scope;
    try{
      const stored=await loadRows('workspace_assets','id',scope);
      if(page!=='assets'||workspace?.id!==scope)return;
      const append=document.createElement('div');
      append.innerHTML=(canEdit()?'<form id="assetUpload"><label>Creative name<input required maxlength="120" name="name"></label><label>Image<input required type="file" name="file" accept="image/png,image/jpeg,image/gif,image/webp"></label><button class="btn primary">Save asset</button><p id="assetMessage" role="status"></p></form>':'')+
        '<div class="asset-grid">'+stored.map(a=>'<article>'+banner({image_data:a.image_data})+'<h3>'+esc(a.name)+'</h3>'+
          (canEdit()?'<button class="btn" data-attach="'+esc(a.id)+'">Attach to campaign</button>':'')+
          (canEdit()&&(workspaceAdmin()||a.uploaded_by===member.id)?'<button class="btn" data-remove="'+esc(a.id)+'">Remove</button>':'')+'</article>').join('')+'</div>'+(stored.length?'':'<p>No creatives uploaded yet.</p>');
      panel.append(append);
      const form=$('assetUpload');
      if(form)form.onsubmit=async e=>{
        e.preventDefault();
        const data=new FormData(form), file=data.get('file');
        if(!file?.size||file.size>2000000||!['image/png','image/jpeg','image/gif','image/webp'].includes(file.type)){
          $('assetMessage').textContent='Choose a PNG, JPEG, GIF, or WebP under 2 MB.';return;
        }
        e.submitter.disabled=true;
        const name=String(data.get('name')).trim();
        try{
          const encoded=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});
          const {error}=await db.from('workspace_assets').insert({workspace_id:scope,name,image_data:encoded});
          if(error)throw error;
          if(page==='assets'&&workspace?.id===scope){panel.replaceChildren();assets();}
        }catch(error){if($('assetMessage'))$('assetMessage').textContent=error.message||'Could not save the image.';}
        finally{e.submitter.disabled=false;}
      };
      append.querySelectorAll('[data-remove]').forEach(b=>b.onclick=async()=>{
        if(!confirm('Remove this saved asset? Existing campaign copies stay attached.'))return;
        const {error}=await db.from('workspace_assets').delete().eq('id',b.dataset.remove).eq('workspace_id',scope);
        if(error)toast(error.message);else if(page==='assets'&&workspace?.id===scope){panel.replaceChildren();assets();}
      });
      append.querySelectorAll('[data-attach]').forEach(b=>b.onclick=()=>{
        const a=stored.find(x=>x.id===b.dataset.attach);if(!a)return;
        drawer.innerHTML='<header><h2 id="detailsTitle">Attach creative</h2><button class="btn" id="closeDetails">Close</button></header><form id="attachAsset"><label>Campaign<select id="assetTarget" required>'+option('','Select campaign','')+campaigns.map(c=>option(c.id,contentTitle(c),'' )).join('')+'</select></label><button class="btn primary">Attach</button></form>';
        $('closeDetails').onclick=()=>drawer.close();
        $('attachAsset').onsubmit=e=>{
          e.preventDefault();
          if(canEdit()&&workspace?.id===scope)updateField($('assetTarget').value,'image_data',a.image_data);
          drawer.close();
        };
        drawer.showModal();
      });
    }catch(error){if(page==='assets'&&workspace?.id===scope)panel.insertAdjacentHTML('beforeend','<p role="alert">'+esc(error.message)+'</p>');}
  }
  function importHeader(value){return normalize(String(value).replace(/[()]/g,'')).replace(/[^a-z0-9 ]/g,'').trim();}
  function openImport(initial=''){
    if(!canEdit())return;
    let raw=[], headers=[], mapping={}, selections=new Map(), filename='', mode='cumulative';
    const scope=workspace.id;
    importer.innerHTML='<header><div><h2 id="resultsHeading">Import CPaaS report</h2><p>'+esc(labelMount())+'</p></div><button class="btn" id="closeResults">Close</button></header>'+
      '<div class="import-body"><div class="import-upload" id="resultDrop"><label>Choose or drop a CPaaS CSV<input type="file" id="resultFile" accept=".csv,text/csv"></label></div>'+
      '<label>Report type<select id="resultMode"><option value="cumulative">Cumulative totals by campaign</option><option value="daily">One row per campaign and date</option></select></label>'+
      '<div id="resultMapping"></div><div id="resultMatches"></div><p id="resultMessage" role="status"></p><button class="btn primary" id="saveResults" disabled>Import valid rows</button></div>';
    const message=$('resultMessage'), save=$('saveResults');
    $('closeResults').onclick=()=>importer.close();
    $('resultMode').onchange=e=>{mode=e.target.value;preview();};
    const labelFields={'campaign id':'CPaaS campaign ID',date:'Report date',...metricNames};
    async function readFile(file){
      if(!file)return;
      try{
        if(file.size>5000000)throw Error('Choose a report CSV under 5 MB.');
        const parsed=parseCsv(await file.text());
        if(!importer.open||workspace?.id!==scope)return;
        if(parsed.length<2||parsed.length>501)throw Error('Upload a header and 1–500 report rows.');
        headers=parsed[0];raw=parsed.slice(1);filename=file.name;selections=new Map();
        if(initial&&raw.length===1)selections.set(0,initial);
        const remembered=get(prefsKey()+':report-map:'+headers.map(importHeader).join('|'),{});
        mapping={};
        for(const [key,names] of Object.entries(aliases)){
          const found=headers.findIndex(h=>names.includes(importHeader(h)));
          mapping[key]=Number.isInteger(remembered[key])&&remembered[key]>=-1&&remembered[key]<headers.length?remembered[key]:found;
        }
        $('resultMapping').innerHTML='<details open><summary>1. Review column mapping</summary><div class="result-map">'+Object.entries(labelFields).map(([key,label])=>'<label>'+esc(label)+'<select data-map="'+esc(key)+'">'+option('-1','Skip',String(mapping[key]))+headers.map((h,i)=>option(String(i),h,String(mapping[key]))).join('')+'</select></label>').join('')+'</div></details>';
        importer.querySelectorAll('[data-map]').forEach(s=>s.onchange=()=>{mapping[s.dataset.map]=Number(s.value);preview();});
        preview();
      }catch(e){raw=[];$('resultMapping').replaceChildren();$('resultMatches').replaceChildren();save.disabled=true;message.textContent=e.message;}
    }
    const drop=$('resultDrop');
    drop.addEventListener('dragover',e=>e.preventDefault());
    drop.addEventListener('drop',e=>{e.preventDefault();e.stopPropagation();readFile(e.dataTransfer.files[0]);});
    $('resultFile').onchange=e=>readFile(e.target.files[0]);
    function choices(){
      const existing=new Set(reports.map(r=>r.campaign_id+'|'+r.period));
      const used=new Set();
      return raw.map((row,index)=>{
        const id=String(row[mapping['campaign id']]||'').trim();
        const matches=id?campaigns.filter(c=>String(flowData(c.id).cpaas||'').trim()===id):[];
        const selected=selections.has(index)?selections.get(index):matches.length===1?matches[0].id:'';
        const period=mode==='daily'?dateValue(String(row[mapping.date]||'').trim()):'cumulative';
        const metrics={};let issue='';
        for(const key of Object.keys(metricNames)){
          const value=String(row[mapping[key]]||'').trim();
          if(!value)continue;
          if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value)||value.replaceAll(',','').length>15){issue='Invalid '+metricNames[key];break;}
          metrics[key]=Number(value.replaceAll(',',''));
        }
        const entryKey=selected+'|'+period;
        if(!selected)issue='Choose a campaign';
        else if(!period)issue='Missing or invalid report date';
        else if(!Object.keys(metrics).length)issue=issue||'No recognized counts';
        if(!issue&&used.has(entryKey))issue='Duplicate campaign and reporting date in this file';
        if(!issue)used.add(entryKey);
        return {id,period,selected,issue,existing:existing.has(entryKey),metrics};
      });
    }
    function preview(){
      const list=choices(), good=list.filter(r=>!r.issue).length;
      const target=$('resultMatches');
      target.innerHTML=list.length?'<h3>2. Confirm campaign matches</h3><div class="regional-table"><table><thead><tr><th>CSV campaign ID</th><th>Campaign</th><th>Report period</th><th>Status</th></tr></thead><tbody>'+
        list.map((r,i)=>'<tr><td>'+esc(r.id||'—')+'</td><td><select aria-label="Match report row '+(i+1)+'" data-match="'+i+'">'+option('','Choose a campaign',r.selected)+campaigns.map(c=>option(c.id,contentTitle(c)+' · '+c.date,r.selected)).join('')+'</select></td><td>'+esc(r.period||'—')+'</td><td class="'+(r.issue?'launch-warning':'match-ok')+'">'+esc(r.issue||(r.existing?'Updates existing report':'Ready'))+'</td></tr>').join('')+'</tbody></table></div>':'';
      target.querySelectorAll('[data-match]').forEach(s=>s.onchange=()=>{selections.set(Number(s.dataset.match),s.value);preview();});
      message.textContent=list.length?good+' of '+list.length+' rows ready. Only ready rows will import.':'';
      save.disabled=!good;
    }
    save.onclick=async()=>{
      const valid=choices().filter(r=>!r.issue).map(r=>({campaign_id:r.selected,period:r.period,metrics:r.metrics}));
      if(!valid.length||workspace?.id!==scope)return;
      save.disabled=true;
      try{
        const {data,error}=await db.rpc('import_campaign_results',{scope,entries:valid,filename});
        if(error)throw error;
        if(workspace?.id!==scope||!importer.open)return;
        set(prefsKey()+':report-map:'+headers.map(importHeader).join('|'),mapping);
        performanceSource=mode;reportSelected=valid[0].campaign_id;
        importer.close();navigate('performance');await reloadReports();toast('Imported '+data+' report rows');
      }catch(e){message.textContent=e.message;save.disabled=false;}
    };
    if(!importer.open)importer.showModal();
  }
  $('productNav').querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>navigate(b.dataset.page));
  $('tenantShortcut').onclick=()=>navigate('settings');
  window.flowProduct={paint,reset,refreshMarkets,error,zone,zoneLabel,reloadReports,clearReports,openCampaign,navigate,cumulativeMetrics};
})();
