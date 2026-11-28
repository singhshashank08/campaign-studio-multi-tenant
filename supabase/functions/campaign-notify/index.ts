import {createClient} from "npm:@supabase/supabase-js@2";

const env=(key:string)=>Deno.env.get(key)||"";
const siteOrigin=()=>{
 try{return new URL(env("CAMPAIGN_SITE_URL")).origin;}catch{return "";}
};
function response(body:unknown, status=200, origin=""){
 const headers:Record<string,string>={"content-type":"application/json","vary":"Origin"};
 if(origin){
  headers["access-control-allow-origin"]=origin;
  headers["access-control-allow-headers"]="authorization, apikey, content-type, x-client-info";
  headers["access-control-allow-methods"]="POST, OPTIONS";
 }
 return new Response(JSON.stringify(body),{status,headers});
}

Deno.serve(async request=>{
 const origin=request.headers.get("origin")||"", allowed=siteOrigin();
 if(origin&&origin!==allowed)return response({error:"Origin not allowed"},403);
 if(request.method==="OPTIONS")return response({},200,origin);
 if(request.method!=="POST")return response({error:"Use POST"},405,origin);
 const url=env("SUPABASE_URL"), service=env("SUPABASE_SERVICE_ROLE_KEY");
 const resend=env("RESEND_API_KEY"), from=env("CAMPAIGN_MAIL_FROM");
 if(!url||!service||!resend||!from||!allowed)return response({error:"Email delivery is not configured"},503,origin);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const job=env("CAMPAIGN_MAIL_JOB_KEY");
 let actor:string|null=null;
 // Optional scheduled worker. The shared key is never used or stored in browser code.
 if(!(job&&request.headers.get("x-campaign-job-key")===job)){
  const token=request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if(!token)return response({error:"Sign-in required"},401,origin);
  const {data,error}=await admin.auth.getUser(token);
  if(error||!data.user)return response({error:"Sign-in required"},401,origin);
  actor=data.user.id;
 }
 const {data,error}=await admin.rpc("claim_campaign_mail",{requester:actor});
 if(error)return response({error:"Could not read queued email"},500,origin);
 let sent=0,failed=0;
 for(const entry of data||[]){
  try{
   const result=await fetch("https://api.resend.com/emails",{
    method:"POST",
    headers:{authorization:"Bearer "+resend,"content-type":"application/json","Idempotency-Key":"campaign-notice-"+entry.id},
    body:JSON.stringify({from,to:[entry.address],subject:entry.subject,text:entry.body+"\n\n"+allowed}),
    signal:AbortSignal.timeout(8000)
   });
   if(!result.ok){failed++;continue;}
   const {error:updateError}=await admin.from("campaign_mail_queue").update({sent_at:new Date().toISOString()}).eq("id",entry.id);
   if(updateError)failed++;else sent++;
  }catch{failed++;}
 }
 return response({sent,failed},200,origin);
});
