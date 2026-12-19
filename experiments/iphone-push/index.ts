// Deno Edge Function. Only a protected server schedule may invoke it.
import webpush from "npm:web-push@3.6.7";
import {createClient} from "npm:@supabase/supabase-js@2.49.4";
const env=(k:string)=>{const v=Deno.env.get(k);if(!v)throw new Error("Missing "+k);return v;};
const secret=env("MM_PUSH_CRON_SECRET");
const db=createClient(env("SUPABASE_URL"),env("SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
webpush.setVapidDetails(env("MM_PUSH_SUBJECT"),env("MM_PUSH_PUBLIC"),env("MM_PUSH_PRIVATE"));
const endpoint=/^https:\/\/web\.push\.apple\.com\/[A-Za-z0-9._~%/-]+$/;
Deno.serve(async (req)=>{
 if(req.method!=="POST"||req.headers.get("authorization")!=="Bearer "+secret)return new Response("Forbidden",{status:403});
 const {data,error}=await db.rpc("mm_push_claim");
 if(error)return new Response("Claim failed",{status:500});
 let sent=0,failed=0;
 for(let i=0;i<data.length;i+=5)await Promise.all(data.slice(i,i+5).map(async (j:any)=>{
  let result="failed";
  try{
   const check=await db.rpc("mm_push_can_send",{p_id:j.id});
   if(check.error)throw new Error("Preflight failed");
   if(!check.data){await db.rpc("mm_push_result",{p_id:j.id,p_result:"skipped"});return;}
   if(!endpoint.test(j.subscription?.endpoint||""))throw new Error("Unsupported push service");
   const test=j.kind==="test";
   const title=test?"MissMaki · Проверка":j.kind==="reminder"?"MissMaki · Заказ ожидает":"MissMaki · Новый заказ";
   const body=test?"Уведомления работают. Заказ не создавался.":("Заказ №"+j.number+" · "+(j.fulfillment==="delivery"?"Доставка":"Самовывоз")+" · "+j.total+" ₽");
   await webpush.sendNotification(j.subscription,JSON.stringify({title,body,tag:j.event.replace(/:(new|reminder)$/,"")}),{TTL:120,urgency:"high",timeout:10000});
   result="sent";sent++;
  }catch(e){if([404,410].includes((e as any)?.statusCode))result="expired";failed++;}
  const {error}=await db.rpc("mm_push_result",{p_id:j.id,p_result:result});
  if(error)console.error("Result write failed");
 }));
 return Response.json({sent,failed,claimed:data.length});
});