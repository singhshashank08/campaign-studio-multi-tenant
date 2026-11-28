/* AUTH AND DATABASE — Supabase is the source of truth. IndexedDB holds pending edits only. */
const $ = id=>document.getElementById(id);
const SUPABASE_URL=window.flowBackend.url;
const db=window.flowBackend.client;
window.flowIdle.setExpiryHandler(async()=>{
  // Hide the workspace and terminate the presence channel before the network request.
  await startTeam(null,{expired:true});
  await window.flowBackend.endSession();
});
let member, channel, live=false, ready=false, seeded=false, base=[], people={}, batches=[], pending=[], busy=false, issue='';
let refreshTimer, sessionEpoch=0, refreshVersion=0;
let workspace=null, workspaceRole=null;
const canEdit=()=>ready&&['editor','admin'].includes(workspaceRole);
const workspaceAdmin=()=>workspaceRole==='admin';
const fields=['date','kpi','format','app','audience','name','status','header','body','cta','creative','image_data','owner','notes','completed','sort_order','import_batch_id'];
const dataOf=row=>Object.fromEntries(fields.filter(k=>row[k]!==undefined).map(k=>[k,row[k]]));
const insert=row=>({id:row.id,action:'insert',values:dataOf(row)});
const patch=(id,values)=>({id,action:'update',values});
const remove=id=>({id,action:'delete'});
const order=(a,b)=>(a.sort_order||0)-(b.sort_order||0)||a.id.localeCompare(b.id);
const person=id=>people[id]?.name||'Team member';
const stamp=t=>t?new Date(t).toLocaleString('en-JM',{timeZone:window.flowProduct?.zone()||'America/Jamaica',dateStyle:'medium',timeStyle:'short'}):'';
const journal=new Promise(resolve=>{
  const req=indexedDB.open('flow-campaign-outbox',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('ops',{keyPath:'id'});
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>resolve(null);
});
async function disk(mode,action){
  const handle=await journal;
  if(!handle) throw Error('Browser storage unavailable');
  return new Promise((resolve,reject)=>{
    const tx=handle.transaction('ops',mode), req=action(tx.objectStore('ops'));
    tx.oncomplete=()=>resolve(req.result);
    tx.onerror=tx.onabort=()=>reject(tx.error);
  });
}
function status(){
  $('saveState').textContent=busy?'Saving…':pending.length?(issue?'Edits pending':'Saving…'):ready?'Saved':'Loading…';
  $('connection').hidden=!workspace||!(issue||!navigator.onLine||!ready||!live);
  $('connectionText').textContent=issue||(!navigator.onLine?'Offline. Pending edits will sync when you reconnect.':!ready?'Loading the team calendar…':'Reconnecting to live updates…');
  $('discard').hidden=!pending[0]?.error;
  for(const id of ['csvOpen','newBtn','addRow']) $(id).disabled=!canEdit();
  for(const id of ['activityBtn','exportBtn']) $(id).disabled=!ready;
  $('seedBtn').hidden=!(ready&&workspace?.country==='JM'&&workspaceAdmin()&&!seeded&&!campaigns.length);
  const hasRows=campaigns.some(c=>inMonth(c));
  $('emptyNotice').hidden=!ready||campaigns.some(c=>inMonth(c)&&visible(c));
  $('emptyTitle').textContent=hasRows?'No campaigns match these filters':'No campaigns scheduled this month';
  $('emptyText').textContent=!campaigns.length && workspaceAdmin() && !seeded
    ? 'Load the original Jamaica plan or start with a new campaign.'
    : hasRows ? 'Clear a filter or change your search.' : 'Add a campaign or move to another month.';
  $('emptyNew').hidden=!canEdit();
}
function project(rowsBefore,operations){
  const rows=new Map(rowsBefore.map(c=>[c.id,c]));
  for(const op of operations){
    if(op.payload.delete_batch) for(const [id,c] of rows) if(c.import_batch_id===op.payload.delete_batch) rows.delete(id);
    for(const change of op.payload.changes||[]){
      const old=rows.get(change.id);
      if(change.action==='delete'){rows.delete(change.id);continue;}
      if(change.action==='update'&&!old) continue;
      const row={...old,...change.values,id:change.id,updated_by:member?.id,updated_at:op.time};
      if(!old?.completed&&(row.completed||row.status==='Done')){
        row.previous_status=old?.status|| (row.status==='Done'?'Planned':row.status);
        row.completed=true; row.completed_by=member?.id; row.completed_at=op.time;
      }
      if(old?.completed&&!row.completed){row.status=old.previous_status||'Planned';row.completed_by=null;row.completed_at=null;}
      if(row.completed) row.status='Done';
      rows.set(row.id,row);
    }
  }
  return [...rows.values()];
}
function rebuild(){
  campaigns=project(base,pending);
  renderAll();
}
async function loadRows(table, primaryKey="id", scope=workspace?.id){
  const rows=[];
  for(let offset=0;;offset+=500){
    let query=db.from(table).select('*');
    if(['campaigns','import_batches','campaign_seed','campaign_templates','report_snapshots','workspace_assets'].includes(table)) query=query.eq('workspace_id',scope);
    if(table==='campaign_operations')query=db.from(table).select('*,campaigns!inner(workspace_id)').eq('campaigns.workspace_id',scope);
    const {data,error}=await query.order(primaryKey).range(offset,offset+499);
    if(error) throw error;
    rows.push(...data);
    if(data.length<500) return rows;
  }
}
async function refresh(){
  if(!member||!workspace) return;
  const epoch=sessionEpoch, version=++refreshVersion;
  const current=()=>epoch===sessionEpoch&&version===refreshVersion;
  try{
    const [rows,team,imports,seed,access]=await Promise.all([loadRows('campaigns'),loadRows('profiles'),loadRows('import_batches'),loadRows('campaign_seed','workspace_id'),db.rpc('workspace_role',{scope:workspace.id})]);
    if(access.error)throw access.error;
    if(!current()) return;
    if(!team.some(p=>p.id===member.id)){await db.auth.signOut({scope:'local'});return;}
    if(!access.data){await window.flowProduct.refreshMarkets();return;}
    workspaceRole=access.data;
    base=rows; people=Object.fromEntries(team.map(p=>[p.id,p])); member=people[member.id];
    $('memberName').textContent=member.name; $('memberRole').textContent=member.super_admin?'Super admin':workspaceRole; batches=imports; seeded=!!seed.length; ready=true;
    if(!pending[0]?.error&&!busy) issue='';
    rebuild(); avatars(); window.flowOperations?.afterRefresh(); window.flowProduct?.reloadReports(); if(!$('activity').hidden) drawActivity();
  }catch(error){if(current()){issue='Unable to load Supabase. '+error.message;status();}}
}
function refreshSoon(){
  clearTimeout(refreshTimer);
  refreshTimer=setTimeout(refresh,180);
}
let lastOperation=0;
async function enqueue(payload,message,undo){
  if(!member||!canEdit()) return;
  const op={id:uid(),scope:queueScope(),time:new Date(lastOperation=Math.max(Date.now(),lastOperation+1)).toISOString(),payload:{...payload,workspace_id:workspace.id}};
  pending.push(op);
  rebuild();
  try{await disk('readwrite',s=>s.put(op));}
  catch{issue='Browser storage unavailable. Keep this tab open until edits sync.';}
  if(message) toast(message,undo);
  flush();
}
async function flush(){
  if(busy||!member||!canEdit()||!navigator.onLine||!pending.length||pending[0].error) return status();
  busy=true;status();
  const epoch=sessionEpoch;
  try{
    while(pending.length&&epoch===sessionEpoch){
      const op=pending[0];
      const procedure=op.payload.template_details?'apply_template_campaign_operation':'apply_campaign_operation';
      const {error,status:code}=await db.rpc(procedure,{op_id:op.id,payload:op.payload});
      if(epoch!==sessionEpoch) return;
      if(error){
        if(code>=400&&code<500&&![401,408,429].includes(code)){
          op.error=error.message;
          try{await disk('readwrite',s=>s.put(op));}catch{}
        }
        issue='Save pending · '+error.message;
        break;
      }
      try{await disk('readwrite',s=>s.delete(op.id));}catch{}
      if(epoch!==sessionEpoch)return;
      // Keep optimistic values until a successful server refresh returns the stamped rows.
      base=project(base,[op]);
      // Later pending changes are applied only once by rebuilding from the last server snapshot.
      pending.shift();
      issue='';
      await refresh();
    }
  }catch(error){if(epoch===sessionEpoch) issue='Save pending · '+error.message;}
  finally{if(epoch===sessionEpoch){busy=false;status();}}
}
function changeRows(changes,message,templateDetails){
  if(!changes.length||!canEdit())return;
  const inverse=changes.map(c=>{
    const row=campaigns.find(r=>r.id===c.id);
    if(c.action==='insert')return remove(c.id);
    if(c.action==='delete')return insert(row);
    return patch(c.id,Object.fromEntries(Object.keys(c.values).map(k=>[k,row[k]??(k==='completed'?false:k==='sort_order'?0:'')])));
  });
  const payload=templateDetails?{changes,template_details:templateDetails}:{changes};
  const scope=workspace.id;
  enqueue(payload,message,()=>{if(workspace?.id===scope)enqueue({changes:inverse},'Undo applied');});
}
function updateField(id,key,value){
  if(!canEdit())return;
  const row=campaigns.find(c=>c.id===id);
  if(!row||row[key]===value||key==='date'&&!value)return;
  const values={[key]:value};
  if(key==='status'&&(row.completed||value==='Done')) values.completed=value==='Done';
  changeRows([patch(id,values)],'Campaign updated');
}
function deleteCampaign(id){changeRows([remove(id)],'Campaign deleted');}
function nextOrder(date){return Math.max(0,...campaigns.filter(c=>c.date===date).map(c=>c.sort_order||0))+1024;}
function avatars(){
  const ids=Object.keys(channel?.presenceState()||{});
  $('avatars').innerHTML=ids.filter(id=>people[id]).map(id=>{
    const name=person(id);
    return '<span title="'+esc(name)+'">'+esc(name.trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase())+'</span>';
  }).join('');
}
async function startTeam(session,{expired=false}={}){
  if(session&&!window.flowIdle.accept(session.user.id))return;
  if(!session)window.flowIdle.pause();
  if(session&&session.user.id===member?.id)return;
  const epoch=++sessionEpoch;
  if(channel&&db) db.removeChannel(channel);
  window.flowOperations?.reset();
  window.flowProduct?.reset();
  window.flowProfile?.reset();
  workspace=null;workspaceRole=null;
  channel=null; member=null; ready=false; live=false; busy=false; issue=''; pending=[]; base=[]; campaigns=[];
  window.flowCalendar.clear();
  $('activityLog').replaceChildren(); $('batchList').replaceChildren();
  $('tbody').replaceChildren(); $('laneTable').replaceChildren(); $('modal').replaceChildren();
  $('studio').hidden=true; $('login').hidden=false; $('activity').hidden=true; closeModal();
  if($('csvDialog').open)$('csvDialog').close();
  if(!session){
    if(expired)$('loginError').textContent='Signed out after 30 minutes of inactivity. Sign in to continue.';
    return;
  }
  $('loginError').textContent='Checking team access…';
  const {data,error}=await db.from('profiles').select('id,name,role,super_admin').eq('id',session.user.id).maybeSingle();
  if(epoch!==sessionEpoch)return;
  if(error||!data){$('loginError').textContent=error?'Could not reach the team workspace. Sign in again to retry.':'This account has no team profile.';return;}
  member=data;
  window.flowProfile?.load();
  $('loginError').textContent='';$('login').hidden=true;$('studio').hidden=false;
  $('memberName').textContent=member.name;
  $('memberRole').textContent=member.super_admin?'Super admin':'Team member';
  try{await window.flowProduct.refreshMarkets();}
  catch(error){if(epoch===sessionEpoch)window.flowProduct.error(error.message);}
}
const queueScope=()=>[SUPABASE_URL,member?.id,workspace?.id].join('|');
async function activateWorkspace(next){
  if(!member)return;
  const previous=channel, epoch=++sessionEpoch;
  channel=null;
  if(previous)db.removeChannel(previous);
  window.flowOperations.reset();
  window.flowProduct.clearReports();
  closeModal();
  if($('csvDialog').open)$('csvDialog').close();
  $('activity').hidden=true;$('activityLog').replaceChildren();$('batchList').replaceChildren();
  $('tbody').replaceChildren();$('laneTable').replaceChildren();window.flowCalendar.clear();
  workspace=next;workspaceRole=null;ready=false;live=false;busy=false;issue='';base=[];campaigns=[];batches=[];pending=[];
  if(!workspace){window.flowCalendar.clear();return;}
  useMarketTime(workspace.country,window.flowProduct.zone());goTo(TODAY);
  try{pending=(await disk('readonly',s=>s.getAll())).filter(op=>op.scope===queueScope()).sort((a,b)=>a.time.localeCompare(b.time));}
  catch{issue='Browser storage unavailable. Keep this tab open until edits sync.';}
  if(epoch!==sessionEpoch)return;
  status();
  await refresh();
  if(epoch!==sessionEpoch)return;
  await db.realtime.setAuth();
  if(epoch!==sessionEpoch)return;
  channel=db.channel('studio:'+workspace.id,{config:{private:true,presence:{key:member.id}}}).on('presence',{event:'sync'},avatars);
  channel.on('broadcast',{event:'changed'},refreshSoon);
  channel.subscribe(async state=>{
    if(epoch!==sessionEpoch)return;
    live=state==='SUBSCRIBED';status();
    if(live){refreshSoon();flush();await channel.track({online:true});}
  });
  flush();
}
$('loginForm').onsubmit=async e=>{
  e.preventDefault();
  if(!db)return;
  const btn=$('signIn');btn.disabled=true;
  $('loginError').textContent='Signing in…';
  try{
    await window.flowBackend.enableSignIn();
    const {data,error}=await db.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});
    if(error)$('loginError').textContent=error.message;
    else{window.flowIdle.begin(data.session.user.id);$('password').value='';await startTeam(data.session);}
  }catch(error){$('loginError').textContent=error.message;}
  finally{btn.disabled=false;}
};
$('logout').onclick=async()=>{
  if(pending.length&&!confirm('Sign out with pending edits? They will retry when you sign in again on this browser.'))return;
  window.flowIdle.invalidate();
  await startTeam(null);
  await window.flowBackend.endSession();
};
$('retry').onclick=async()=>{
  if(pending[0]?.error){
    delete pending[0].error;
    try{await disk('readwrite',s=>s.put(pending[0]));}catch{}
  }
  await refresh();flush();
};
$('discard').onclick=async()=>{
  const op=pending[0];
  if(!op?.error||!confirm('Discard the rejected edit?'))return;
  try{await disk('readwrite',s=>s.delete(op.id));}catch{}
  pending.shift();issue='';await refresh();flush();
};
$('seedBtn').onclick=async()=>{
  const button=$('seedBtn');
  if(!workspaceAdmin()||campaigns.length||seeded||button.disabled)return;
  button.disabled=true;
  try{
    const {error}=await db.rpc('seed_flow_jamaica_plan',{scope:workspace.id});
    if(error)throw error;
    if(member){goTo('2026-11-01');await refresh();toast('Original Jamaica campaign plan loaded');}
  }catch(error){toast(error.message||'Could not load the original campaign plan');}
  finally{button.disabled=false;}
};
addEventListener('offline',()=>{live=false;status();});
addEventListener('online',async()=>{await refresh();flush();});
setInterval(async()=>{if(member&&navigator.onLine){try{await window.flowProduct.refreshMarkets();}catch{}if(workspace&&(!live||pending.length)){await refresh();flush();}}},15000);
addEventListener('beforeunload',e=>{if(pending.length){e.preventDefault();e.returnValue='';}});

