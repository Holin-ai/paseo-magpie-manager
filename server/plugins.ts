import { basename } from "node:path";
import type { PluginItem, PluginReport } from "../shared/contracts.ts";
import { deadline } from "./deadline.ts";
import { officialRequest } from "./engine.ts";

type Entry = {spec:string; off?:boolean; error?:string; version?:string; ownName?:string;
  options?:{servicePort?:number}; page?:{title?:string}; providers?:string[]};
type Provider = {spec:string; pid?:string; id:string; name:string; signedIn:boolean; models:number};
type Action = {action:"list"} | {action:"toggle"; spec:string; on:boolean} |
  {action:"reload"|"add"|"remove"; spec:string};

export function pageUrlFor(port?:number|null) {
  return port && Number.isInteger(port) && port>0 && port<=65535 ? `http://127.0.0.1:${port}/` : null;
}
export async function pluginInfo(entry:Entry,subs:Provider[]):Promise<PluginItem>{
  const {spec}=entry;
  const providers=subs.filter(p=>p.spec===spec).map(p=>({
    id:p.pid||p.id,name:p.name,models:p.models??null,signedIn:!!p.signedIn,
  }));
  const title=entry.page?.title||entry.ownName||providers[0]?.name||basename(spec);
  const url=pageUrlFor(entry.options?.servicePort);
  const up=!!url && !entry.off && await fetch(url,{signal:deadline(900),redirect:"error"})
    .then(r=>{void r.body?.cancel();return r.status<500;}).catch(()=>false);
  return {spec,name:title,version:entry.version||null,enabled:!entry.off,loadError:entry.error||undefined,
    provides:entry.providers??[],providers,
    page:entry.page||url?{title,port:url?entry.options!.servicePort!:null,url,up}:null};
}

export async function managePlugins(input:Action):Promise<PluginReport>{
  const change=(op:string,spec:string,off?:boolean)=>officialRequest("plugins/"+op,"POST",{spec,off});
  if(input.action==="toggle")await change("off",input.spec,!input.on);
  if(input.action==="reload"){
    await change("off",input.spec,true);
    await change("off",input.spec,false);
  }
  if(input.action==="add"||input.action==="remove"){
    const result=await change(input.action,input.spec.trim());
    if(result.held)throw Error("插件安全检查未通过，未安装。");
  }
  const meta=await officialRequest("plugins");
  const entries:Entry[]=(meta.plugins??[]).filter((e:Entry)=>!/[.](middleware|hooks)[.][cm]?[jt]s$/i.test(e.spec));
  const subs=entries.length?(await officialRequest("providers")).plugins??[]:[];
  const items=await Promise.all(entries.map(e=>pluginInfo(e,subs)));
  items.sort((a,b)=>a.name.localeCompare(b.name));
  return {ok:!meta.error,error:meta.error||null,items,bun:meta.bunVersion||null,
    message:items.length?"":"没有安装本地服务扩展"};
}
