import React, {useCallback,useEffect,useMemo,useState} from 'react';

const weekdays=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const dayKey=date=>[date.getFullYear(),date.getMonth()+1,date.getDate()].map((n,i)=>i?String(n).padStart(2,'0'):n).join('-');
const dateLabel=(key,options)=>new Date(key+'T12:00:00').toLocaleDateString('en-JM',options);
const prettyDay=key=>dateLabel(key,{weekday:'long',month:'long',day:'numeric'});
const campaignTitle=c=>c.header||c.name||'Untitled campaign';

function CampaignCard({item,ui,compact=false}){
  const indicator=ui.badge(item.id), kpi=ui.kpis[item.kpi];
  return <div
    className={['ev','calendar-campaign',item.completed?'finished':'',item.status==='Proposed'?'proposal':''].join(' ')}
    data-id={item.id}
    draggable={ui.ready}
    style={{'--campaign-color':'var('+kpi.fg+')','--campaign-bg':'var('+kpi.bg+')'}}
    onPointerDown={event=>ui.touch(event,item.id)}
    onDragStart={event=>{
      event.dataTransfer.setData('application/x-flow-campaign',item.id);
      event.dataTransfer.effectAllowed='copyMove';
      event.currentTarget.classList.add('dragging');
    }}
    onDragEnd={event=>event.currentTarget.classList.remove('dragging')}
  >
    <button type="button" className="doneCheck" aria-label={item.completed?'Reopen '+campaignTitle(item):'Complete '+campaignTitle(item)} aria-pressed={Boolean(item.completed)} disabled={!ui.ready} onClick={()=>ui.complete(item.id,!item.completed)}>{item.completed?'✓':''}</button>
    <button className="event-open" type="button" onClick={()=>ui.open(item.id)} title={(item.name||campaignTitle(item))+' · '+kpi.label}>
      <span className="event-title">{campaignTitle(item)}</span>
      <span className="event-meta">{ui.formats[item.format].short} · {ui.apps[item.app].short}{compact?'':' · '+kpi.label}</span>
    </button>
    {indicator!=='Draft'&&<span className={'op-badge '+(indicator==='Blocked'?'op-blocked':indicator==='Ready'?'op-ready':'')}>{indicator}</span>}
  </div>;
}

function DayCell({date,items,active,select,ui}){
  const key=dayKey(date);
  const attach=useCallback(node=>{if(node)ui.drop(node,key);},[ui.drop,key]);
  const done=items.filter(item=>item.completed).length;
  const outside=date.getMonth()!==ui.month;
  return <div
    ref={attach}
    className={'cell calendar-day'+(outside?' out':'')+((date.getDay()===0||date.getDay()===6)?' we':'')+(active?' selected-day':'')+(key===ui.today?' today':'')}
    onClick={event=>{if(!event.target.closest('button,.ev'))select(key);}}
  >
    <div className="calendar-day-top">
      <button type="button" className="day-number" aria-label={'View '+prettyDay(key)} aria-pressed={active} aria-current={key===ui.today?'date':undefined} onClick={()=>select(key)}>{date.getDate()}</button>
      {items.length>0&&<span className={'day-progress'+(done===items.length?' all-done':'')}>{done}/{items.length}</span>}
      {ui.ready&&<button type="button" className="calendar-add" aria-label={'Add campaign on '+prettyDay(key)} onClick={()=>ui.create(key)}>+</button>}
    </div>
    {ui.holidays[key]&&<div className="hol" title={ui.holidays[key]}>{ui.holidays[key]}</div>}
    {items.slice(0,3).map(item=><CampaignCard key={item.id} item={item} ui={ui} compact/>)}
    {items.length>3&&<button type="button" className="more" onClick={()=>select(key)}>+{items.length-3} more</button>}
  </div>;
}

function Agenda({date,items,ui}){
  const [moveId,setMoveId]=useState(null);
  const [target,setTarget]=useState('');
  return <aside className="day-agenda" aria-label="Selected day agenda">
    <header><small>DAY AGENDA</small><h3>{prettyDay(date)}</h3><p>{items.length} {items.length===1?'campaign':'campaigns'} scheduled</p></header>
    {ui.holidays[date]&&<div className="hol">{ui.holidays[date]}</div>}
    {items.map(item=><div className="agenda-item" key={item.id}>
      <CampaignCard item={item} ui={ui}/>
      {ui.ready&&<button type="button" className="agenda-move" onClick={()=>{setMoveId(moveId===item.id?null:item.id);setTarget(date);}}>Move to another date</button>}
      {moveId===item.id&&<form className="agenda-date-form" onSubmit={event=>{event.preventDefault();if(target&&target!==date)ui.move(item.id,target);setMoveId(null);}}>
        <input required type="date" value={target} onChange={event=>setTarget(event.target.value)} aria-label="New campaign date"/><button className="btn" type="submit">Move</button>
      </form>}
    </div>)}
    {!items.length&&<p className="agenda-empty">No campaigns match this day.</p>}
    {ui.ready&&<button className="btn primary agenda-add" type="button" onClick={()=>ui.create(date)}>+ Add campaign</button>}
  </aside>;
}

