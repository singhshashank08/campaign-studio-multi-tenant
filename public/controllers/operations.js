/* Campaign operations: workflow, launch QA, audience planning, measurement, templates and reporting. */
(()=>{
  const dialog=$('operationsDialog');
  const stages=['Draft','In review','Approved','Scheduled','Live','Reported'];
  const checks={audienceChecked:'Audience file checked',deeplink:'Deeplink tested',android:'Android creative checked',ios:'iOS creative checked'};
  const inputs={market:'Market',lob:'Line of business',funnel:'Funnel stage',segment:'Audience segment / reference',size:'Audience size',holdout:'Holdout size',suppress:'Purchaser suppression / exclusions',followup:'Follow-up date',cpaas:'CPaaS campaign ID',scheduled:'Scheduled local date and time',audienceFile:'Audience file reference',destination:'CTA destination / deeplink',blocker:'Blocker reason'};
  const metricLabels={recipients:'Recipients',sent:'Sent',delivered:'Delivered',failed:'Failed',viewed:'Viewed',clicked:'CTA clicked',queued:'Queued'};
  const builtin=[
    ['Link Account','mau','push','new'],['App Migration','switch','push','old'],
    ['Bill Pay','mtu','push','new'],['App Exclusive Win-back','fmc','takeover','new']
  ].map(([name,kpi,format,app])=>({name,campaign:{name,kpi,format,app,audience:'',header:'',body:'',cta:'',creative:'',owner:'',notes:''},details:{market:'Jamaica'}}));
  let rows=new Map(),templates=[],selected=new Set(),tab='launch',campaignId='',lastError='',loadPromise,loadEpoch=0;
  const campaign=()=>campaigns.find(c=>c.id===campaignId);
  const record=id=>rows.get(id)||{details:{},review_log:[]};
  const details=id=>record(id).details;
  const stage=id=>details(id).stage||'Draft';
  const option=(value,label,chosen)=>'<option value="'+esc(value)+'" '+(String(value)===String(chosen)?'selected':'')+'>'+esc(label)+'</option>';
  const options=(values,chosen)=>values.map(v=>option(v,v,chosen)).join('');
  const plannedDate=()=>inMonth({date:TODAY})?TODAY:iso(view.y,view.m,1);
  const hasValue=v=>v!==undefined&&v!==null&&v!=='';
  const toInt=v=>hasValue(v)?Number(v):null;

  function readiness(id){
    const d=details(id), c=campaigns.find(row=>row.id===id);
    if(d.blocker?.trim())return 'Blocked';
    const appChecks=c?.app==='old'||(d.android&&d.ios);
    const copyCurrent=d.approval&&['header','body','cta','creative','format','app','audience'].every(k=>d.approval.copy[k]===c?.[k]);
    if(copyCurrent&&['Approved','Scheduled','Live','Reported'].includes(stage(id))&&d.cpaas&&d.scheduled&&d.audienceFile&&d.audienceChecked&&d.deeplink&&appChecks)return 'Ready';
    return stage(id);
  }
  function refreshBadges(){
    document.querySelectorAll('.ev[data-id] .op-badge').forEach(node=>paintBadge(node,node.closest('.ev').dataset.id));
  }
  function paintBadge(node,id){
    const label=readiness(id);
    node.textContent=label;
    node.hidden=label==='Draft';
    node.className='op-badge '+(label==='Blocked'?'op-blocked':label==='Ready'?'op-ready':'');
  }
  function chip(node,c){
    const badge=document.createElement('span');
    paintBadge(badge,c.id);
    node.append(badge);
  }
  function sheetSelect(cell,c){
    const box=document.createElement('input');
    box.className='op-select';box.type='checkbox';box.checked=selected.has(c.id);
    box.setAttribute('aria-label','Select for bulk edit: '+(c.name||c.header));
    box.onchange=()=>{if(box.checked)selected.add(c.id);else selected.delete(c.id);decorate();};
    cell.append(box);
  }
  function decorate(){
    $('operationsBtn').textContent=selected.size?'Operations · '+selected.size+' selected':'Operations';
  }
  async function afterRefresh(){
    if(loadPromise||!member)return;
    const epoch=loadEpoch;
    loadPromise=(async()=>{
      try{
        const [ops,saved]=await Promise.all([loadRows('campaign_operations','campaign_id'),loadRows('campaign_templates')]);
        if(epoch!==loadEpoch)return;
        rows=new Map(ops.map(r=>[r.campaign_id,r]));templates=saved;lastError='';
        refreshBadges();
        window.flowProduct?.paint();
        if(!document.querySelector("#grid .dragging"))renderCalendar();
        if(dialog.open){$('opsConnection').textContent='';if(tab==='performance')renderPerformanceTable();}
      }catch(error){
        if(epoch!==loadEpoch)return;
        lastError=error.code==='PGRST205'||error.code==='42P01'
          ? 'Run supabase/002_campaign_operations.sql in Supabase to enable Operations.' : error.message;
        if(dialog.open)$('opsConnection').textContent=lastError;
      }
    })();
    try{await loadPromise;}finally{if(epoch===loadEpoch)loadPromise=null;}
  }
  function reset(){
    loadEpoch++;loadPromise=null;rows.clear();templates=[];selected.clear();lastError='';
    if(dialog.open)dialog.close();
  }
  function note(text){const target=$('opsMessage');if(target)target.textContent=text;}
  async function write(id,changes,comment='',mentioned=''){
    if(!canEdit())throw Error('Editing requires workspace editor access.');
    if(lastError)throw Error(lastError);
    const body={target:id,changes,comment_text:comment};
    if(mentioned)body.mentioned=mentioned;
    const {error}=await db.rpc(mentioned?'save_operations_with_mention':'save_campaign_operations',body);
    if(error)throw error;
    if(loadPromise)await loadPromise;
    await afterRefresh();
  }
  async function action(button,run){
    button.disabled=true;note('Saving…');
    try{await run();note('Saved');}
    catch(error){note(error.message||'Could not save. Try again.');}
    finally{button.disabled=false;}
  }

  async function open(id){
    if(!ready){toast('Open a market workspace first');return;}
    const epoch=loadEpoch;
    await (loadPromise||afterRefresh());
    if(epoch!==loadEpoch||!member)return;
    campaignId=id||'';
    tab=!canEdit()?'weekly':id?'launch':selected.size?'bulk':'launch';
    render();
    if(!dialog.open)dialog.showModal();
  }
  function render(){
    const tabs=canEdit()?{launch:'Launch & review',performance:'Performance',bulk:'Bulk edit',templates:'Templates',weekly:'Weekly report'}:{weekly:'Weekly report'};
    const picker=campaigns.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(c=>option(c.id,c.date+' · '+(c.header||c.name),campaignId)).join('');
    dialog.innerHTML='<header class="op-header"><div><small>FLOW+ GROWTH OPERATIONS</small><h2 id="opsTitle">Campaign Operations</h2></div><button class="btn" id="opsClose">Close</button></header>'+
      '<nav class="op-nav" aria-label="Operations views">'+Object.entries(tabs).map(([key,label])=>'<button class="btn '+(key===tab?'primary':'')+'" data-tab="'+key+'">'+label+'</button>').join('')+'</nav>'+
      '<div class="op-shell"><label class="op-field">Campaign<select id="opsCampaign">'+option('','Select a campaign',campaignId)+picker+'</select></label>'+
      '<p id="opsConnection" class="op-error" role="status">'+esc(lastError)+'</p><section id="opsContent"></section><p id="opsMessage" role="status"></p></div>';
    $('opsClose').onclick=()=>dialog.close();
    $('opsCampaign').onchange=e=>{campaignId=e.target.value;renderContent();};
    dialog.querySelectorAll('[data-tab]').forEach(button=>button.onclick=()=>{tab=button.dataset.tab;render();});
    renderContent();
  }
  function renderContent(){
    note('');
    if(tab==='launch')renderLaunch();
    if(tab==='performance')renderPerformance();
    if(tab==='bulk')renderBulk();
    if(tab==='templates')renderTemplates();
    if(tab==='weekly')renderWeekly();
  }
  function field(key,value,type='text'){
    return '<label class="op-field">'+inputs[key]+'<input name="'+key+'" type="'+type+'" '+(type==='number'?'min="0" step="1" ':'')+'value="'+esc(value)+'"></label>';
  }
  function overlap(id,values){
    const c=campaigns.find(x=>x.id===id), segment=normalize(values.segment);
    if(!segment||!c)return [];
    return campaigns.filter(other=>{
      const d=details(other.id);
      return other.id!==id&&normalize(d.segment)===segment&&
        Math.abs(Date.parse(other.date)-Date.parse(c.date))<=86400000;
    });
  }
  function renderLaunch(){
    const c=campaign();
    if(!c){$('opsContent').innerHTML='<p>Select a saved campaign to plan, review, or launch it.</p>';return;}
    const r=record(c.id),d=r.details,approval=d.approval;
    const changed=approval&&['header','body','cta','creative','format','app','audience'].some(k=>approval.copy[k]!==c[k]);
    $('opsContent').innerHTML='<form id="opsLaunch" class="op-form"><div class="op-section"><h3>Review and approval</h3><div class="op-grid">'+
      '<label class="op-field">Workflow stage<select name="stage">'+options(stages,stage(c.id))+'</select></label>'+
      '<label class="op-field">Reviewer<select name="reviewer">'+option('','Unassigned',d.reviewer)+Object.values(people).map(p=>option(p.id,p.name,d.reviewer)).join('')+'</select></label></div>'+
      (approval?'<p>'+esc('Approved by '+person(approval.by)+' · '+stamp(approval.at))+(changed?' · Campaign copy changed after approval':'')+'</p><details><summary>View approved copy</summary><p>'+esc(approval.copy.header)+'</p><p>'+esc(approval.copy.body)+'</p><p>'+esc(approval.copy.cta)+'</p></details>':'')+
      '<label class="op-field">Review comment<textarea name="comment" maxlength="2000" rows="2"></textarea></label>'+
      '<label class="op-field">Mention a teammate<select name="mentioned" aria-describedby="mentionHelp"><option value="">No mention</option></select></label><p id="mentionHelp" class="op-hint">Choose a teammate to email them this comment.</p>'+
      '<ul class="op-log">'+r.review_log.slice(-12).reverse().map(e=>'<li><b>'+esc(person(e.by))+'</b> · '+esc(stamp(e.at))+'<div>'+esc(e.text)+'</div></li>').join('')+'</ul></div>'+
      '<div class="op-section"><h3>CPaaS launch checklist <span class="op-inline">'+esc(readiness(c.id))+'</span></h3><div class="op-grid">'+field('cpaas',d.cpaas)+field('scheduled',d.scheduled,'datetime-local')+field('audienceFile',d.audienceFile)+field('destination',d.destination)+field('blocker',d.blocker)+
      '<label class="op-field">Blocker owner<select name="blockOwner">'+option('','Unassigned',d.blockOwner)+Object.values(people).map(p=>option(p.id,p.name,d.blockOwner)).join('')+'</select></label>'+
      '<p id="opsTimezone"></p></div><div class="op-checks">'+Object.entries(checks).map(([k,label])=>'<label><input type="checkbox" name="'+k+'" '+(d[k]?'checked':'')+'>'+label+'</label>').join('')+'<label><input type="checkbox" name="festival" '+(d.festival?'checked':'')+'>Festival campaign / approved exception</label></div></div>'+
      '<div class="op-section"><h3>Audience and retargeting</h3><div class="op-grid">'+
      '<label class="op-field">Line of business<select name="lob">'+options(['','Prepaid','Postpaid','Fixed','FMC'],d.lob||'')+'</select></label>'+
      field('funnel',d.funnel)+field('segment',d.segment)+field('size',d.size,'number')+field('holdout',d.holdout,'number')+field('suppress',d.suppress)+field('followup',d.followup,'date')+
      '</div><p id="opsOverlap" class="op-error"></p></div><button class="btn primary" type="submit">Save operations</button></form>';
    const form=$('opsLaunch');
    if(canEdit()){
      const scope=workspace.id;
      db.rpc('workspace_mention_people',{scope}).then(({data,error})=>{
        if(!form.isConnected||workspace?.id!==scope)return;
        if(error){form.querySelector('#mentionHelp').textContent='Mentions could not load. You can still save a regular comment.';return;}
        form.elements.mentioned.insertAdjacentHTML('beforeend',data.map(p=>option(p.id,'@'+p.name,'')).join(''));
      });
    }
    function warnings(){
      $('opsTimezone').textContent=window.flowProduct.zoneLabel()+' ('+window.flowProduct.zone()+')';
      const clashes=overlap(c.id,{segment:form.elements.segment.value});
      $('opsOverlap').textContent=clashes.length?'Audience overlap ±1 day: '+clashes.map(x=>x.date+' '+(x.header||x.name)).join(', '):'';
    }
    form.oninput=warnings;warnings();
    form.onsubmit=e=>{
      e.preventDefault();
      const data=new FormData(form),comment=data.get('comment');
      const mentioned=data.get('mentioned')||'';
      if(mentioned&&!String(comment||'').trim()){note('Enter a comment to mention a teammate.');return;}
      const values=Object.fromEntries(data);delete values.comment;delete values.mentioned;
      for(const key of [...Object.keys(checks),'festival'])values[key]=data.has(key);
      values.size=toInt(values.size);values.holdout=toInt(values.holdout);
      if(values.holdout!==null&&(values.size===null||values.holdout>values.size)){note('Holdout must be within the audience size.');return;}
      const patchValues=Object.fromEntries(Object.entries(values).filter(([key,value])=>value!==(d[key]??(key==='stage'?'Draft':undefined))));
      if(changed&&values.stage==='Approved')patchValues.stage='Approved';
      action(e.submitter,async()=>{await write(c.id,patchValues,comment,mentioned);if(mentioned)window.flowProfile.requestDelivery();renderLaunch();});
    };
  }
  const measurementTypes={push:['recipients','sent','delivered','failed','viewed','clicked'],inapp:['recipients','sent','queued','viewed','clicked']};
  const pct=(a,b)=>typeof a==='number'&&b>0?(100*a/b).toFixed(1)+'%':'—';
  const rate=(metrics,kind)=>pct(metrics.clicked,kind==='push'?metrics.delivered:metrics.viewed);
  const number=v=>typeof v==='number'?v.toLocaleString('en-US'):'—';
  function renderPerformance(){
    const c=campaign();
    const form=c?'<form id="opsMetrics" class="op-form op-section"><h3>Record campaign results</h3><p>Import one CSV row for this campaign or enter the totals manually. Saving replaces the previous totals for this campaign.</p>'+
      '<label class="op-field">Results CSV<input type="file" id="opsResultFile" accept=".csv,text/csv"></label><div id="opsMetricInputs" class="op-grid"></div><button class="btn primary" type="submit">Save results</button></form>':'';
    $('opsContent').innerHTML=form+'<div class="op-section"><h3>Results dashboard</h3><label class="op-field">Channel<select id="opsChannel"><option value="">All channels</option><option value="push">Push</option><option value="inapp">In-app</option></select></label><label class="op-field">Audience / segment filter<input type="search" id="opsAudienceFilter"></label><div id="opsResultTable"></div></div>';
    if(c){
      const kind=c.format==='push'?'push':'inapp', cur=details(c.id).metrics||{};
      $('opsMetricInputs').innerHTML=measurementTypes[kind].map(k=>'<label class="op-field">'+metricLabels[k]+'<input type="number" min="0" step="1" name="'+k+'" value="'+esc(cur[k])+'"></label>').join('');
      const f=$('opsMetrics');
      $('opsResultFile').onchange=async e=>{
        const file=e.target.files[0];if(!file)return;
        try{
          const rows=parseCsv(await file.text());
          if(rows.length!==2)throw Error('Provide one header and one campaign totals row.');
          const aliases={rec:'recipients','total recipients':'recipients','sent notifications':'sent','delivered push impressions':'delivered','push impressions':'delivered','cta clicked':'clicked','cta clicks':'clicked','clicked on the cta':'clicked','queued not yet viewed':'queued','cpaas campaign id':'cpaas','campaign id':'cpaas'};
          const imported={};
          rows[0].forEach((head,i)=>{
            const clean=normalize(head.replace(/[()]/g,''));
            const key=aliases[clean]||clean;
            const value=(rows[1][i]||'').trim();
            if(key==='cpaas'&&value&&details(c.id).cpaas&&value!==details(c.id).cpaas)throw Error('CSV campaign ID does not match the saved CPaaS ID.');
            if(!measurementTypes[kind].includes(key))return;
            if(value&&!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value))throw Error('Invalid count for '+metricLabels[key]+'.');
            imported[key]=value.replaceAll(',','');
          });
          if(!Object.keys(imported).length)throw Error('No recognized metric columns for this channel.');
          for(const key of measurementTypes[kind])f.elements[key].value=imported[key]??'';
          note('CSV loaded. Review the counts and select Save results.');
        }catch(error){note(error.message);}
      };
      f.onsubmit=e=>{
        e.preventDefault();
        const metrics=Object.fromEntries([...new FormData(f)].filter(([,v])=>hasValue(v)).map(([k,v])=>[k,Number(v)]));
        if(!Object.keys(metrics).length){note('Enter at least one result count.');return;}
        if(Object.values(metrics).some(v=>!Number.isSafeInteger(v)||v<0)){note('Use non-negative whole numbers.');return;}
        action(e.submitter,()=>write(c.id,{metrics,measuredAt:new Date().toISOString()}));
      };
    }
    $('opsChannel').onchange=renderPerformanceTable;$('opsAudienceFilter').oninput=renderPerformanceTable;
    renderPerformanceTable();
  }
  function renderPerformanceTable(){
    const target=$('opsResultTable');if(!target)return;
    const kind=$('opsChannel').value, q=normalize($('opsAudienceFilter').value);
    const list=campaigns.filter(c=>(!kind||(c.format==='push'?'push':'inapp')===kind)&&details(c.id).metrics&&normalize([c.audience,details(c.id).segment,details(c.id).lob].join(' ')).includes(q));
    const cols=Object.keys(metricLabels);
    target.innerHTML=list.length?'<div class="op-table"><table><thead><tr><th>Campaign</th><th>Channel</th><th>CPaaS ID</th>'+cols.map(k=>'<th>'+metricLabels[k]+'</th>').join('')+'<th>Click rate</th><th>Reach gap</th></tr></thead><tbody>'+
      list.sort((a,b)=>b.date.localeCompare(a.date)).map(c=>{
        const d=details(c.id),m=d.metrics,k=c.format==='push'?'push':'inapp';
        const gap=m.recipients>0&&typeof m.sent==='number'&&m.recipients>=m.sent?(m.recipients-m.sent)/m.recipients:null;
        return '<tr><td>'+esc(c.header||c.name)+'</td><td>'+esc(k==='push'?'Push':'In-app')+'</td><td>'+esc(d.cpaas||'—')+'</td>'+cols.map(col=>'<td>'+number(m[col])+'</td>').join('')+'<td>'+rate(m,k)+'</td><td class="'+(gap>=.30?'op-error':'')+'">'+(gap===null?'—':(gap*100).toFixed(1)+'%')+'</td></tr>';
      }).join('')+'</tbody></table></div><p class="op-hint">Push click rate uses delivered. In-app click rate uses viewed. A reach gap of 30% or higher is highlighted.</p>':'<p>No matching results saved.</p>';
  }

  function renderBulk(){
    const chosen=campaigns.filter(c=>selected.has(c.id));
    $('opsContent').innerHTML='<form id="opsBulk" class="op-form op-section"><h3>Bulk edit · '+chosen.length+' selected</h3><p>Use the checkboxes next to rows in Sheet. Fill in the fields to update across selected campaigns.</p>'+
      '<div class="op-grid"><label class="op-field">New date<input type="date" name="date"></label><label class="op-field">Owner<input name="owner"></label><label class="op-field">Campaign status<select name="status">'+option('','Keep current','')+options(STATUS,'')+'</select></label></div>'+
      '<div class="op-checks"><button class="btn primary" '+(chosen.length?'':'disabled')+'>Apply bulk edit</button><button type="button" class="btn" id="opsClear">Clear selection</button></div></form>';
    $('opsClear').onclick=()=>{selected.clear();decorate();renderBulk();queueSheetRender();};
    $('opsBulk').onsubmit=e=>{
      e.preventDefault();
      const values=Object.fromEntries([...new FormData(e.currentTarget)].filter(([,v])=>v.trim()));
      if(!Object.keys(values).length){note('Choose a date, owner, or status.');return;}
      const changes=chosen.map((c,i)=>{
        const patchValues={...values};
        if(values.date&&values.date!==c.date)patchValues.sort_order=nextOrder(values.date)+i*1024;
        if(values.status==='Done'||(values.status&&c.completed))patchValues.completed=values.status==='Done';
        return patch(c.id,patchValues);
      });
      changeRows(changes,'Updated '+changes.length+' campaigns');
      selected.clear();decorate();dialog.close();
    };
  }

  function renderTemplates(){
    const c=campaign(),all=[...builtin,...templates];
    $('opsContent').innerHTML='<div class="op-section"><h3>Campaign templates</h3><p>Start a new campaign with reusable settings and copy. Launch checklist items reset for each campaign.</p><div class="op-list">'+
      all.map((t,i)=>'<div><b>'+esc(t.name)+'</b><button class="btn" data-use="'+i+'">Use template</button></div>').join('')+'</div>'+
      (c?'<form id="opsTemplateSave" class="op-form"><label class="op-field">Save selected campaign as template<input required maxlength="120" name="name" value="'+esc(c.name)+'"></label><button class="btn primary">Save template</button></form>':'')+'</div>';
    dialog.querySelectorAll('[data-use]').forEach(button=>button.onclick=()=>{
      const t=all[Number(button.dataset.use)];
      dialog.close();
      openModal(null,null,null,{...t.campaign,date:plannedDate(),status:'Planned',previous_status:null,templateDetails:t.details,templateName:t.name});
    });
    const form=$('opsTemplateSave');
    if(form)form.onsubmit=e=>{
      e.preventDefault();
      const name=new FormData(form).get('name').trim(),d=details(c.id);
      if(!name){note('Enter a template name.');return;}
      const saved=Object.fromEntries(['name','kpi','format','app','audience','header','body','cta','creative','owner','notes'].map(k=>[k,c[k]]));
      const defaults=Object.fromEntries(['market','lob','funnel','segment','suppress'].filter(k=>d[k]).map(k=>[k,d[k]]));
      action(e.submitter,async()=>{
        const {error}=await db.from('campaign_templates').insert({workspace_id:workspace.id,name,campaign:saved,details:defaults});
        if(error)throw error;
        if(loadPromise)await loadPromise;
        await afterRefresh();renderTemplates();
      });
    };
  }
  function addDays(date,n){
    const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);
  }
  function renderWeekly(){
    $('opsContent').innerHTML='<div class="op-section"><h3>Weekly campaign report</h3><label class="op-field">Week starting<input id="opsWeek" type="date"></label><article id="opsWeeklyReport"></article><button class="btn primary" id="opsWeeklyExport">Download report</button></div>';
    const weekday=new Date(TODAY+'T00:00:00Z').getUTCDay();
    $('opsWeek').value=addDays(TODAY,-((weekday+6)%7));
    $('opsWeek').onchange=drawWeek;drawWeek();
  }
  function drawWeek(){
    const start=$('opsWeek').value;if(!start)return;
    const end=addDays(start,6),next=addDays(start,7),nextEnd=addDays(start,13);
    const period=campaigns.filter(c=>c.date>=start&&c.date<=end).sort((a,b)=>a.date.localeCompare(b.date));
    const launched=period.filter(c=>['Live','Reported'].includes(stage(c.id)));
    const blockers=period.filter(c=>details(c.id).blocker);
    const nextUp=campaigns.filter(c=>c.date>=next&&c.date<=nextEnd).sort((a,b)=>a.date.localeCompare(b.date));
    const label=c=>c.date+' · '+(c.header||c.name)+' · '+(details(c.id).market||'Jamaica');
    const topFor=kind=>period.filter(c=>(c.format==='push'?'push':'inapp')===kind).map(c=>{
      const m=window.flowProduct.cumulativeMetrics(c.id)||details(c.id).metrics||{},den=kind==='push'?m.delivered:m.viewed;
      return {c,score:typeof m.clicked==='number'&&den>0?m.clicked/den:-1,metrics:m};
    }).filter(x=>x.score>=0).sort((a,b)=>b.score-a.score).slice(0,3).map(x=>label(x.c)+' · '+rate(x.metrics,kind));
    const groups={'Launched':launched.map(label),'Top push campaigns':topFor('push'),'Top in-app campaigns':topFor('inapp'),'Blockers':blockers.map(c=>label(c)+' · '+details(c.id).blocker),'Next week':nextUp.map(c=>label(c)+' · '+stage(c.id))};
    $('opsWeeklyReport').innerHTML='<h3>'+esc(start+' to '+end)+'</h3>'+Object.entries(groups).map(([title,items])=>'<h4>'+esc(title)+'</h4>'+(items.length?'<ul>'+items.map(value=>'<li>'+esc(value)+'</li>').join('')+'</ul>':'<p>None recorded</p>')).join('');
    $('opsWeeklyExport').onclick=()=>{
      const html='<!doctype html><html lang="en"><meta charset="utf-8"><title>Flow+ Weekly Campaign Report</title><style>body{max-width:820px;margin:40px auto;padding:0 20px;font:15px/1.5 system-ui;color:#12324f}h1,h3,h4{margin-bottom:6px}</style><h1>Flow+ Weekly Campaign Report</h1>'+$('opsWeeklyReport').innerHTML+'</html>';
      const url=URL.createObjectURL(new Blob([html],{type:'text/html'})),a=document.createElement('a');
      a.href=url;a.download='flow-weekly-report-'+start+'.html';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
  }

  $('operationsBtn').onclick=()=>open();
  window.flowOperations={save:write,data:id=>details(id),afterRefresh,reset,decorate,chip,sheetSelect,open,readiness};
})();
