import { isDeepStrictEqual } from "node:util";
import type { Api } from "./engine.ts";
import { masking, type MaskRequest, type MaskResult, type MaskRule } from "../shared/contracts.ts";

type Settings = {
  redact?:boolean; redactPersonal?:boolean; redactRules?:MaskRule[];
  redactAllow?:string[]; redactActions?:Record<string,string>; redactRouteTo?:string;
  redactWords?:string[]; unmaskedProviders?:{id:string;name:string}[];
  builtins?:{id:string;on:boolean;why?:string}[];
};

function describe(s: Settings) {
  const feature = s.builtins?.find(b=>b.id==="redact");
  return {
    redact:!!s.redact, redactPersonal:!!s.redactPersonal, rules:s.redactRules ?? [],
    bypass:(s.unmaskedProviders ?? []).map(p=>p.name || p.id),
    exceptions:!!(s.redactAllow?.length || s.redactRouteTo || Object.values(s.redactActions ?? {}).includes("warn")),
    words:!!s.redactWords?.length, inactive:!!feature && (!feature.on || !!feature.why),
  };
}

export function createMasking(connect:()=>Promise<Api>) {
  async function execute(input:MaskRequest):Promise<MaskResult> {
    const api=await connect();
    if(input.action==="preview") {
      return {preview:await api("masking/preview","POST",{text:input.text})};
    }
    if(input.action==="read") {
      const [s,summary,page]=await Promise.all([
        api("settings"), api("masking/summary?days="+input.days),
        api("masking/records?limit=20"+(input.before ? "&before="+input.before : "")),
      ]);
      return {settings:describe(s),summary,records:page.records,more:page.more};
    }
    const current:Settings=await api("settings");
    if(input.action==="set") {
      const saved:Settings=await api("settings","POST",{[input.field]:input.on});
      if(!!saved[input.field]!==input.on) throw Error("未能确认脱敏设置，请刷新后重试。");
      return {settings:describe(saved)};
    }
    if(!isDeepStrictEqual(current.redactRules ?? [],input.previous)) {
      throw Error("规则已在其他窗口修改，请刷新后重试。");
    }
    const saved=await api("settings/redact-rules","POST",{rules:input.rules});
    return {settings:describe(saved)};
  }

  // Serialize read-modify-write across desktop and mobile clients.
  let pending=Promise.resolve();
  return (input:MaskRequest)=>{
    const next=pending.then(()=>execute(input)).then(result=>masking.output.parse(result));
    pending=next.then(()=>{},()=>{});
    return next;
  };
}