async function drawActivity(){
  const epoch=sessionEpoch;
  const {data,error}=await db.from('activity').select('*').eq('workspace_id',workspace.id).order('id',{ascending:false}).limit(60);
  if(epoch!==sessionEpoch)return;
  $('activityLog').innerHTML=error?esc(error.message):(data.map(a=>'<li><b>'+esc(a.what)+'</b><small>'+esc(person(a.who))+' · '+esc(stamp(a.time))+'</small></li>').join('')||'<li>No activity yet</li>');
  $('batchList').replaceChildren();
  for(const b of [...batches].reverse().sort((a,b)=>b.created_at.localeCompare(a.created_at))){
    const li=document.createElement('li');
    li.textContent=b.filename+' · '+b.row_count+' rows';
    if(workspaceAdmin()){
      const button=document.createElement('button');button.className='btn';button.textContent='Undo this import';
      button.onclick=()=>undoImport(b.id,b.filename);li.append(button);
    }
    $('batchList').append(li);
  }
}
function undoImport(id,filename){if(workspaceAdmin()&&confirm('Remove the campaigns imported from '+filename+'?'))enqueue({delete_batch:id},'Import removed');}
$('activityBtn').onclick=()=>{$('activity').hidden=false;drawActivity();};
$('activityClose').onclick=()=>{$('activity').hidden=true;};


function startAuth(){
  if(!db){$('loginError').textContent='Set the Vercel Supabase environment variables, then redeploy.';$('signIn').disabled=true;return;}
  db.auth.onAuthStateChange((event,session)=>{
    if(['INITIAL_SESSION','SIGNED_OUT','SIGNED_IN'].includes(event))setTimeout(()=>startTeam(session),0);
  });
}
