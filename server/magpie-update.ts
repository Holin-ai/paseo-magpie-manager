import type { UpdateStatus } from "../shared/contracts";
import type { runMagpie } from "./magpie-cli";

export function createUpdater(run: typeof runMagpie) {
  let status: UpdateStatus = { phase: "idle", version: "", target: "", message: "" };

  async function readVersion() {
    const result = await run(["--version"]);
    const version = result.output.match(/\bmagpie\s+v?(\d+\.\d+\.\d+)\b/i)?.[1];
    if (!result.ok || !version) throw new Error("无法读取 Magpie 版本，请检查主机上的安装路径和执行权限。");
    return version;
  }

  async function check() {
    const version = await readVersion();
    status = { ...status, version };
    const result = await run(["update", "check"], 60_000);
    if (!result.ok) throw new Error("检查更新失败，请检查主机网络和 Magpie 更新源。");
    const target = result.output.match(/\bmagpie\s+v?(\d+\.\d+\.\d+)\s+is out\b/i)?.[1];
    if (target && target !== version) {
      status = { phase: "available", version, target, message: `发现新版本 ${target}` };
    } else if (target === version || /up[ -]to[ -]date|already (?:the )?latest|no update|已是最新/i.test(result.output)) {
      status = { ...status, phase: "current", message: "当前更新渠道暂无新版本。" };
    } else {
      throw new Error("无法识别检查结果，请在主机上运行 magpie update check 核对。");
    }
  }

  async function install() {
    const result = await run(["update"], 20 * 60_000);
    const version = await readVersion();
    const previous = status.version;
    status = { ...status, version };
    if (!result.ok) throw new Error("更新未正常结束，请检查主机网络、安装目录权限和 Magpie 服务状态。");
    if (version === previous) throw new Error("版本没有变化，请重新检查更新。");
    status = { phase: "updated", version, target: "", message: `已更新至 ${version}，Magpie 服务可能需要片刻恢复。` };
  }

  function fail(error: unknown) {
    status = { ...status, phase: "failed", target: "", message: error instanceof Error ? error.message : "操作失败，请重试。" };
  }

  return async (request: { action: "status" | "check" } | { action: "install"; target: string }) => {
    if (status.phase === "checking" || status.phase === "installing") return status;
    if (request.action === "check") {
      status = { ...status, phase: "checking", target: "", message: "正在检查更新…" };
      void check().catch(fail);
    } else if (request.action === "install") {
      if (status.phase !== "available" || request.target !== status.target) {
        throw new Error("版本信息已变化，请重新检查更新。");
      }
      status = { ...status, phase: "installing", message: "正在更新，可能需要几分钟。可以离开此页。" };
      void install().catch(fail);
    } else if (status.phase === "idle") {
      try {
        const version = await readVersion();
        if (status.phase === "idle") status = { ...status, version };
      } catch (error) {
        if (status.phase === "idle") fail(error);
      }
    }
    return status;
  };
}
