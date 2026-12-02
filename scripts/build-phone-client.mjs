// Cached older HTML still receives the current rule from the existing customer entry.
import {readFileSync,writeFileSync} from 'node:fs';
const root=new URL('../',import.meta.url),file=new URL('shared/customer.js',root);
const customer=readFileSync(file,'utf8').replace(/^\/\* MM_PHONE_BUNDLE_START \*\/[\s\S]*?\/\* MM_PHONE_BUNDLE_END \*\/\s*/,'');
writeFileSync(file,'/* MM_PHONE_BUNDLE_START */\n'+readFileSync(new URL('shared/phone.js',root),'utf8')+'/* MM_PHONE_BUNDLE_END */\n'+customer);
