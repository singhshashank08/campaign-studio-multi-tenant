/* DRAG AND DROP — desktop dragging and touch long press share the same mutation. */
function goTo(date){const d=new Date(date+'T00:00:00');view={y:d.getFullYear(),m:d.getMonth()};}
function dropCampaign(id,cell,target,y,duplicate){
  const source=campaigns.find(c=>c.id===id);
  const date=cell.dataset.d,kpi=cell.dataset.k||source?.kpi;
  if(!source||!date||(!duplicate&&target?.dataset.id===id))return;
  const list=campaigns.filter(c=>c.date===date&&(duplicate||c.id!==id)).sort(order);
  const position=list.findIndex(c=>c.id===target?.dataset.id);
  const i=position<0?list.length:position+(y>target.getBoundingClientRect().top+target.offsetHeight/2?1:0);
  if(!duplicate&&position<0&&source.date===date&&source.kpi===kpi&&order(source,list.at(-1)||source)>=0)return;
  const row={...source,date,kpi};
  if(duplicate){row.id=uid();row.completed=false;row.status=source.previous_status||(source.status==='Done'?'Planned':source.status);row.import_batch_id=null;}
  list.splice(i,0,row);
  const changes=[];
  list.forEach((c,j)=>{
    const sort_order=(j+1)*1024;
    if(c.id===row.id&&duplicate)changes.push(insert({...row,sort_order}));
    else if(c.id===row.id&&(source.date!==date||source.kpi!==kpi||source.sort_order!==sort_order))changes.push(patch(id,{date,kpi,sort_order}));
    else if(c.sort_order!==sort_order)changes.push(patch(c.id,{sort_order}));
  });
  changeRows(changes,duplicate?'Campaign duplicated':source.date===date?'Campaign reordered':'Campaign moved to '+pretty(date));
}
function droppable(cell,date,kpi){
  cell.dataset.d=date;if(kpi)cell.dataset.k=kpi;
  cell.ondragover=e=>{
    if(!Array.from(e.dataTransfer.types).includes('application/x-flow-campaign'))return;
    e.preventDefault();e.dataTransfer.dropEffect=e.altKey?'copy':'move';cell.classList.add('drop');
  };
  cell.ondragleave=e=>{if(!e.relatedTarget||!cell.contains(e.relatedTarget))cell.classList.remove('drop');};
  cell.ondrop=e=>{
    const id=e.dataTransfer.getData('application/x-flow-campaign');
    if(!id)return;
    e.preventDefault();cell.classList.remove('drop');
    dropCampaign(id,cell,e.target.closest('.ev'),e.clientY,e.altKey);
  };
}
let touchDrag,suppressClickUntil=0;
function touchStart(e,id){
  if(e.pointerType==='mouse'||e.target.closest('.doneCheck'))return;
  const node=e.currentTarget;
  touchDrag={id,pointer:e.pointerId,x:e.clientX,y:e.clientY,node,timer:setTimeout(()=>{
    if(touchDrag?.id===id){touchDrag.active=true;node.classList.add('dragging');navigator.vibrate?.(20);}
  },400)};
}
function touchTarget(e){return document.elementFromPoint(e.clientX,e.clientY);}
document.addEventListener('pointermove',e=>{
  const d=touchDrag;if(!d||d.pointer!==e.pointerId)return;
  if(!d.active){if(Math.hypot(e.clientX-d.x,e.clientY-d.y)>10){clearTimeout(d.timer);touchDrag=null;}return;}
  if(e.cancelable)e.preventDefault();
  const cell=touchTarget(e)?.closest('.cell,.lcell');
  d.cell?.classList.remove('drop');d.cell=cell;cell?.classList.add('drop');
},{passive:false});
function finishTouch(e){
  const d=touchDrag;if(!d||d.pointer!==e.pointerId)return;
  clearTimeout(d.timer);touchDrag=null;d.node.classList.remove('dragging');d.cell?.classList.remove('drop');
  if(d.active){
    suppressClickUntil=Date.now()+500;
    const target=touchTarget(e),cell=target?.closest('.cell,.lcell');
    if(cell&&e.type==='pointerup')dropCampaign(d.id,cell,target.closest('.ev'),e.clientY,false);
  }
}
document.addEventListener('pointerup',finishTouch);
document.addEventListener('pointercancel',finishTouch);
