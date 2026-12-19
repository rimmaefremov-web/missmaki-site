// Deno Edge Function. Only a protected server schedule may invoke it.
import webpush from "npm:web-push@3.6.7";
import {createClient} from "npm:@supabase/supabase-js@2.49.4";
const env=(k:string)=>{const v=Deno.env.get(k);if(!v)throw new Error("Missing "+k);return v;};
const db=createClient(env("SUPABASE_URL"),env("SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
const endpoint=/^https:\/\/web\.push\.apple\.com\/[A-Za-z0-9._~%/-]+$/;
Deno.serve(async (req)=>{
 if(req.method!=="POST")return new Response("Forbidden",{status:403});
 let token:string;try{const body=await req.json();token=body.token;if(typeof token!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(token))throw Error();}catch{return new Response("Forbidden",{status:403});}
 const worker=await db.rpc("mm_push_worker",{p_token:token});
 if(worker.error||!worker.data)return new Response("Forbidden",{status:403});
 try{webpush.setVapidDetails("https://missmaki.ru",worker.data.public_key,worker.data.private_key);}catch{return new Response("Configuration failed",{status:500});}
 const {data,error}=await db.rpc("mm_push_claim");
 if(error||!Array.isArray(data))return new Response("Claim failed",{status:500});
 const heartbeat=await db.rpc("mm_push_heartbeat",{p_token:token});if(heartbeat.error)return new Response("Heartbeat failed",{status:500});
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