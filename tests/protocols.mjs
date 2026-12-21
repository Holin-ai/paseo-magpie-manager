import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
const home = await mkdtemp("/tmp/magpie-ts-api-");
process.env.HOME = home;
const { Engine } = await import("../server/engine.ts");
const engine = new Engine();
const { connectionExample } = await import("../client/gateway-data.ts");
const seen = [];
const upstream = createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const b = JSON.parse(raw || "{}");
  seen.push([req.url, b]);
  res.setHeader("content-type", "application/json");
  if (req.url.endsWith("/models"))
    return res.end(JSON.stringify({ data: [{ id: "demo" }] }));
  if (req.url === "/balance") return res.end('{"data":{"balance":42}}');
  res.end(
    JSON.stringify({
      ok: true,
      reply: b,
      usage: { input_tokens: 7, output_tokens: 4 },
    }),
  );
});
try {
  await new Promise((r) => upstream.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${upstream.address().port}`;
  const base = "http://127.0.0.1:8888";
  const api = await engine.connect();
  const post = (p, b) => api(p, "POST", b);
  const provider = {
    id: "one",
    name: "One",
    key: "fake-key-for-tests",
    headers: { "x-test": "private-value" },
    baseAPI: "chat",
    chat: url,
    anthropic: url,
    responses: url,
    gemini: url,
    decide: url,
    outputs: { "*": 7 },
    extraBody: { "!temperature": 0.1 },
  };
  await post("provider/save", provider);
  const pub = JSON.stringify(await api("providers"));
  assert.ok(!pub.includes(provider.key) && !pub.includes("private-value"));
  for (const key of ["base", "catalog", "modelsURL", "chat"])
    await assert.rejects(
      post("provider/detect", {
        id: "one",
        [key]: "http://127.0.0.1:9",
        model: "demo",
      }),
      /切换主机/,
    );
  const balance = await post("provider/balance", {
    id: "one",
    balanceURL: url + "/balance",
    balancePath: "data.balance",
  });
  assert.equal(balance.amount, 42);
  assert.equal((await api("usage/quotas")).rows[0].balance, 42);
  const check = await post("provider/detect", {
    id: "one",
    base: url,
    model: "demo",
    protocol: "chat",
  });
  assert.equal(check.results[0].ok, true);
  await post("settings", { redact: true, redactPersonal: true });
  await post("settings/redact-rules", {
    rules: [{ kind: "EXAMPLE", regex: "data=(test[0-9]+)" }],
  });
  const call = async (protocol, ref = "one/demo", key = "magpie") => {
    const ex = connectionExample(base, protocol, ref, key);
    return fetch(ex.url, {
      method: "POST",
      headers: ex.headers,
      body: JSON.stringify({
        ...ex.body,
        probe: "data=test12345",
        nested: { password: "fictional-value" },
      }),
    });
  };
  for (const protocol of [
    "openai",
    "responses",
    "anthropic",
    "gemini",
    "systemone",
  ]) {
    const r = await call(protocol);
    assert.ok(r.ok, protocol);
    const reply = (await r.json()).reply;
    assert.equal(reply.probe, "data=test12345");
    assert.equal(reply.nested.password, "fictional-value");
    const body = seen.at(-1)[1];
    assert.match(body.probe, /^data=\{\{EXAMPLE_/);
    assert.ok(!JSON.stringify(body).includes("fictional-value"));
    assert.equal(body.temperature, 0.1);
  }
  console.log(
    "PASS five protocol payloads, RE2 capture, nested secret, balance and provider key isolation",
  );
  await post("provider/save", { ...provider, id: "two", chat: url + "/two" });
  await post("groups/save", {
    id: "test",
    name: "test",
    routing: "rotate",
    members: [],
    match: ["*/demo"],
  });
  const routes = [];
  for (let n = 0; n < 2; n++) {
    assert.ok((await call("openai", "group/test")).ok);
    routes.push(seen.at(-1)[0]);
  }
  assert.equal(new Set(routes).size, 2);
  const key = await post("caller-keys/add-key", { name: "tester" });
  assert.ok((await call("openai", "one/demo", key.secret)).ok);
  await post("caller-keys/off-key", { key: key.keys[0].id });
  assert.equal((await call("openai", "one/demo", key.secret)).status, 401);
  await post("provider/save", { ...provider, maxRPM: 1, models: ["demo"] });
  assert.ok((await call("openai")).ok);
  assert.equal((await call("openai")).status, 429);
  for (const on of [true, false]) {
    await post("settings/lan", { on });
    assert.equal((await api("providers")).gateway.lan, on);
  }
  assert.ok((await api("usage?period=all")).calls >= 9);
  console.log(
    "PASS rotation, wildcard membership, caller keys, request limit, LAN switch and usage",
  );
} finally {
  await engine.close();
  upstream.closeAllConnections();
  upstream.close();
  await rm(home, { recursive: true, force: true });
}
