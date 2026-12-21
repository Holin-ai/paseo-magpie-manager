import { useEffect, useRef, useState } from "react";
import { useRpc } from "@getpaseo/plugin/client";
import { masking, type MaskRequest, type MaskResult, type MaskRule } from "../shared/contracts";
import { flow, heading, surface, Tabs, type Colors } from "./controls";
import { useLanguage } from "./i18n";
import { ActivityIndicator, Pressable, Switch, Text, TextInput, View } from "./ui";

type Period = 1 | 7 | 30;
type Entry = NonNullable<MaskResult["records"]>[number];
const sample = "password=V7wDz49KtP3Q\nemail: test.user@kelvarn.io\n手机: 13800138000";
const kindLabels:Record<string,string> = {
  API_KEY:"API 密钥", SECRET:"密码或密钥", TOKEN:"令牌", PRIVATE_KEY:"私钥", EMAIL:"邮箱",
  PHONE:"手机号", ID_CARD:"身份证号", BANK_CARD:"银行卡号", WORD:"自定义词", PASSWORD:"密码",
};

export function MaskingPage({colors:c,revision,hideAccounts}:{
  colors:Colors; revision:number; hideAccounts:()=>void;
}) {
  const rpc=useRpc(masking);
  const lang=useLanguage();
  const t=(zh:string,en:string)=>lang==="zh"?zh:en;
  const label=(kind:string)=>lang==="zh"?kindLabels[kind]??kind:kind;
  const [settings,setSettings]=useState<MaskResult["settings"]>();
  const [summary,setSummary]=useState<MaskResult["summary"]>();
  const [records,setRecords]=useState<Entry[]>([]);
  const [more,setMore]=useState(false);
  const [opened,setOpened]=useState("");
  const [period,setPeriod]=useState<Period>(7);
  const [tab,setTab]=useState("history");
  const [text,setText]=useState(sample);
  const [preview,setPreview]=useState<MaskResult["preview"]>();
  const [draft,setDraft]=useState<MaskRule|null>(null);
  const [position,setPosition]=useState(-1);
  const [remove,setRemove]=useState(-1);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const sequence=useRef(0);
  const periodRef=useRef<Period>(7);

  async function run(input:MaskRequest) {
    const ticket=++sequence.current;
    setBusy(true); setError(""); setPreview(undefined);
    try {
      const out=await rpc(input);
      if(ticket!==sequence.current)return;
      if(out.settings) {
        setSettings(out.settings);
        if(out.settings.redactPersonal)hideAccounts();
      }
      if(input.action==="read") {
        setSummary(out.summary); setPeriod(input.days); periodRef.current=input.days;
        setRecords(old=>input.before?[...old,...(out.records??[])]:out.records??[]);
        setMore(!!out.more);
        if(!input.before){setOpened("");setDraft(null);setRemove(-1);}
      }
      if(input.action==="rules"){setDraft(null);setRemove(-1);}
      if(input.action==="preview")setPreview(out.preview);
    } catch {
      if(ticket!==sequence.current)return;
      setError(input.action==="rules"?t("规则未保存。请检查前缀、RE2 表达式和重复项，或刷新后重试。","Could not save. Check the prefix, RE2 pattern and duplicates, or refresh.")
        :t("操作未确认。请刷新后检查内核状态。","Operation unconfirmed. Refresh to check the engine."));
    } finally {if(ticket===sequence.current)setBusy(false);}
  }
  useEffect(()=>{
    void run({action:"read",days:periodRef.current});
    return ()=>{sequence.current++;};
  },[revision]);

  // Follow the official page's 15 s cadence. Keep an expanded entry or
  // a paginated list stable while it is being read.
  useEffect(()=>{
    if(tab!=="history" || busy || error || opened || records.length>20 || !summary)return;
    let live=true;
    const timer=setTimeout(()=>{
      void rpc({action:"read",days:period}).then(out=>{
        if(!live)return;
        setSettings(out.settings);setSummary(out.summary);
        setRecords(out.records??[]);setMore(!!out.more);
      }).catch(()=>{if(live)setError(t("自动刷新失败，请重新读取。","Auto-refresh failed. Reload to retry."));});
    },15000);
    return ()=>{live=false;clearTimeout(timer);};
  },[tab,busy,error,opened,records,summary,period,rpc,lang]);

  const card=surface(c);
  const note={fontSize:13,lineHeight:19,color:c.muted};
  const body={fontSize:14,lineHeight:21,color:c.text};
  const input={...body,backgroundColor:c.pill,borderRadius:9,padding:12,minHeight:44};
  const button=(title:string,fn:()=>void,danger=false,disabled=false)=>
    <Pressable accessibilityRole="button" disabled={busy||disabled} onPress={fn}
      style={{backgroundColor:c.pill,minHeight:42,paddingHorizontal:12,borderRadius:9,justifyContent:"center",opacity:(busy||disabled) ? 0.55 : 1}}>
      <Text style={{...body,color:danger?c.red:c.purple,fontWeight:"600"}}>{title}</Text>
    </Pressable>;
  const toggle=(field:"redact"|"redactPersonal",title:string,detail:string)=>
    <View style={{...flow,flexWrap:"nowrap",borderTopWidth:1,borderColor:c.line,paddingTop:12}}>
      <View style={{flex:1,gap:3}}>
        <Text style={{...body,fontWeight:"600"}}>{title}</Text>
        <Text style={note}>{detail}</Text>
      </View>
      <Switch accessibilityLabel={title} disabled={busy} value={!!settings?.[field]} trackColor={{true:c.green,false:c.line}}
        onValueChange={on=>void run({action:"set",field,on})}/>
    </View>;
  const rules=settings?.rules??[];
  function updateRules(next:MaskRule[]) {
    void run({action:"rules",previous:rules,rules:next});
  }
  function saveRule() {
    if(!draft)return;
    const rule={kind:draft.kind.trim(),...(draft.regex!==undefined?{regex:draft.regex.trim()}:{prefix:draft.prefix?.trim()})};
    updateRules(position<0?[...rules,rule]:rules.map((r,i)=>i===position?rule:r));
  }
  const warning={...note,color:c.red};
  const checked=summary?.checked??[];
  const skipped=checked.reduce((n,a)=>n+(a.whole??0),0);
  const active=settings && !settings.inactive && (settings.redact||settings.redactPersonal||settings.words);
  return <View style={{gap:14}}>
    <View style={card}>
      <View style={flow}>
        <Text style={{...heading(c),flex:1}}>请求脱敏</Text>
        {busy && <ActivityIndicator color={c.purple}/>}
        {settings && <Text style={{...note,color:active?c.green:c.muted}}>{active?t("● 已开启","● On"):t("已关闭","Off")}</Text>}
      </View>
      <Text style={note}>{t("仅处理经过此网关的请求。发送给供应商前，Magpie TS 在主机上把匹配的值换成占位符。回复中出现相同占位符时，网关会还原原值。","For requests through this gateway, Magpie TS replaces matches on the host before sending them to providers. Matching placeholders in replies are restored locally.")}</Text>
      {settings && <>
        {toggle("redact",t("脱敏密钥","Mask secrets"),t("API 密钥、私钥、密码、令牌和自定义规则","API keys, private keys, passwords, tokens and custom rules"))}
        {toggle("redactPersonal",t("脱敏个人信息","Mask personal data"),t("邮箱和手机号","Emails, phone numbers, ID and bank card numbers"))}
        {settings.inactive && <Text style={warning}>{t("内核的脱敏模块未运行，请检查内核设置。","The masking module is inactive. Check the engine settings.")}</Text>}
        {settings.words && <Text style={note}>{t("内核的自定义脱敏词独立生效。","The engine also masks custom words independently.")}</Text>}
        {!!settings.bypass.length && <Text style={warning}>{t("以下供应商允许发送未脱敏请求，请在供应商设置中检查。","These providers allow unmasked requests. Check provider settings.")} {settings.bypass.join(" · ")}</Text>}
        {settings.exceptions && <Text style={warning}>{t("内核有例外规则或特殊路由，部分内容可能按原文发送。","Engine exceptions or routing may send some values unchanged.")}</Text>}
        <Text style={note}>{t("指定的供应商可以跳过脱敏。规则可能漏检，请勿发送真实凭据。","Providers or routing groups can skip masking. Detection can miss values. Avoid sending real credentials.")}</Text>
      </>}
    </View>
    {!!error && <View style={card}><Text accessibilityRole="alert" style={warning}>{error}</Text>
      {button(t("重新读取","Reload"),()=>void run({action:"read",days:period}))}</View>}
    {settings && <Tabs active={tab} colors={c} disabled={busy} select={id=>{setTab(id);setError("");setRemove(-1);}}
      items={[["history",t("请求记录","Requests")],["rules",t("自定义规则","Rules")],["preview",t("试一试","Try it")]]}/>}
    {tab==="history" && summary && <>
      <View style={card}>
        <View style={{...flow,justifyContent:"space-between"}}>
          <Text style={heading(c)}>{t("脱敏统计","Summary")}</Text>
          <Tabs colors={c} active={String(period)} disabled={busy} select={id=>void run({action:"read",days:Number(id) as Period})}
            items={[["1",t("今天","Today")],["7",t("7 天","7d")],["30",t("30 天","30d")]]}/>
        </View>
        <View style={flow}>{[
          [t("已检查","Checked"),checked.reduce((n,a)=>n+a.looked,0)],
          [t("命中请求","Matched"),summary.requests],[t("替换处数","Replaced"),summary.n],
          [t("跳过检查","Skipped"),skipped],
        ].map(([name,value])=><View key={name} style={{minWidth:95,flexGrow:1,gap:3}}>
          <Text style={{fontSize:22,color:c.text,fontWeight:"600"}}>{value}</Text><Text style={note}>{name}</Text>
        </View>)}</View>
        {!!summary.kinds?.length && <Text style={note}>{summary.kinds.map(k=>label(k.name)+" × "+k.n).join("  ·  ")}</Text>}
        {!!(summary.blocked||summary.warned||summary.unread||summary.notPutBack) && <Text style={warning}>
          {t("拦截","Blocked")} {summary.blocked??0} · {t("仅提醒","Warn only")} {summary.warned??0} · {t("未读图片","Unread images")} {summary.unread??0} · {t("未能还原","Unresolved")} {summary.notPutBack}
        </Text>}
      </View>
      <View style={card}>
        <Text style={heading(c)}>{t("最近命中 · 全部日期","Recent matches · All dates")}</Text>
        <Text style={note}>{t("仅列出有命中的请求。点开可查看类型和占位符，不显示原值或对话正文。","Only matched requests appear here. Expand to see types and placeholders. Original values and conversation text stay hidden.")}</Text>
        {!records.length && <Text style={body}>{t("暂无命中记录","No matches yet")}</Text>}
        {records.map(r=>{
          const expanded=opened===r.key;
          return <View key={r.key} style={{gap:8,borderTopWidth:1,borderColor:c.line}}>
            <Pressable accessibilityRole="button" accessibilityState={{expanded}} accessibilityLabel={t("查看脱敏明细","View masking details")}
              onPress={()=>setOpened(expanded?"":r.key)} style={{gap:5,paddingVertical:10}}>
              <View style={{...flow,flexWrap:"nowrap"}}>
                <Text style={{...body,flex:1,fontWeight:"600"}}>{[r.agent,r.provider].filter(Boolean).join(" · ")||r.what}</Text>
                <Text style={{...note,color:r.blocked?c.red:c.purple}}>{r.blocked?t("已拦截","Blocked"):t("替换 ","Replaced ")+r.n} {expanded?"⌃":"⌄"}</Text>
              </View>
              <Text style={note}>{new Date(r.t).toLocaleString()} · {r.model||r.what}</Text>
              <Text style={note}>{[...new Set(r.values?.map(v=>label(v.k)))].join(" · ")}</Text>
            </Pressable>
            {expanded && <View style={{gap:9,backgroundColor:c.pill,borderRadius:10,padding:12}}>
              {r.values?.map((v,i)=><View key={i} style={{gap:3}}>
                <Text style={body}>{label(v.k)} × {v.n} {v.img?t("图片","Image"):""}</Text>
                {!!v.p && <Text selectable style={{...note,color:c.purple}}>{v.p}</Text>}
                <Text style={v.a?warning:note}>{v.a==="warn"?t("仅提醒，已按原文发送","Warn only, sent unchanged"):
                  v.a==="unread"?t("图片未识别，已按原图发送","Unread image, sent unchanged"):
                  r.blocked?t("请求未发送","Request blocked"):!r.back?t("还原信息已过期","Restore data expired"):
                  r.back?.[v.p]?t("回复中已还原","Restored in reply"):t("暂无还原记录","No restore recorded")}</Text>
              </View>)}
            </View>}
          </View>;
        })}
        {more && !!records.length && button(t("加载更早记录","Load earlier"),()=>void run({action:"read",days:period,before:records.at(-1)!.key}))}
      </View>
    </>}
    {tab==="rules" && <View style={card}>
      <Text style={heading(c)}>{t("自定义规则","Custom rules")} · {rules.length}/32</Text>
      <Text style={note}>{t("随「脱敏密钥」生效。只填写公共前缀或匹配模式，请勿粘贴完整凭据。","Requires Mask secrets. Enter a public prefix or pattern only. Never enter a full credential.")}</Text>
      {rules.map((rule,i)=><View key={i} style={{borderTopWidth:1,borderColor:c.line,paddingTop:12,gap:8}}>
        <Text style={body}>{rule.kind} · {rule.regex?"RE2":t("前缀","Prefix")}</Text>
        <Text selectable style={note}>{rule.regex||rule.prefix}</Text>
        {!draft && (remove===i?<><Text style={warning}>{t("移除后，此规则将停止匹配。","Removing this rule stops matching it.")}</Text>
          <View style={flow}>{button(t("确认移除","Confirm removal"),()=>updateRules(rules.filter((_,j)=>j!==i)),true)}
          {button(t("取消","Cancel"),()=>setRemove(-1))}</View></>:<View style={flow}>
          {button(t("编辑","Edit"),()=>{setPosition(i);setDraft(rule);setRemove(-1);})}
          {button(t("移除","Remove"),()=>setRemove(i),true)}
        </View>)}
      </View>)}
      {draft?<View style={{gap:10}}>
        <TextInput style={input} accessibilityLabel={t("规则名称","Rule name")} placeholder="CUSTOM" placeholderTextColor={c.muted}
          autoCapitalize="none" autoCorrect={false} editable={!busy} maxLength={24} value={draft.kind} onChangeText={kind=>setDraft({...draft,kind})}/>
        <Tabs colors={c} active={draft.regex!==undefined?"regex":"prefix"} disabled={busy}
          items={[["prefix",t("前缀","Prefix")],["regex",t("正则表达式","Regex")]]}
          select={id=>{if(!(id in draft))setDraft({kind:draft.kind,[id]:""});}}/>
        <Text style={note}>{draft.regex!==undefined?t("RE2 有捕获组时只替换第一组，否则替换整个匹配。","RE2 replaces capture group 1, or the full match when there are no groups."):
          t("前缀至少 3 字节，后面需有 8 位以上字母、数字、下划线或连字符。","Use a prefix of at least 3 bytes followed by 8 or more letters, digits, underscores or hyphens.")}</Text>
        <TextInput style={input} accessibilityLabel={t("匹配模式","Pattern")} autoCorrect={false} autoCapitalize="none" editable={!busy}
          placeholder={draft.regex!==undefined?"demo_[A-Za-z0-9]{12}":"demo_"} placeholderTextColor={c.muted}
          value={draft.regex??draft.prefix??""} maxLength={draft.regex!==undefined?300:64}
          onChangeText={v=>setDraft({kind:draft.kind,...(draft.regex!==undefined?{regex:v}:{prefix:v})})}/>
        <View style={flow}>{button(t("保存规则","Save rule"),saveRule,false,!(draft.regex??draft.prefix)?.trim())}
          {button(t("取消","Cancel"),()=>setDraft(null))}</View>
      </View>:button(t("添加规则","Add rule"),()=>{setPosition(-1);setRemove(-1);setDraft({kind:"",prefix:""});},false,rules.length>=32)}
    </View>}
    {tab==="preview" && <View style={card}>
      <Text style={heading(c)}>{t("脱敏预览","Masking preview")}</Text>
      <Text style={note}>{t("只用虚构数据。输入会传到 Paseo 主机，由内核预览，不请求模型供应商，也不写入请求记录。","Use synthetic data only. Text goes to the Paseo host for preview, without a provider request or a new request record.")}</Text>
      <TextInput accessibilityLabel={t("测试文本","Sample text")} style={{...input,minHeight:105,textAlignVertical:"top"}} multiline maxLength={2000}
        editable={!busy} autoCapitalize="none" autoCorrect={false} value={text} onChangeText={value=>{setText(value);setPreview(undefined);}}/>
      {button(t("预览结果","Run preview"),()=>void run({action:"preview",text}),false,!text.trim())}
      {preview && <>
        {preview.off && <Text style={warning}>{t("脱敏当前关闭。下方模拟两项都开启的效果，不会改变设置。","Masking is off. Preview simulates both switches on without changing them.")}</Text>}
        <Text style={note}>{t("匹配","Matches")} · {preview.hits.length}</Text>
        <Text selectable style={{...body,color:c.purple}}>{preview.text}</Text>
      </>}
    </View>}
  </View>;
}
