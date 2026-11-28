const KPIS = {
  switch:{label:"App switch",     fg:"--k-switch", bg:"--k-switch-bg"},
  mau:   {label:"MAU",            fg:"--k-mau",    bg:"--k-mau-bg"},
  mtu:   {label:"MTU",            fg:"--k-mtu",    bg:"--k-mtu-bg"},
  feat:  {label:"Feature use",    fg:"--k-feat",   bg:"--k-feat-bg"},
  fmc:   {label:"FMC conversion", fg:"--k-fmc",    bg:"--k-fmc-bg"}
};
/* per-format character limits: headline / body / cta */
const FORMATS = {
  push:     {label:"Push notification", short:"PUSH", h:65, b:240,  c:25},
  takeover: {label:"Takeover banner",   short:"TKVR", h:40, b:120,  c:20},
  carousel: {label:"Carousel banner",   short:"CARO", h:30, b:90,   c:18}
};
const APPS   = {old:{label:"Old app",short:"OLD"}, new:{label:"New app",short:"NEW"}};
const STATUS = ["Proposed","Planned","Copy ready","Approved","Scheduled","Live","Paused","Done"];

/* editable holiday / moment markers */
const JAMAICA_HOLIDAYS = {"2026-11-11": "Veterans Day \u00b7 US", "2026-11-25": "Thanksgiving Eve \u00b7 US", "2026-11-26": "Thanksgiving \u00b7 US", "2026-11-27": "Black Friday", "2026-11-28": "Small Business Saturday", "2026-11-30": "Cyber Monday", "2026-12-01": "Giving Tuesday", "2026-12-24": "Christmas Eve", "2026-12-25": "Christmas Day \u00b7 US / JM", "2026-12-26": "Boxing Day \u00b7 JM", "2026-12-31": "New Year\u2019s Eve", "2027-01-01": "New Year\u2019s Day"};

const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const uid = () => crypto.randomUUID();
const pad = n => String(n).padStart(2,"0");
const iso = (y,m,d) => `${y}-${pad(m+1)}-${pad(d)}`;
const esc = s => String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const isWE = k => {const d=new Date(k+"T00:00:00").getDay(); return d===0||d===6;};
const pretty = k => new Date(k+"T00:00:00").toLocaleDateString("en-US",{weekday:"short",month:"short",day:"numeric"});

/* =========================================================
   IMPORTED JAMAICA PLAN
   ========================================================= */
let campaigns = [];
/* =========================================================
   STATE
   ========================================================= */

let filters = new Set(Object.keys(KPIS));
let appFilter = "all", formatFilter="all", completionFilter="all";
let search = "", sortKey="date", sortDir=1;
const jamaicaDate = new Intl.DateTimeFormat("en-CA",{timeZone:"America/Jamaica",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
const datePart = key=>jamaicaDate.find(part=>part.type===key).value;
let TODAY = [datePart("year"),datePart("month"),datePart("day")].join("-");
let view = {y:Number(datePart("year")),m:Number(datePart("month"))-1};

function visible(c){
  if(!filters.has(c.kpi)) return false;
  if(appFilter!=="all" && c.app!==appFilter) return false;
  if(formatFilter!=="all"&&c.format!==formatFilter)return false;
  if(completionFilter!=="all"&&Boolean(c.completed)!==(completionFilter==="done"))return false;
  const activeQuery = workspaceQuery.trim() || (activeTab === "sheet" ? search.trim() : "");
  if(!activeQuery) return true;
  const q = activeQuery.toLowerCase();
  return [c.name,c.audience,c.header,c.body,c.cta,c.owner,c.status,
          KPIS[c.kpi].label,FORMATS[c.format].label].join(" ").toLowerCase().includes(q);
}
const inMonth = c => c.date.startsWith(`${view.y}-${pad(view.m+1)}`);


let activeTab = "cal", workspaceQuery = "";

let HOLIDAYS = JAMAICA_HOLIDAYS;
function useMarketTime(country,zone){
  TODAY=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  HOLIDAYS=country==='JM'?JAMAICA_HOLIDAYS:Object.fromEntries(Object.entries(JAMAICA_HOLIDAYS).filter(([date])=>['2026-12-25','2027-01-01'].includes(date)).map(([date])=>[date,date.endsWith('12-25')?'Christmas Day':'New Year’s Day']));
}
