import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { promisify } from "node:util";
import { createHostClient } from "@getpaseo/client/node";

// Only run under test-paseo.sh with a disposable, isolated daemon.
const { HOME, PASEO_LISTEN } = process.env;
assert.match(HOME, /^\/tmp\/paseo-ts-test\.[a-zA-Z0-9]+$/);
assert.equal(PASEO_LISTEN, `${HOME}/daemon.sock`);
const cli = async (...args) => (await promisify(execFile)("paseo", [...args, "--host", PASEO_LISTEN],
  { timeout: 50000, cwd: HOME })).stdout;
const client = createHostClient(PASEO_LISTEN, {
  clientId: "magpie-ts-pi-test", clientType: "cli", connectTimeoutMs: 5000, reconnect: { enabled: false },
});
const rpc = (name, body) => client.invokePluginRpc("paseo-magpie-manager", `magpie-ts.${name}`, body);
async function post(path, body = {}) {
  const result = await rpc("official", { method: "POST", path, body });
  assert.ok(result.ok, result.error);
  assert.ok(!result.data?.notice, result.data?.notice);
}
const id = "magpie-ts/group/qa";
const models = async () => JSON.parse(await cli("provider", "models", "pi", "--json"));
const requests = [];
const upstream = createServer(async (req, res) => {
  let raw = "";
  for await (const part of req) raw += part;
  const body = JSON.parse(raw || "{}");
  requests.push(body.model);
  res.writeHead(200, {"Content-Type": "text/event-stream"});
  const event = (type, data = {}) => res.write(`event: ${type}\ndata: ${JSON.stringify({type, ...data})}\n\n`);
  const usage = {input_tokens: 12, output_tokens: 3};
  event("message_start", {message: {id: "msg_123", type: "message", role: "assistant",
    model: body.model, content: [], stop_reason: null, stop_sequence: null, usage}});
  event("content_block_start", {index: 0, content_block: {type: "text", text: ""}});
  event("content_block_delta", {index: 0, delta: {type: "text_delta", text: "PI_ROUTE_OK"}});
  event("content_block_stop", {index: 0});
  event("message_delta", {delta: {stop_reason: "end_turn", stop_sequence: null}, usage});
  event("message_stop");
  res.end();
});
try {
  await new Promise(resolve => upstream.listen(0, "127.0.0.1", resolve));
  await client.connect();
  const cwd = HOME + "/pi-test";
  await mkdir(cwd);
  await post("provider/save", {id: "qa", name: "Local", key: "test", baseAPI: "anthropic", new: true,
    anthropic: `http://127.0.0.1:${upstream.address().port}`, models: ["default-model", "route-only"]});
  await post("groups/save", {id: "qa", name: "Test", members: ["qa/route-only"], routing: "order"});
  await post("agents/connect/pi");
  assert.ok((await models()).some(m => m.id === id));
  assert.ok((await models()).some(m => m.id === "magpie-ts/qa/default-model"));
  assert.ok((await models()).some(m => m.id === "magpie-ts/qa/route-only"));
  const dir = HOME + "/.local/share/paseo-magpie-manager/home/.pi/agent";
  const file = dir + "/models.json";
  const privateModels = async () => JSON.parse(await readFile(file, "utf8")).providers["magpie-ts"].models;
  await writeFile(file, '{"providers":{}}');
  await client.patchDaemonConfig({providers: {pi: {additionalModels: [], shownModels: ["magpie/old"]}}});
  await cli("plugin", "reload", "paseo-magpie-manager");
  assert.ok((await privateModels()).some(m => m.id === "group/qa"), "server startup restores Pi");
  assert.equal((await rpc("pi.reconcile", {})).ok, true);
  const row = (await models()).find(m => m.id === id);
  assert.equal(row?.model, "Test · 路由组");
  assert.ok(row.thinkingOptionIds.includes("medium"));
  assert.ok((await models()).some(m => m.id === "magpie-ts/qa/default-model"));
  assert.ok((await privateModels()).some(m => m.id === "group/qa"));
  const daemon = await client.getDaemonConfig();
  const piShown = daemon.config.providers?.pi?.shownModels
    ?? daemon.config.agents?.providers?.pi?.shownModels ?? [];
  assert.ok(!piShown.includes("magpie/old"), JSON.stringify(piShown));
  assert.ok(piShown.includes("magpie-ts/qa/default-model"), JSON.stringify(piShown));
  assert.ok(piShown.includes(id), JSON.stringify(piShown));
  const before = await stat(file);
  await rpc("pi.reconcile", {});
  assert.equal((await stat(file)).ino, before.ino);
  console.log("PASS plugin reload restores both Pi catalogs without opening the panel");

  // Force the actual open hook to repair Pi. The direct model cannot pass this test.
  await writeFile(file, '{"providers":{}}');
  const run = JSON.parse(await cli("run", "--provider", "pi", "--model", id, "--cwd", cwd,
    "--wait-timeout", "35s", "--json", "Reply with the test result."));
  assert.equal(run.status, "completed");
  assert.match(await cli("logs", run.agentId, "--json"), /PI_ROUTE_OK/);
  assert.ok(requests.includes("route-only"), JSON.stringify(requests));
  assert.ok(!requests.includes("default-model"));
  console.log("PASS Paseo run → Pi → selected group → route-only upstream");
  await post("set", {agent: "pi", field: "model", value: "group/qa"});
  await post("groups/save", {from: "qa", id: "renamed", name: "Updated", members: ["qa/route-only"], routing: "order"});
  assert.equal(JSON.parse(await readFile(dir + "/settings.json", "utf8")).defaultModel, "group/renamed");
  assert.deepEqual((await models()).filter(m => m.id.startsWith("magpie-ts/group/")).map(m => m.id),
    ["magpie-ts/group/renamed"]);
  await post("set", {agent: "pi", field: "model", value: "qa/default-model"});
  assert.equal(JSON.parse(await readFile(dir + "/settings.json", "utf8")).defaultModel, "qa/default-model");
  assert.ok((await models()).some(m => m.id === "magpie-ts/qa/default-model"));
  await post("agents/connect/claude");
  await post("set", {agent: "claude", field: "model", value: "qa/default-model"});
  const afterClaude = await client.getDaemonConfig();
  const claudeShown = afterClaude.config.providers?.claude?.shownModels
    ?? afterClaude.config.agents?.providers?.claude?.shownModels ?? [];
  const claudeAdditional = afterClaude.config.providers?.claude?.additionalModels
    ?? afterClaude.config.agents?.providers?.claude?.additionalModels ?? [];
  assert.ok(claudeShown.includes("qa/default-model"), JSON.stringify(claudeShown));
  assert.ok(claudeAdditional.some(m => m.id === "group/renamed"), JSON.stringify(claudeAdditional));
  await post("agents/disconnect/claude");
  await post("agents/disconnect/pi");
  assert.ok(!(await models()).some(m => m.id.startsWith("magpie-ts/")));
  await post("groups/delete", {id: "renamed"});
  await post("provider/delete", {id: "qa"});
  console.log("PASS selected group ID change and disconnect cleanup");
} finally {
  upstream.close();
  await client.close();
}
