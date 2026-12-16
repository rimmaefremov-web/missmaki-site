const {test}=require('node:test'),assert=require('node:assert/strict');
const {describe,deadline,createClock}=require('../shared/order-timing.js');
const accepted=Date.parse('2030-01-02T11:00:00Z');
const order={number:4827,status:'accepted',fulfillment:'pickup',timing:'asap',minutes:60,pickup_number:3,accepted_at:'2030-01-02T11:00:00Z'};
test('timing: all staff durations derive a fixed UTC+3 deadline, not the current browser opening time',()=>{
 for(const minutes of [15,30,45,60,90,120,150,180]){
  const o={...order,minutes},due=accepted+minutes*60000;
  assert.equal(deadline(o),due);assert.equal(describe(o,accepted).minutes,minutes);
  assert.equal(describe(JSON.parse(JSON.stringify(o)),accepted+7*60000).minutes,minutes-7);
 }
 assert.equal(describe(order,accepted).time,'15:00');
});
test('timing: expiry changes pickup display only; delivery stays accepted; early staff completion is immediate',()=>{
 const original=JSON.stringify(order);
 assert.equal(describe(order,accepted+59*60000+59000).minutes,1);
 assert.equal(describe(order,accepted+60*60000).phase,'pickup-ready');
 assert.equal(describe(order,accepted+60*60000).showTimer,false);
 assert.equal(describe({...order,status:'completed',minutes:null},accepted).phase,'pickup-ready');
 const delivery=describe({...order,fulfillment:'delivery'},accepted+90*60000);
 assert.equal(delivery.phase,'accepted');assert.equal(delivery.status,'accepted');assert.equal(delivery.cell,null);assert.equal(delivery.minutes,0);
 assert.equal(JSON.stringify(order),original);
});
test('timing: preorders keep their exact date/time; a future date remains visible',()=>{
 for(const fulfillment of ['delivery','pickup']){
  const o={...order,fulfillment,timing:'preorder',requested_date:'2030-01-03',requested_time:'18:30:00'};
  assert.equal(deadline(o),Date.parse('2030-01-03T18:30:00+03:00'));
  const state=describe(o,accepted);assert.equal(state.time,'18:30');assert.equal(state.date,'03.01.2030');
 }
 assert.equal(deadline({...order,timing:'preorder',requested_date:'2030-02-31',requested_time:'18:30'}),null);
});
test('timing: missing staff time or server clock never invents a time/countdown',()=>{
 assert.equal(deadline({...order,status:'new'}),null);
 assert.equal(deadline({...order,accepted_at:null}),null);
 assert.equal(describe(order,null).showTimer,false);
 assert.equal(describe({...order,minutes:null},accepted).showTimer,false);
 assert.equal(describe({...order,status:'rejected'},accepted).phase,'rejected');
});
test('timing: server clock ignores device clock and uses monotonic elapsed time; resync resumes without restarting',()=>{
 let tick=100;const clock=createClock({monotonic:()=>tick});assert.equal(clock.now(),null);
 assert.equal(clock.sample('2030-01-02T11:00:00Z',0,100),true);
 tick=600100;assert.equal(clock.now(),accepted+600050);
 assert.equal(describe(order,clock.now()).minutes,50);
 // Returning from sleep is anchored to the fresh server response, not a new order timer.
 tick=600200;clock.sample('2030-01-02T11:45:00Z',600100,600200);
 assert.equal(describe(order,clock.now()).minutes,15);
 assert.equal(clock.sample('not a timestamp'),false);
 assert.equal(describe(order,clock.now()).minutes,15);
});
test('timing: a mobile monotonic clock paused during sleep resumes from its server anchor',()=>{
 let tick=100,wall=500000;const clock=createClock({monotonic:()=>tick,wall:()=>wall});clock.sample('2030-01-02T11:00:00Z');clock.pause();
 wall+=45*60000;clock.resume();assert.equal(describe(order,clock.now()).minutes,15);
 // An ordinary foreground device-clock change must not affect the timer.
 wall+=10*86400000;assert.equal(describe(order,clock.now()).minutes,15);
 clock.sample('2030-01-02T11:46:00Z');assert.equal(describe(order,clock.now()).minutes,14);
 clock.pause();clock.sample('2030-01-02T11:47:00Z');wall+=5*60000;clock.resume();assert.equal(describe(order,clock.now()).minutes,8);
});