export default function Calendar(ui){
  const [selected,setSelected]=useState(null);
  const [mode,setMode]=useState('month');
  const {year,month,days,today,label}=ui;
  const first=dayKey(new Date(year,month,1)), last=dayKey(new Date(year,month+1,0));
  const byDate=useMemo(()=>{
    const result=new Map();
    for(const item of days){
      if(!result.has(item.date))result.set(item.date,[]);
      result.get(item.date).push(item);
    }
    return result;
  },[days]);
  const chooseDefault=today>=first&&today<=last?today:[...byDate.keys()].filter(date=>date>=first&&date<=last).sort()[0]||first;
  const active=selected?.month===first?selected.date:chooseDefault;
  const select=date=>setSelected({month:first,date});
  const focusDate=ui.focusRequest?.date;
  useEffect(()=>{
    if(focusDate)setSelected({month:focusDate.slice(0,7)+'-01',date:focusDate});
  },[ui.focusRequest,focusDate]);
  const weekday=new Date(active+'T12:00:00').getDay();
  const weekDates=Array.from({length:7},(_,i)=>{
    const date=new Date(active+'T12:00:00');date.setDate(date.getDate()-weekday+i);return date;
  });
  const stepWeek=delta=>{
    const date=new Date(active+'T12:00:00');date.setDate(date.getDate()+delta);
    select(dayKey(date));
  };
  const dates=useMemo(()=>{
    const firstDay=new Date(year,month,1).getDay();
    const count=Math.ceil((firstDay+new Date(year,month+1,0).getDate())/7)*7;
    return Array.from({length:count},(_,i)=>new Date(year,month,1-firstDay+i));
  },[year,month]);
  return <div className="calendar-frame">
    <div className="calendar-bar">
      <div><strong>{label}</strong><span>{ui.zoneLabel}</span></div>
      <div className="seg" aria-label="Calendar display">
        <button type="button" className={mode==='month'?'on':''} aria-pressed={mode==='month'} onClick={()=>setMode('month')}>Month grid</button>
        <button type="button" className={mode==='week'?'on':''} aria-pressed={mode==='week'} onClick={()=>setMode('week')}>Week</button>
        <button type="button" className={mode==='agenda'?'on':''} aria-pressed={mode==='agenda'} onClick={()=>setMode('agenda')}>Month agenda</button>
      </div>
    </div>
    <div className="calendar-layout">
      <main className="calendar-main">
        {mode==='week'?<div className="calendar-scroll"><div className="week-controls"><button className="btn" onClick={()=>stepWeek(-7)}>Previous week</button><button className="btn" onClick={()=>stepWeek(7)}>Next week</button></div><div className="calendar-board"><div className="grid" id="grid">{weekDates.map(date=><DayCell key={dayKey(date)} date={date} items={byDate.get(dayKey(date))||[]} active={active===dayKey(date)} select={select} ui={ui}/>)}</div></div></div>:mode==='month'?<div className="calendar-scroll"><div className="calendar-board" key={first}>
          <div className="dow">{weekdays.map(n=><div key={n}>{n}</div>)}</div>
          <div className="grid" id="grid">
            {dates.map(date=><DayCell key={dayKey(date)} date={date} items={byDate.get(dayKey(date))||[]} active={active===dayKey(date)} select={select} ui={ui}/>)}
          </div>
        </div></div>:<div className="month-list" id="grid">
          {dates.filter(date=>date.getMonth()===month&&(byDate.has(dayKey(date))||ui.holidays[dayKey(date)]||dayKey(date)===active)).map(date=>
            <DayCell key={dayKey(date)} date={date} items={byDate.get(dayKey(date))||[]} active={active===dayKey(date)} select={select} ui={ui}/>
          )}
        </div>}
      </main>
      <Agenda key={active} date={active} items={byDate.get(active)||[]} ui={ui}/>
    </div>
  </div>;
}
