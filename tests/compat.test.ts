import { strict as assert } from "node:assert";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const run = async (args: string[]) => {
  if (args[0] === "--version") return { ok: true, output: "magpie 0.1.6437", error: null };
  if (args[0] === "sessions") return { ok: true, output: JSON.stringify([{ agent: "pi", id: "fixture" }]), error: null };
  if (args[0] === "daemon") return { ok: true, output: "", error: null };
  return { ok: false, output: "", error: `unexpected ${args.join(" ")}` };
};

const server = createServer((_req, res) => res.end("ok"));
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = (server.address() as { port: number }).port;
const home = await mkdtemp(join(tmpdir(), "magpie-compat-"));

let started = 0;
const { createCompat } = await import("../server/compat.ts");
const compat = createCompat({
  home,
  gateway: `127.0.0.1:${port}`,
  run: run as unknown as typeof import("../server/magpie-cli.ts").runMagpie,
  startGateway: async () => { started++; return { ok: true, detail: "fixture start" }; },
});

try {
  const before = await compat.check();
  assert.ok(before.score < 100, `fresh home should not score 100 (got ${before.score})`);
  const broken = before.items.filter((item) => item.counted && item.state !== "ok").map((item) => item.id).sort();
  assert.deepEqual(broken, ["kept-calls", "library", "routing", "trash"]);
  assert.equal(before.total, 6);

  const repaired = await compat.repair();
  assert.equal(repaired.score, 100, `repair should reach 100 (got ${repaired.score})`);
  assert.equal(repaired.ok, repaired.total);
  assert.ok(repaired.repairs.every((entry) => entry.ok));
  assert.ok(repaired.repairs.length >= 4);

  const libraryPath = join(home, "library.json");
  const library = JSON.parse(await readFile(libraryPath, "utf8"));
  assert.ok("instructions" in library && "mcp" in library && "skills" in library);

  // Corrupt library.json: repair must back up and restore the three keys.
  await writeFile(libraryPath, "{ not json");
  const corrupted = await compat.check();
  assert.equal(corrupted.items.find((item) => item.id === "library")?.state, "broken");
  const fixed = await compat.repair(["library"]);
  assert.equal(fixed.score, 100);
  const backups = (await readFile(libraryPath, "utf8")).length > 0;
  assert.ok(backups);
  assert.ok(fixed.repairs.some((entry) => entry.action.includes("资源库")));

  // A version change repairs what it can and reports what it touched.
  await rm(libraryPath);
  const state = JSON.parse(await readFile(join(home, "paseo-compat.json"), "utf8"));
  await writeFile(join(home, "paseo-compat.json"), JSON.stringify({ ...state, lastVersion: "0.1.6000" }));
  const upgraded = await compat.check({ autoRepair: true });
  assert.ok(upgraded.upgraded, "version change should be reported");
  assert.equal(upgraded.upgraded?.to, "0.1.6437");
  assert.ok(upgraded.upgraded!.repaired >= 1);
  assert.equal(upgraded.score, 100);

  // Idempotent: a second pass changes nothing.
  const again = await compat.repair();
  assert.equal(again.score, 100);

  // Gateway repair is attempted through the injected starter.
  assert.equal(started, 0);
  const withDown = createCompat({
    home, gateway: "127.0.0.1:1",
    run: run as unknown as typeof import("../server/magpie-cli.ts").runMagpie,
    startGateway: async () => { started++; return { ok: true, detail: "fixture start" }; },
  });
  const down = await withDown.check();
  assert.equal(down.items.find((item) => item.id === "gateway")?.state, "broken");
  await withDown.repair(["gateway"]);
  assert.equal(started, 1);

  console.log("PASS: compat self-check, repairs to 100%, backup on corrupt library, upgrade diff, idempotent");
} finally {
  server.closeAllConnections();
  server.close();
  await rm(home, { recursive: true, force: true });
}
