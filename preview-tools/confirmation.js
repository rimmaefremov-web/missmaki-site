/* Standalone fixture only. No Supabase, auth, network writes or analytics. */
(()=>{
 const select=document.getElementById('scenario'),clock=MMOrderTiming.createClock();let fixture,offset=0;
 const key='mm-confirmation-demo-v1',view=MMOrderConfirmation.create(document.getElementById('confirmation'),clock);
 function render(){
  clock.sample(new Date(Date.now()+offset).toISOString());view.update(fixture);
  document.getElementById('status-note').textContent='Серверный статус модели: '+fixture.status+'. Истечение таймера не меняет статус заказа.';
  try{sessionStorage.setItem(key,JSON.stringify({fixture,offset,scenario:select.value}));}catch(e){}
 }
 function reset(){
  offset=0;const now=new Date();fixture={number:4827,pickup_number:3,status:'accepted',fulfillment:select.value.includes('delivery')?'delivery':'pickup',timing:select.value.startsWith('preorder')?'preorder':'asap',minutes:select.value==='delivery'?45:60,accepted_at:now.toISOString()};
  if(fixture.timing==='preorder'){
   const tomorrow=new Date(now.getTime()+86400000+3*3600000);fixture.requested_date=tomorrow.toISOString().slice(0,10);fixture.requested_time='18:30:00';
  }
  if(select.value==='waiting'){fixture.status='new';fixture.minutes=null;fixture.pickup_number=null;}
  if(select.value==='rejected')fixture.status='rejected';render();
 }
 select.onchange=reset;document.getElementById('reset').onclick=reset;
 document.getElementById('advance').onclick=()=>{offset=(MMOrderTiming.deadline(fixture)??Date.now())-Date.now()+1000;render();};
 document.getElementById('complete').onclick=()=>{fixture.status='completed';render();};
 try{const saved=JSON.parse(sessionStorage.getItem(key));if(saved?.fixture&&typeof saved.offset==='number'&&[...select.options].some(x=>x.value===saved.scenario)){fixture=saved.fixture;offset=saved.offset;select.value=saved.scenario;}}catch(e){}
 if(fixture)render();else reset();
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)render();});window.addEventListener('pageshow',render);
})();
