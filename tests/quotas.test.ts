import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = await mkdtemp(join(tmpdir(), "magpie-ts-quota-probe-"));
process.env.HOME = home;
process.env.MAGPIE_TS_PROBE_LOCAL = "1";

const {
  formatBalance,
  isDeepSeek,
  parseDeepSeekBalance,
  probesBalance,
  readBalanceExpr,
} = await import("../server/quotas.ts");
const { Engine } = await import("../server/engine.ts");

assert.equal(formatBalance(218.4, "CNY"), "¥218.40");
assert.equal(formatBalance(12, "USD"), "$12.00");
assert.deepEqual(
  parseDeepSeekBalance({
    is_available: true,
    balance_infos: [
      { currency: "USD", total_balance: "3.50" },
      { currency: "CNY", total_balance: "218.40" },
    ],
  }),
  { amount: 218.4, currency: "CNY", display: "¥218.40 · $3.50" },
);
assert.equal(
  isDeepSeek({
    id: "relay",
    name: "Relay",
    chat: "https://api.deepseek.com/v1",
  }),
  true,
);
assert.equal(isDeepSeek({ id: "one", chat: "http://127.0.0.1:9" }), false);
assert.throws(() => parseDeepSeekBalance({ balance_infos: [] }), /余额/);
assert.deepEqual(readBalanceExpr({ remaining: 29.63 }, "$remaining"), {
  amount: 29.63,
  display: "$29.63",
});
assert.deepEqual(
  readBalanceExpr({ data: { total_available: 14815000 } }, "$data.total_available / 500000"),
  { amount: 29.63, display: "$29.63" },
);
assert.equal(
  probesBalance({
    id: "relay",
    key: "fake-key",
    chat: "https://relay.example/v1",
  }),
  true,
);
assert.equal(
  probesBalance({
    id: "deepseek",
    key: "fake-key",
    chat: "https://api.deepseek.com/v1",
  }),
  false,
);

const engine = new Engine();
const seen: string[] = [];
const upstream = createServer((req, res) => {
  seen.push(req.url || "");
  res.setHeader("content-type", "application/json");
  if (req.url === "/v1/usage") return res.end('{"remaining":12.5}');
  if (req.url === "/api/usage/token")
    return res.end('{"data":{"total_available":6250000}}');
  if (req.url === "/balance") return res.end('{"data":{"balance":42}}');
  res.end("{}");
});
try {
  await new Promise<void>((resolve, reject) => {
    upstream.once("error", reject);
    upstream.listen(0, "127.0.0.1", () => resolve());
  });
  const address = upstream.address();
  const url = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  const panel = await engine.panel();
  await panel("provider/save", "POST", {
    id: "relay",
    name: "Relay",
    key: "fake-key-for-tests",
    baseAPI: "chat",
    chat: url,
    noModels: true,
  });
  const quotas = await panel("usage/quotas");
  assert.equal(quotas.rows[0].balance, "$12.50");
  assert.equal(quotas.rows[0].amount, 12.5);
  assert.ok(seen.includes("/v1/usage"));
  await panel("provider/save", "POST", {
    id: "one",
    name: "One",
    key: "fake-key-for-tests",
    baseAPI: "chat",
    chat: url,
    noModels: true,
  });
  const balance = await panel("provider/balance", "POST", {
    id: "one",
    balanceURL: url + "/balance",
    balancePath: "data.balance",
  });
  assert.equal(balance.amount, 42);
  console.log("PASS Magpie quota order, relay probe and custom balance path");
} finally {
  await engine.close();
  await new Promise((resolve) => upstream.close(resolve));
  await rm(home, { recursive: true, force: true });
}
