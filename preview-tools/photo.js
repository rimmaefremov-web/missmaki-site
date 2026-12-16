/* Preview-only capabilities. No SDK, Auth, API URL or server transport. */
window.MM=Object.freeze({enabled:true,async rpc(name){
 if(name==='gift_capabilities')return {version:11,enabled:true};
 if(name==='print_features')return {version:12,autoPhoto:true};
 throw Error('На странице проверки нет подключения к базе');
}});
