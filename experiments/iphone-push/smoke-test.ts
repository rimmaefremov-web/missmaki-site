// Temporary smoke test ONLY: no Supabase client, no database, no orders or customer data.
import webpush from "npm:web-push@3.6.7";
const required=(name:string)=>{const v=Deno.env.get(name);if(!v)throw Error("Missing "+name);return v;};
const origin=required("MM_PUSH_SMOKE_ORIGIN");
const secret=required("MM_PUSH_SMOKE_SECRET");
const publicKey=required("MM_PUSH_SMOKE_PUBLIC");
const until=Date.parse(required("MM_PUSH_SMOKE_EXPIRES"));
webpush.setVapidDetails(required("MM_PUSH_SMOKE_SUBJECT"),publicKey,required("MM_PUSH_SMOKE_PRIVATE"));
const webPushUrl=/^https:\/\/web\.push\.apple\.com\/[A-Za-z0-9._~%/-]+$/;
const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Methods":"GET,POST,OPTIONS","Access-Control-Allow-Headers":"authorization,content-type","Cache-Control":"no-store",Vary:"Origin"};
let lastSent=0;
Deno.serve(async(req)=>{
 if(req.headers.get("origin")!==origin)return new Response("Forbidden",{status:403});
 if (req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(!Number.isFinite(until)||Date.now()>=until)return new Response("Test expired",{status:410,headers});
 if(req.headers.get("authorization")!=="Bearer "+secret)return new Response("Forbidden",{status:403,headers});
 if(req.method==="GET")return Response.json({publicKey},{headers});
 if(req.method!=="POST")return new Response("Method not allowed",{status:405,headers});
 if(Date.now()-lastSent<30000)return new Response("Wait 30 seconds",{status:429,headers});
 try{
  const body=await req.text();if(body.length>4096)throw Error("Invalid input");
  const s=JSON.parse(body);
  if(typeof s.endpoint!=="string"||s.endpoint.length>2048||!webPushUrl.test(s.endpoint)||typeof s.keys?.p256dh!=="string"||!/^[A-Za-z0-9_-]{80,90}$/.test(s.keys.p256dh)||typeof s.keys?.auth!=="string"||!/^[A-Za-z0-9_-]{20,26}$/.test(s.keys.auth))throw Error("Invalid subscription");
  lastSent=Date.now();
  await webpush.sendNotification({endpoint:s.endpoint,keys:{p256dh:s.keys.p256dh,auth:s.keys.auth}},JSON.stringify({title:"MissMaki · Проверка",body:"Уведомления работают. Заказ не создавался.",tag:"missmaki-smoke-test"}),{TTL:120,urgency:"high",timeout:10000});
  return Response.json({accepted:true},{headers});
 }catch(_){return Response.json({accepted:false},{status:400,headers});}
});