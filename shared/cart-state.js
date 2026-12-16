/* Local basket only: no contacts, addresses, comments, photographs or messages. */
(()=>{
 'use strict';
 if(window.MISSMAKI_KIOSK)return;
 const key='mm-basket-v1';
 try{
  // An unacknowledged submission has an exact price/payload snapshot. Never
  // overwrite it with a reconstructed cart or silently issue a different intent.
  if(!localStorage.getItem('mm-pending-submission')&&!Object.keys(cart).length){
   const saved=JSON.parse(localStorage.getItem(key)||'null');
   if(saved&&Date.now()-saved.at<7*86400000&&Array.isArray(saved.items)){
    for(const entry of saved.items.slice(0,100)){
     if(!entry||!Number.isInteger(entry.quantity)||entry.quantity<1||entry.quantity>99||!Object.prototype.hasOwnProperty.call(ORDER_SKUS,entry.key))continue;
     const [id,variant]=entry.key.split(':'),p=products.find(x=>x.id===Number(id)),o=variant==='x'?null:p?.opts?.[Number(variant)];
     if(!p||(variant!=='x'&&!o))continue;
     cart[entry.key]={sku:entry.key,name:p.name+(o?' — '+o[0]:''),price:o?o[1]:p.price,quantity:entry.quantity};
     if(variant!=='x')selected[p.id]=Number(variant);
    }
    render();renderCart();
   }
  }
 }catch(e){/* Disabled/full browser storage must not block checkout. */}
 document.addEventListener('mm-cart-updated',()=>{
  try{
   const items=Object.entries(cart).map(([key,v])=>({key,quantity:v.quantity}));
   if(items.length)localStorage.setItem(key,JSON.stringify({at:Date.now(),items}));else localStorage.removeItem(key);
  }catch(e){}
 });
})();
