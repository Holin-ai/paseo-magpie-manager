import { strict as assert } from 'node:assert';
import { createServer } from 'node:http';
let signedIn = 0;
let calls = 0;
const key = 'test-only-local-key';
const gwCalls: string[] = [];
const webCalls: string[] = [];
const server = createServer((req, res) => {
  const url = new URL(req.url!, 'http://localhost');
  if (url.pathname === '/') {
    assert.equal(url.searchParams.get('k'), key);
    signedIn++;
    res.writeHead(303, { 'Set-Cookie': 'magpie=test; HttpOnly; Path=/', Location: '/' }); res.end(); return;
  }
  if (url.pathname.startsWith('/v1/magpie/')) {
    assert.equal(req.headers.authorization, `Bearer ${key}`);
    assert.equal(req.headers.cookie, undefined);
    gwCalls.push(url.pathname + url.search);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ via: 'gateway', method: req.method }));
    return;
  }
  assert.equal(req.headers.cookie, 'magpie=test');
  webCalls.push(url.pathname + url.search);
  calls++;
  if (url.pathname === '/api/settings') { res.writeHead(500); res.end('fixture error'); return; }
  if (url.pathname === '/api/icons/fixture.svg' || url.pathname === '/icons/openai.svg') { res.setHeader('Content-Type','image/svg+xml');res.end('<svg xmlns="http://www.w3.org/2000/svg"/>');return; }
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ agents: [], method: req.method }));
});
await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
const addr = server.address() as { port: number };
process.env.MAGPIE_WEB_ORIGIN = `http://127.0.0.1:${addr.port}`;
process.env.MAGPIE_GATEWAY_ORIGIN = `http://127.0.0.1:${addr.port}`;
process.env.MAGPIE_WEB_KEY = key;
try {
  const modulePath = '../server/official-api.ts';
  const { officialRequest } = await import(modulePath);
  const [a, b] = await Promise.all([officialRequest('state'), officialRequest('providers')]);
  assert.equal(signedIn, 1); assert.deepEqual(a.agents, []); assert.equal(b.method, 'GET');
  // 网关直读：usage 系走 /v1/magpie/* + Bearer，不碰登录 cookie
  assert.equal((await officialRequest('usage')).via, 'gateway');
  assert.equal((await officialRequest('usage/quotas')).via, 'gateway');
  assert.equal((await officialRequest('usage/requests?period=7d')).via, 'gateway');
  assert.equal((await officialRequest('usage/clear', 'POST', {})).method, 'POST');
  assert.ok(gwCalls.length >= 3); assert.equal(signedIn, 1);
  assert.equal((await officialRequest('set', 'POST', { agent: 'fixture', field: 'model', value: 'fixture' })).method, 'POST');
  await assert.rejects(officialRequest('settings'), /fixture error/);
  assert.equal((await officialRequest('groups/save', 'POST', { id: 'fixture', members: ['fixture/a'] })).method, 'POST');
  assert.equal((await officialRequest('usage/quotas/refresh?provider=fixture&user=test%40example.com', 'POST', {})).method, 'POST');
  await officialRequest('sessions/transcript?agent=fixture&id=abc%3Adef');
  assert.equal((await officialRequest('library/instructions/save', 'POST', { texts: { default: 'fixture' }, agents: [] })).method, 'POST');
  assert.equal((await officialRequest('library/servers/save', 'POST', { old: '', server: { name: 'fixture', transport: 'stdio', command: 'fixture', agents: [] } })).method, 'POST');
  await officialRequest('library/skill?name=fixture&file=SKILL.md');
  for (const kind of ['hooks', 'subagents', 'skills']) {
    assert.equal((await officialRequest(`library/${kind}/remove`, 'POST', {name:'fixture'})).method, 'POST');
    assert.equal((await officialRequest(`library/${kind}/agents`, 'POST', {name:'fixture',agents:[]})).method, 'POST');
    assert.equal((await officialRequest(`library/${kind}/save`, 'POST', {name:'fixture'})).method, 'POST');
  }
  for (const operation of ['probe','install','update']) assert.equal((await officialRequest(`library/skills/${operation}`, 'POST', {source:'fixture',name:'fixture'})).method, 'POST');
  assert.equal((await officialRequest('icons/favicon','POST',{url:'https://example.com',name:'fixture'})).method,'POST');
  assert.equal((await officialRequest('icons/fixture.svg')).svg.startsWith('<svg'),true);
  assert.equal((await officialRequest('icons/builtin-openai.svg')).svg.startsWith('<svg'),true);
  for(const action of ['list','detect']) assert.equal((await officialRequest(`provider/${action}`,'POST',{name:'fixture',key:'fixture',chat:'https://example.com/v1'})).method,'POST');
  await officialRequest('gateway/call?id=1');
  await officialRequest('gateway/call?route=42');
  await officialRequest('gateway/trace?after=0');
  await officialRequest('gateway/history?day=2026-11-09');
  await officialRequest('gateway/history?day=');
  for (const action of ['found', 'skip']) assert.equal((await officialRequest(`groups/${action}`, 'POST', {on:true,skip:[]})).method, 'POST');
  for (const path of ['gateway/call?id=1&route=2','gateway/call?route=abc','gateway/history?day=bad','gateway/history?day=2026-11-09&url=x','gateway/trace?after=bad']) await assert.rejects(officialRequest(path));
  await officialRequest('caller-keys');
  for (const action of ['add-key','rename-key','on-key','off-key','copy-key','rotate-key','remove-key']) assert.equal((await officialRequest(`caller-keys/${action}`, 'POST', {key:'fixture'})).method, 'POST');
  assert.equal((await officialRequest('settings/lan', 'POST', {on:false})).method, 'POST');
  for (const path of ['gateway/call', 'gateway/call?id=abc', 'gateway/call?id=1&url=x', 'caller-keys/unknown']) await assert.rejects(officialRequest(path));
  const before = calls;
  const beforeGw = gwCalls.length;
  for (const path of ['library/skill', 'library/skill?name=fixture&url=http://example.com', 'library/skills/install', '../settings', 'state?k=leak', 'quit', 'http://example.com', 'state%3Fk=leak', 'sessions/transcript?agent=x&id=y&path=/etc/passwd', 'usage/quotas/refresh?provider=x&url=http://example.com']) await assert.rejects(officialRequest(path));
  assert.equal(calls, before);
  assert.equal(gwCalls.length, beforeGw);
  console.log('PASS: single-flight login, cookie, GET/POST, error propagation, route allowlist');
  console.log(`PASS: gateway-first routing (${gwCalls.length} gateway reads, ${webCalls.length} web-port calls)`);
} finally { server.closeAllConnections(); server.close(); }
