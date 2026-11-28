/* CSV IMPORT — quoted fields, Excel BOM and separators, and editable validation. */
const csvFields=['header','body','kpi','date','format','app','audience','cta','name','owner','notes'];
const csvLabels={header:'Title',body:'Subtitle',kpi:'KPI',date:'Date',format:'Format',app:'App',audience:'Audience',cta:'CTA',name:'Name',owner:'Owner',notes:'Notes'};
const sampleCsv='title,subtitle,kpi,format,app,audience,cta,name,owner,notes\r\nTop Up in a Tap,Get ready for the weekend in My Flow+.,MTU,push,new,Prepaid,Top Up,Weekend Top-Up,,\r\nYour Bill at a Glance,View and pay your bill in My Flow+.,MTU,takeover,new,Postpaid,Pay Bill,Bill Payment,,\r\nCheck Your Wi-Fi Speed,Run a connection check in My Flow+.,Feature use,carousel,new,Fixed,Test Speed,Speed Test,,\r\n';
const normalize=s=>String(s??'').trim().toLowerCase().replace(/[\s_-]+/g,' ');
function parseCsv(text){
  text=text.replace(/^\uFEFF/,'');
  const declared=text.match(/^sep=(.)\r?\n/i);
  if(declared)text=text.slice(declared[0].length);
  const first=text.split(/\r?\n/)[0].replace(/"(?:[^"]|"")*"/g,'');
  const sep=declared?.[1]||[',',';','\t'].sort((a,b)=>first.split(b).length-first.split(a).length)[0];
  const rows=[];let row=[],cell='',quoted=false,closed=false;
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(quoted){
      if(ch==='"'&&text[i+1]==='"'){cell+='"';i++;}
      else if(ch==='"'){quoted=false;closed=true;}
      else cell+=ch;
    }else if(ch===sep||ch==='\r'||ch==='\n'){
      row.push(cell);cell='';closed=false;
      if(ch!==sep){if(row.some(x=>x.trim()))rows.push(row);row=[];if(ch==='\r'&&text[i+1]==='\n')i++;}
    }else if(ch==='"'&&!cell&&!closed)quoted=true;
    else if(closed&&/\s/.test(ch))continue;
    else if(closed||ch==='"')throw Error('Check the quotation marks in the CSV.');
    else cell+=ch;
  }
  if(quoted)throw Error('A quoted cell is missing its closing quote.');
  row.push(cell);if(row.some(x=>x.trim()))rows.push(row);
  return rows;
}
const months='january february march april may june july august september october november december'.split(' ');
function dateValue(value){
  const s=value.trim();let m,y,d,n;
  if((m=s.match(/^(\d{4})-(\d{2})-(\d{2})$/))) [,y,n,d]=m;
  else if((m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) [,d,n,y]=m;
  else if((m=s.match(/^(\d{1,2}) ([a-z]{3,9}) (\d{4})$/i))){[,d,n,y]=m;n=months.findIndex(value=>value===n.toLowerCase()||value.slice(0,3)===n.toLowerCase())+1;}
  else return '';
  if(+y<1000||+n<1||+n>12||+d<1||+d>new Date(+y,+n,0).getDate())return '';
  return iso(+y,+n-1,+d);
}
function formatValue(s){return Object.keys(FORMATS).find(k=>k===normalize(s)||normalize(FORMATS[k].label)===normalize(s));}
function kpiValue(s){return Object.keys(KPIS).find(k=>k===normalize(s)||normalize(KPIS[k].label)===normalize(s));}
let csvFile='',csvRows=[],csvHasDate=false,csvReadVersion=0;
const csvDialog=$('csvDialog');
function showCsv(file){
  if(!canEdit())return;
  if(!ready)return;
  csvReadVersion++;csvRows=[];csvFile='';csvHasDate=false;
  $('csvFile').value='';$('csvDate').value=inMonth({date:TODAY})?TODAY:iso(view.y,view.m,1);
  $('csvMessage').textContent='';
  if(!csvDialog.open)csvDialog.showModal();
  drawCsv();
  if(file)readCsv(file);
}
async function readCsv(file){
  if(!file)return;
  const version=++csvReadVersion;
  csvRows=[];csvFile='';drawCsv();
  try{
    const contents=await file.text();
    if(version!==csvReadVersion)return;
    const rows=parseCsv(contents);
    if(rows.length<2)throw Error('Add a header and at least one campaign row.');
    const aliases={'title':'header','headline':'header','header text':'header','subtitle':'body','body text':'body','success kpi':'kpi','scheduled date':'date','campaign':'name','campaign name':'name','segment':'audience','cta label':'cta','channel':'format','app version':'app'};
    const keys=rows.shift().map(h=>aliases[normalize(h)]||normalize(h));
    if(!keys.includes('header')||!keys.includes('kpi'))throw Error('The CSV needs title and KPI columns.');
    csvHasDate=keys.includes('date');
    csvRows=rows.map(cells=>{
      const r=Object.fromEntries(csvFields.map(k=>[k,'']));
      keys.forEach((k,i)=>{if(csvFields.includes(k))r[k]=(cells[i]||'').trim();});
      r.format=formatValue(r.format)||r.format||'push';
      return r;
    });
    csvFile=file.name;$('csvMessage').textContent=file.name+' · '+csvRows.length+' rows';drawCsv();
  }catch(error){if(version===csvReadVersion)$('csvMessage').textContent=error.message;}
}
function validateCsv(){
  const counts=new Map();
  const key=(day,title)=>day+'|'+normalize(title);
  for(const c of campaigns)counts.set(key(c.date,c.header),1);
  const results=csvRows.map(r=>{
    const date=dateValue(csvHasDate?r.date:$('csvDate').value),kpi=kpiValue(r.kpi),format=formatValue(r.format);
    const app=Object.keys(APPS).find(k=>k===normalize(r.app)||normalize(APPS[k].label)===normalize(r.app))||(!r.app?'new':'');
    const errors=[!r.header.trim()&&'Empty title',!kpi&&'Unknown KPI',!date&&'Bad date',!format&&'Unknown format',!app&&'Unknown app'].filter(Boolean);
    const warnings=format?Object.entries({header:'h',body:'b',cta:'c'}).filter(([k,l])=>r[k].length>FORMATS[format][l]).map(([k])=>csvLabels[k]+' over limit'):[];
    const tag=key(date,r.header);counts.set(tag,(counts.get(tag)||0)+1);
    return {errors,warnings,tag,row:{...r,date,kpi,format,app,name:r.name.trim()||r.header,status:'Planned',completed:false}};
  });
  return results.map(x=>({...x,duplicate:counts.get(x.tag)>1}));
}
function drawCsv(){
  const shown=csvFields.filter(k=>csvHasDate||k!=='date');
  $('csvApply').hidden=!csvRows.length||csvHasDate;
  $('csvHead').innerHTML=csvRows.length?shown.map(k=>'<th>'+csvLabels[k]+'</th>').join('')+'<th>Validation</th>':'';
  $('csvBody').innerHTML=csvRows.map((r,i)=>'<tr>'+shown.map(k=>{
    const attr=' data-row="'+i+'" data-field="'+k+'" aria-label="'+csvLabels[k]+' for row '+(i+1)+'"';
    if(k==='format'){
      const opts=Object.entries(FORMATS).map(([id,f])=>'<option value="'+id+'" '+(r[k]===id?'selected':'')+'>'+f.label+'</option>').join('');
      return '<td><select'+attr+'>'+(!formatValue(r[k])?'<option selected>'+esc(r[k])+'</option>':'')+opts+'</select></td>';
    }
    return '<td><input'+attr+' value="'+esc(r[k])+'"></td>';
  }).join('')+'<td data-check="'+i+'"></td></tr>').join('');
  updateCsvBadges();
}
function updateCsvBadges(){
  const rows=validateCsv();
  rows.forEach((r,i)=>{
    const badges=[...r.errors.map(x=>['bad',x]),...r.warnings.map(x=>['warn',x]),...(r.duplicate?[['dupe','Possible duplicate']]:[])];
    $('csvBody').querySelector('[data-check="'+i+'"]').innerHTML=badges.map(([kind,x])=>'<span class="badge '+kind+'">'+esc(x)+'</span>').join('')||'Ready';
  });
  const ok=rows.filter(r=>!r.errors.length).length;
  $('csvImport').disabled=!ok;$('csvImport').textContent=ok?'Import valid rows ('+ok+')':'Import valid rows';
  $('csvFix').disabled=rows.length===ok;
}
$('csvBody').oninput=e=>{
  if(e.target.dataset.field){csvRows[e.target.dataset.row][e.target.dataset.field]=e.target.value;updateCsvBadges();}
};
$('csvDate').oninput=updateCsvBadges;
$('csvFix').onclick=()=>{
  const validation=validateCsv();
  const i=validation.findIndex(r=>r.errors.length);
  if(i<0)return;
  const field={'Empty title':'header','Unknown KPI':'kpi','Bad date':'date','Unknown format':'format','Unknown app':'app'}[validation[i].errors[0]];
  if(field==='date'&&!csvHasDate) $('csvDate').focus();
  else $('csvBody').querySelector('[data-row="'+i+'"][data-field="'+field+'"]').focus();
};
$('csvImport').onclick=()=>{
  const valid=validateCsv().filter(x=>!x.errors.length).map(x=>x.row);
  if(!valid.length)return;
  const id=uid(),date=valid.every(r=>r.date===valid[0].date)?valid[0].date:null;
  const sequence={};
  const changes=valid.map(r=>{
    const sort_order=sequence[r.date]??nextOrder(r.date);
    sequence[r.date]=sort_order+1024;
    return insert({...r,id:uid(),sort_order,import_batch_id:id});
  });
  goTo(valid[0].date);csvDialog.close();
  enqueue({batch:{id,date,filename:csvFile},changes},valid.length+' campaigns imported',
    member?.role==='admin'?()=>enqueue({delete_batch:id},'Import removed'):undefined);
};
$('csvFile').onchange=e=>readCsv(e.target.files[0]);
$('csvOpen').onclick=()=>showCsv();
$('csvClose').onclick=()=>csvDialog.close();
$('csvTemplate').href='data:text/csv;charset=utf-8,'+encodeURIComponent(sampleCsv);
for(const event of ['dragover','drop']){
  document.addEventListener(event,e=>{
    if(!$('studio').hidden&&Array.from(e.dataTransfer?.types||[]).includes('Files')){
      e.preventDefault();
      if(event==='drop'){
        const file=e.dataTransfer.files[0];
        if(csvDialog.open)readCsv(file);else showCsv(file);
      }
    }
  });
}
