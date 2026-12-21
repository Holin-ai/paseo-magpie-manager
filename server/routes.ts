const reads = new Set([
  "state",
  "providers",
  "settings",
  "sessions",
  "library",
  "usage",
  "usage/quotas",
  "groups",
  "upstream",
  "caller-keys",
  "masking/summary",
  "plugins",
]);
export function allowed(path: string, method: string) {
  if (method !== "GET" && method !== "POST") return false;
  if (/[#\\\\]|\.\./.test(path)) return false;
  const [base, query = ""] = path.split("?");
  if (path.split("?").length > 2) return false;
  if (base === "masking/records")
    return (
      method === "GET" && /^limit=20(?:&before=[1-9][0-9]{0,18})?$/.test(query)
    );
  if (base === "masking/summary" && query)
    return method === "GET" && /^days=(1|7|30)$/.test(query);
  if (base === "masking/preview" || base === "settings/redact-rules")
    return method === "POST" && !query;
  const params = new URLSearchParams(query);
  const usageRead = [
    "usage",
    "usage/requests",
    "usage/heatmap",
    "context",
  ].includes(base);
  const queryKeys = usageRead
    ? [
        "period",
        "offset",
        "limit",
        "agent",
        "provider",
        "purpose",
        "failed",
        "retried",
        "q",
        "via",
      ]
    : base === "library/skill"
      ? ["name", "file"]
      : base === "gateway/history"
        ? ["day"]
        : base === "gateway/call"
          ? ["id", "route"]
          : base === "gateway/trace"
            ? ["after", "wait"]
            : [
                  "sessions/transcript",
                  "sessions/manage",
                  "sessions/search",
                  "sessions/markdown",
                  "sessions/export",
                ].includes(base)
              ? ["agent", "id", "q"]
              : base === "usage/quotas/refresh"
                ? ["provider", "user"]
                : [];
  if ([...params.keys()].some((key) => !queryKeys.includes(key))) return false;
  if (query && !queryKeys.length) return false;
  if (method === "GET" && /^icons\/[a-zA-Z0-9_.-]+$/.test(base)) return true;
  if (base === "library/skill") return method === "GET" && !!params.get("name");
  if (base === "gateway/history")
    return (
      method === "GET" &&
      (!params.get("day") || /^\d{4}-\d{2}-\d{2}$/.test(params.get("day")!))
    );
  if (base === "gateway/call")
    return (
      method === "GET" &&
      params.has("id") !== params.has("route") &&
      /^\d+$/.test(params.get("id") ?? params.get("route") ?? "")
    );
  if (base === "gateway/trace")
    return (
      method === "GET" &&
      /^\d+$/.test(params.get("after") ?? "0") &&
      /^(0|1)$/.test(params.get("wait") ?? "0")
    );
  if (base === "sessions/transcript" || base === "sessions/markdown")
    return method === "GET" && !!params.get("agent") && !!params.get("id");
  if (base === "sessions/export")
    return method === "POST" && !!params.get("agent") && !!params.get("id");
  if (base === "usage/clear") return method === "POST";
  if (usageRead) return method === "GET";
  if (base === "library/rtk") return method === "GET" || method === "POST";
  if (/^library\/rtk\/(install|upgrade|path)$/.test(base))
    return method === "POST";
  if (base === "sessions/manage") return method === "GET";
  if (base === "sessions/search")
    return method === "GET" && !!params.get("agent") && !!params.get("q");
  if (base === "usage/quotas/refresh")
    return method === "POST" && !!params.get("provider");
  return method === "GET"
    ? reads.has(base)
    : /^(plugins\/(add|remove|off)|sessions\/(reads|recording|delete|restore|purge|export|terminal|carry|relocate-claude)|caller-keys\/(add-key|rename-key|on-key|off-key|copy-key|rotate-key|remove-key)|settings\/lan|icons\/(favicon|url)|set|agents\/rescan|agents\/(connect|disconnect)\/[a-z0-9_-]+|provider\/(save|delete|test|balance|list|models|detect|on|off)|groups\/(save|delete|switch|template|found|skip)|profile\/(save|use|rename|delete)|library\/(instructions\/save|servers\/(save|agents|remove|import)|hooks\/(save|agents|remove)|subagents\/(save|agents|remove)|skills\/(save|agents|remove|probe|install|update|import|import-all|remove-found))|settings)$/.test(
        base,
      );
}
