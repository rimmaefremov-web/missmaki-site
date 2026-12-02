/* One phone rule for the storefront and the isolated kiosk form. */
(function(root){
 'use strict';
 if(root.MMPhone)return;
 const message='Пожалуйста, введите не менее 10 цифр номера телефона';
 const count=value=>(String(value??'').match(/[0-9]/g)||[]).length;
 const valid=(value,required=true)=>(!required&&String(value??'').trim()==='')||count(value)>=10;
 function required(){return root.document.querySelector('input[name="fulfillment"]:checked')?.value!=='pickup';}
 function errorNode(field){let n=root.document.getElementById('phone-error');if(!n){n=root.document.createElement('p');n.id='phone-error';n.setAttribute('role','alert');n.style.cssText='font-size:14px;font-weight:600;line-height:1.5;margin:4px 0 12px;color:#222';n.hidden=true;field.after(n);const ids=new Set((field.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean));ids.add(n.id);field.setAttribute('aria-describedby',[...ids].join(' '));}return n;}
 function clear(field){const n=errorNode(field);n.hidden=true;n.textContent='';field.removeAttribute('aria-invalid');}
 function checkField(){const field=root.document.getElementById('phone');if(!field)return true;
  if(valid(field.value,required())){clear(field);return true;}
  const n=errorNode(field);n.textContent=message;n.hidden=false;field.setAttribute('aria-invalid','true');field.focus();field.scrollIntoView({behavior:'smooth',block:'center'});return false;
 }
 function init(){const field=root.document.getElementById('phone');if(!field)return;for(const attr of ['pattern','maxlength','minlength'])field.removeAttribute(attr);
  errorNode(field);field.addEventListener('input',()=>{if(valid(field.value,required()))clear(field);});
  root.document.addEventListener('change',e=>{if(e.target.name==='fulfillment'&&valid(field.value,required()))clear(field);});
 }
 root.MMPhone=Object.freeze({minDigits:10,count,valid,message,checkField});
 if(root.document){if(root.document.readyState==='loading')root.document.addEventListener('DOMContentLoaded',init,{once:true});else init();}
})(typeof window!=='undefined'?window:globalThis);
