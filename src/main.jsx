import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import SignIn from './SignIn.jsx';
import Calendar from './Calendar.jsx';
import {createIdleSession} from './idle.js';
import * as backend from './backend.js';
import './studio.css';
import './product.css';

flushSync(()=>createRoot(document.getElementById('login')).render(<SignIn/>));
const calendarRoot=createRoot(document.getElementById('react-calendar'));
let focusRequest;
window.flowCalendar={
  render:data=>calendarRoot.render(<Calendar {...data} focusRequest={focusRequest}/>),
  select:date=>{focusRequest={date};},
  clear:()=>{focusRequest=null;calendarRoot.render(null);}
};
window.flowBackend=backend;
let idleStorage;
try{idleStorage=window.localStorage;}catch{idleStorage={getItem:()=>null,setItem:()=>{}};}
window.flowIdle=createIdleSession({storage:idleStorage,namespace:'flow-studio-v2:'+backend.url});

const controllers=['state','views','editor','supabase-team','csv-import','drag-drop','operations','country-catalog','profile','product','app'];
async function initialize(){
try{
  for(const name of controllers){
    await new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='/controllers/'+name+'.js';
      script.onload=resolve;
      script.onerror=()=>reject(new Error('Could not load '+name));
      document.head.append(script);
    });
  }
  const label=document.getElementById('loginError');
  if(backend.client){
    if(label.textContent==='Connecting to the workspace…')label.textContent='';
    document.getElementById('signIn').disabled=false;
  }
}catch(error){
  document.getElementById('loginError').textContent=error.message+' · Refresh and try again.';
}

}
initialize();
