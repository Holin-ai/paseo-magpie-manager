import assert from 'node:assert/strict';
const modulePath = '../client/gateway-data.ts';
const { connectionExample, formatSeconds, gatewayModels, safeDetail } = await import(modulePath) as typeof import('../client/gateway-data');
assert.equal(formatSeconds(0), '0.00 s');
assert.equal(formatSeconds(1), '0.00 s');
assert.equal(formatSeconds(85), '0.09 s');
assert.equal(formatSeconds(250), '0.25 s');
assert.equal(formatSeconds(995), '1.00 s');
assert.equal(formatSeconds(1200), '1.20 s');
assert.equal(formatSeconds('1250'), '1.25 s');
assert.equal(formatSeconds(60000), '60.00 s');
for (const missing of [undefined, null, '', '  ', -1, NaN, Infinity, 'unknown']) {
  assert.equal(formatSeconds(missing), '—');
}
const models = gatewayModels({ gateway: { groups: [{ id: 'group/main' }, null] }, providers: [{ id: 'a', name: 'A', models: [{ id: 'yes', on: true }, { id: 'no', on: false }] }, { id: 'off', off: true, models: [{ id: 'hidden', on: true }] }] });
assert.deepEqual(models.map(m=>m.id), ['group/main', 'a/yes']);
for(const [kind,path] of [['openai','/v1/chat/completions'],['responses','/v1/responses'],['anthropic','/v1/messages'],['gemini','/v1beta/models/a/yes:generateContent'],['systemone','/v1/systemone']]) {
 const e=connectionExample('http://127.0.0.1:3425/',kind,'a/yes'); assert.equal(e.url,`http://127.0.0.1:3425${path}`); assert.ok(e.curl.includes('curl '));
}
assert.ok(!safeDetail({headers:{Authorization:'sensitive',Cookie:'private','x-api-key':'hidden'},body:'hello'}).includes('sensitive'));
assert.ok(safeDetail({body:'hello'}).includes('hello'));
console.log('PASS gateway model filtering, protocol endpoints, sensitive header masking');
