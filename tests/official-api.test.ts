import {strict as assert} from 'node:assert';
import {allowed} from '../server/routes.ts';
for (const path of ['state','library','gateway/history?day=2026-11-09','masking/records?limit=20','sessions/transcript?agent=pi&id=x']) assert.ok(allowed(path,'GET'));
for (const path of ['quit','../state','state?k=leak','gateway/call?id=1&route=2','sessions/transcript?agent=x&id=y&path=/etc/passwd','masking/value?p=a','masking/records?limit=200'])assert.equal(allowed(path,'GET'),false);
assert.equal(allowed('profile/delete','GET'),false);
assert.equal(allowed('profile/delete','POST'),true);
console.log('PASS typed RPC route restrictions');
