const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('shared/phone.js','utf8'),context={};vm.createContext(context);vm.runInContext(source,context);const phone=context.MMPhone;
test('phone: minimum ten digits, any formatting, no changes to input digits',()=>{
 for(const value of ['+7 (000) 000-00-00','8 000 000 00 00','0000000000','+7\u00a0000\u202f000\u201100\u201100','tel. 0000000000 ext. 1',' '.repeat(100)+'0000000000']){const before=value;assert.equal(phone.valid(value,true),true);assert.equal(value,before);}
 for(const value of ['',null,'123456789','(123)----','+7 123'])assert.equal(phone.valid(value,true),false);
 for(const value of ['',null,' \u00a0\u202f'])assert.equal(phone.valid(value,false),true);
 assert.equal(phone.valid('123456789',false),false);assert.equal(phone.count('8 (123) 456-78-90'),11);
 assert.equal(phone.message,'Пожалуйста, введите не менее 10 цифр номера телефона');
});
test('phone: cached-customer bundle and owner installer match canonical sources',()=>{
 assert(fs.readFileSync('shared/customer.js','utf8').startsWith('/* MM_PHONE_BUNDLE_START */\n'+source+'/* MM_PHONE_BUNDLE_END */'));
 assert.equal(fs.readFileSync('supabase/INSTALL_PHONE_010.sql','utf8'),fs.readFileSync('supabase/migrations/010_flexible_phone.sql','utf8'));
});
