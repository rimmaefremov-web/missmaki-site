const {test:base,expect}=require('@playwright/test');
// Existing regression scenarios explicitly choose to continue without extras.
// The dedicated checkout-extras suite imports Playwright directly and tests
// every real choice/cancellation without this scripted customer interaction.
const test=base.extend({context:async({context},use)=>{
 await context.addInitScript(()=>{
  document.addEventListener('DOMContentLoaded',()=>{
   new MutationObserver(()=>{
    const dialog=document.getElementById('mm-extras-dialog');
    if(dialog?.open){const button=dialog.querySelector('#mm-extras-confirm');if(button?.textContent && !button.disabled)button.click();}
   }).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open']});
  },{once:true});
 });
 await use(context);
}});
module.exports={test,expect};
