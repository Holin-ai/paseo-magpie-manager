// Standalone touch harness. Paseo's host and SDK views are substituted.
// Plugin RPC handlers and the TypeScript gateway are real, in the disposable test home.
import {createRequire,registerHooks} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
const deps=process.env.MOBILE_DEPS || '/tmp/magpie-ts-mobile';
const load=createRequire(resolve(deps,'package.json'));
const {chromium}=load('playwright-core');
const {build}=load('esbuild');
const chrome=process.env.TEST_CHROMIUM || 'chromium';
const out=resolve(process.env.SHOT_DIR||'dist/mobile');
async function bundle(){
  const sdk=`
    import React from 'react';
    export const useRpc = c=>React.useCallback(input=>window.invoke(c.name,input),[c.name]);
    export const openExternalUrl = async ()=>{};
    export const copyText = async text=>{window.copied=text};
    export function Icon({icon,size=18,color}){
      // The stub renders standalone SVG documents instead of inline host icons.
      const raw=icon?.svg;
      const svg=raw?.includes('xmlns=')?raw:raw?.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
      return svg?<img width={size} height={size} src={'data:image/svg+xml,'+encodeURIComponent(svg.replaceAll('currentColor',color||'black').replaceAll('fillRule','fill-rule').replaceAll('clipRule','clip-rule'))}/>:<span style={{width:size,height:size}}/>;
    }`;
  const app=`
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
    import {MagpieManagerPanel} from "./client/panel";
    const query=new QueryClient({defaultOptions:{queries:{retry:false}}});
    createRoot(document.getElementById("root")).render(<QueryClientProvider client={query}>
      <MagpieManagerPanel theme={{colors:{surface0:window.dark?'#151515':'#ffffff'}}}/>
    </QueryClientProvider>);`;
  const result=await build({stdin:{contents:app,loader:'jsx',resolveDir:process.cwd()},write:false,bundle:true,jsx:'automatic',
    alias:Object.fromEntries(['react','react-dom','@tanstack/react-query','react-native'].map(id=>[id,join(deps,'node_modules',id==='react-native'?'react-native-web':id)])),
    define:{'process.env.NODE_ENV':'"production"',__DEV__:'false'},plugins:[{name:'paseo-ui',setup(b){
      b.onResolve({filter:/^@getpaseo\/plugin\/client/},()=>({path:'sdk',namespace:'test'}));
      b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:sdk,loader:'jsx',resolveDir:process.cwd()}));
    }}]});
  return result.outputFiles[0].text;
}
export async function testMobile(api,cleanup,maskOnly=false,localOnly=false){
  const handlers=new Map();
  const loader=registerHooks({resolve(specifier,ctx,next){
    return next(specifier.startsWith('./')&&!specifier.endsWith('.ts')&&ctx.parentURL?.endsWith('index.server.ts')?specifier+'.ts':specifier,ctx);
  }});
  const {default:contribute}=await import('../index.server.ts');
  loader.deregister();
  const piOverride={additionalModels:[],shownModels:['existing/model']};
  const context={paseo:{config:{
    get:async()=>({config:{providers:{pi:piOverride}}}),
    patch:async({providers})=>{ if (providers.pi) Object.assign(piOverride,providers.pi); },
  }}};
  const dispose=contribute({handle(contract,fn){handlers.set(contract.name,async input=>contract.output.parse(await fn(contract.input.parse(input),context)))},addHook(){}});
  cleanup.push(dispose);
  const js=await bundle();
  await mkdir(out,{recursive:true});
  const browser=await chromium.launch({executablePath:chrome,headless:true,args:['--disable-dev-shm-usage','--disable-background-networking']});
  const errors=[];
  try{
    const sizes=[[360,800,false],[390,844,true],[320,640,false]];
    sizes.push([1280,900,false]);
    for(const [width,height,dark] of sizes){
      const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:1,locale:'zh-CN'});
      page.setDefaultTimeout(4500);
      page.on('pageerror',e=>{console.log('ERROR',e.stack);errors.push(e.message)});
      await page.route('**/*',r=>r.abort());
      await page.exposeFunction('invoke',async(name,input)=>{
        try{
          const data=await handlers.get(name)(input);
          if(data.ok===false){console.log('RPC',name,input.path,data.error);errors.push(input.path||name)}
          return data;
        }catch(e){errors.push(e.message);throw e}
      });
      await page.setContent('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body,html,#root {display:flex;flex:1;height:100%;width:100%;margin:0;flex-direction:column;overflow:hidden}</style><div id="root"></div>');
      await page.evaluate(value=>window.dark=value,dark);
      await page.addScriptTag({content:js});
      const text=label=>page.getByText(label,{exact:true}).first();
      const tap=async locator=>{await locator.tap();await page.waitForTimeout(180)};
      const go=label=>tap(page.locator('[aria-label="'+label+'"]').first());
      const check=async name=>{
        await page.waitForTimeout(220);
        const overflow=await page.evaluate(()=>[...document.querySelectorAll('[role=button],[role=tab],input')].filter(e=>{
          const r=e.getBoundingClientRect();
          for(let p=e.parentElement;p;p=p.parentElement){
            if(/auto|scroll/.test(getComputedStyle(p).overflowX)&&p.scrollWidth>p.clientWidth)return false;
          }
          return r.width>0&&r.top>=0&&r.top<innerHeight&&(r.right>innerWidth+2||r.left< -2);
        }).map(e=>e.getAttribute('aria-label')||e.innerText));
        assert.deepEqual(overflow,[],name+' width '+width);
        const broken = await page.locator('img[src^="data:image/svg+xml"]').evaluateAll(async images => {
          const decoded = await Promise.allSettled(images.map(img => img.decode()));
          return decoded.filter(result => result.status === 'rejected').length;
        });
        assert.equal(broken,0,name+' SVG icons at width '+width);
        await page.screenshot({path:join(out,width+'-'+name+'.png')});
        assert.equal(await page.getByRole('alert').count(),0,name);
        console.log('PASS touch',width,name);
      };
      try {
        if(localOnly){
          const skill="sample-"+width;
          await go("资源库");await text("本机技能").waitFor();
          await text("重新扫描").waitFor();
          await page.locator('[aria-label^="查看本地技能"]').first().waitFor();
          await check("local-skills");
          await tap(text("下一页"));await text("2 / 2").waitFor();
          await tap(text("上一页"));
          await tap(page.getByRole("button",{name:"Pi",exact:true}).last());
          await text("~/.pi/agent/skills").waitFor();
          const query=page.getByLabel("搜索本地技能");
          await query.fill("nothing-here");
          await text("没有匹配的技能。").waitFor();
          await query.fill(skill);await text(skill).waitFor();
          await tap(text("重新扫描"));await text(skill).waitFor();
          await go("查看本地技能 "+skill);
          await text("检查安装操作").waitFor();
          await tap(text("返回扫描结果"));await text(skill).waitFor();
          await go("查看本地技能 "+skill);
          await tap(text("检查安装操作"));
          await text("确认安装技能").waitFor();
          assert.ok(!(await api("library")).skills?.some(s=>s.name===skill));
          await check("local-review");
          await tap(text("确认安装技能"));
          await text("关闭扫描").waitFor({state:"hidden"});
          const saved=(await api("library")).skills.find(s=>s.name===skill);
          assert.ok(saved);
          assert.equal(saved.agents?.length??0,0);
          await text("本机技能").waitFor();
          await query.fill(skill);await text("库内同名 ›").waitFor();
          await go("查看本地技能 "+skill);
          await text(skill+" · 已安装").waitFor();
          await tap(text("关闭扫描"));
          await tap(text("＋ 安装技能"));await text("扫描技能来源").waitFor();await tap(text("关闭安装"));
          await tap(text("MCP"));await text("local-claude").waitFor();await text("local-pi").waitFor();
          assert.ok(!(await page.locator("body").innerText()).includes("_TEST"));
          await text("本机 MCP · 6").waitFor();
          assert.equal(await page.getByText("same-service",{exact:true}).count(),1);
          const resourceSearch=page.getByLabel("搜索本机资源");
          await resourceSearch.fill(".pi/agent/mcp.json");
          assert.equal(await page.getByText("same-service",{exact:true}).count(),1);
          await text("~/.claude.json").waitFor();
          await text("local-claude").waitFor({state:"hidden"});
          await resourceSearch.fill("");
          await check("local-mcp");
          await tap(text("重新扫描"));await text("local-codex").waitFor();
          await tap(text("指令"));await text("~/.claude/CLAUDE.md").waitFor();
          if(width<700)await tap(text("更多 ⌄"));
          await tap(text("子代理"));await text("sample-helper").waitFor();
          await tap(text("Hooks"));await text("PreToolUse × 2").waitFor();
          await check("local-hooks");
          console.log("PASS auto scan, pager, search, review, install, duplicate, local MCP, instructions, hooks, subagents",width);
          continue;
        }
        if(maskOnly){
          await go("脱敏");await text("脱敏统计").waitFor();
          await go("脱敏密钥");await go("脱敏个人信息");
          const settings=await api("settings");
          assert.ok(settings.redact && settings.redactPersonal);
          await check("masking");
          await tap(text("今天"));await tap(text("30 天"));
          await go("查看脱敏明细");
          await text("回复中已还原").waitFor();
          assert.ok(!(await page.locator("body").innerText()).includes("V7wDz49KtP3Q"));
          await check("masking-details");
          await tap(text("自定义规则"));await tap(text("添加规则"));
          await page.getByLabel("规则名称").fill("SAMPLE");
          await page.getByLabel("匹配模式").fill("example_");
          await tap(text("保存规则"));await text("example_").waitFor();
          await tap(text("编辑"));await page.getByLabel("匹配模式").fill("example2_");
          await tap(text("保存规则"));await text("example2_").waitFor();
          await check("masking-rules");
          await tap(text("试一试"));
          await page.getByLabel("测试文本").fill("example2_Z12345678");
          await tap(text("预览结果"));await page.getByText(/{{SAMPLE_/).first().waitFor();
          await check("masking-preview");
          await tap(text("自定义规则"));await tap(text("移除"));await tap(text("确认移除"));
          await text("添加规则").waitFor();
          assert.deepEqual((await api("settings")).redactRules??[],[]);
          await go("脱敏个人信息");await go("脱敏密钥");
          await go("设置");await go("脱敏");await text("脱敏统计").waitFor();
          const off=await api("settings");
          assert.ok(!off.redact && !off.redactPersonal);
          continue;
        }
        await text("Claude Code").waitFor();
        assert.equal(await text("对比模式 · 独立数据").count(),0);
        const routeHeader=page.getByRole("button",{name:"路由组",exact:true});
        const checkCollapsed=async()=>{
          await routeHeader.scrollIntoViewIfNeeded();
          assert.equal(await routeHeader.getAttribute("aria-expanded"),"false");
          assert.ok(await text("＋ 添加路由组").isVisible());
          for (const hidden of ["暂无路由组","测试组","已改名","group/ui-group"])
            assert.equal(await text(hidden).count(),0,hidden);
        };
        await checkCollapsed();
        await tap(text("＋ 添加路由组"));
        await page.getByLabel("路由组名称",{exact:true}).waitFor();
        await tap(text("取消"));
        await checkCollapsed();
        await tap(routeHeader);
        await text("暂无路由组").scrollIntoViewIfNeeded();
        for(const hidden of ["配置方案","＋ 新增方案","实时路由决策","请求历史","自动路由组","三种标配模板"])
          assert.equal(await text(hidden).count(),0,hidden);
        await check("routing-empty");
        await tap(routeHeader);
        await checkCollapsed();
        await tap(text("＋ 添加路由组"));
        const name=page.getByLabel("路由组名称",{exact:true});
        const id=page.getByLabel("路由组 ID",{exact:true});
        await check("routing-editor");
        await name.fill("Daily Chat");
        assert.equal(await id.inputValue(),"daily-chat");
        await name.fill("测试组");
        assert.equal(await id.inputValue(),"route");
        await id.fill("ui-group");
        await go("local-qa/claude-sonnet-4-5");
        await tap(text("按权重"));
        const weight=page.getByLabel("成员权重 local-qa/claude-sonnet-4-5");
        await weight.fill("");
        await text("权重必须为正整数").waitFor();
        await weight.fill("3");
        await check("routing-weight");
        await tap(text("手动"));
        await text("● 当前指定成员").waitFor();
        await go("停用 local-qa/claude-sonnet-4-5");
        await text("请至少启用一个成员").waitFor();
        await go("启用 local-qa/claude-sonnet-4-5");
        await tap(text("高级选项"));
        await page.getByLabel("路由匹配模式").fill("local-qa/*");
        await check("routing-advanced");
        await tap(text("保存路由组"));
        await checkCollapsed();
        await check("routing-collapsed");
        await tap(text("＋ 添加路由组"));
        await name.waitFor();
        assert.equal(await text("测试组").count(),0);
        assert.equal(await page.getByText("路由组",{exact:true}).count(),1);
        const catalog=await api("groups");
        assert.ok(catalog.groups.some(g=>g.id==="ui-group"));
        assert.ok(!catalog.models.some(m=>String(m.id).startsWith("group/")));
        await tap(text("取消"));
        await checkCollapsed();
        await tap(routeHeader);
        await text("测试组").scrollIntoViewIfNeeded();
        assert.ok(piOverride.shownModels.includes('magpie-ts/group/ui-group'));
        assert.ok(piOverride.shownModels.includes('magpie-ts/local-qa/claude-sonnet-4-5'));
        assert.ok(!piOverride.shownModels.includes('existing/model'));
        assert.equal(await text("编辑").count(),0);
        await check("routing-groups");
        await tap(text("测试组"));
        await text("编辑").waitFor();
        await check("routing-expanded");
        await tap(routeHeader);
        await checkCollapsed();
        await tap(routeHeader);
        await text("测试组").waitFor();
        assert.equal(await text("编辑").count(),0);
        await tap(text("测试组"));
        await tap(text("编辑"));await name.fill("已改名");
        assert.equal(await id.inputValue(),"ui-group");
        assert.equal(await id.isEditable(),false);
        await tap(text("保存路由组"));
        await checkCollapsed();
        await tap(routeHeader);
        await text("已改名").waitFor();
        assert.equal(await text("删除").count(),0);
        assert.equal(piOverride.additionalModels.find(m=>m.id==="magpie-ts/group/ui-group")?.label,"已改名 · 路由组");
        await tap(text("已改名"));
        const savedGroup=(await api("groups")).groups.find(g=>g.id==="ui-group");
        assert.equal(savedGroup.name,"已改名");
        assert.equal(savedGroup.pick,"local-qa/claude-sonnet-4-5");
        assert.equal(savedGroup.weights[savedGroup.pick],3);
        await tap(text("删除"));await tap(text("取消"));
        await text("已改名").waitFor();
        await tap(text("删除"));await tap(text("确认删除路由组"));
        await checkCollapsed();
        await tap(routeHeader);
        await text("暂无路由组").waitFor();
        await tap(routeHeader);
        assert.equal((await api("groups")).groups.length,0);
        assert.ok(!piOverride.shownModels.includes('magpie-ts/group/ui-group'));
        assert.ok(piOverride.shownModels.includes('magpie-ts/local-qa/claude-sonnet-4-5'));
        assert.ok(!piOverride.additionalModels.some(m=>m.id==="magpie-ts/group/ui-group"));
        assert.deepEqual((await api("state")).profiles.map(p=>p.name),["Working"]);
        if(width!==1280){
          await text("Claude Code").scrollIntoViewIfNeeded();
          await check("agents");
          await go("Pi 模型");await text("搜索模型").or(page.getByPlaceholder("搜索模型或供应商")).first().waitFor();
          await check("model-picker");
          await tap(text("关闭"));
        }
        await go("Claude Code 会话");
        for(const on of [false,true]) {
          await go("显示插件会话");
          const reads=(await api('sessions/manage?agent=claude')).reads.found;
          assert.equal(reads.find(a=>a.agent==="claude").on,on);
          assert.equal(reads.find(a=>a.agent==="pi").on,true);
        }
        for(const host of [true,false]) {
          await go("读取本机会话");
          const reads=(await api("sessions/manage?agent=claude")).reads.found;
          assert.equal(reads.find(a=>a.agent==="claude").host,host);
          assert.equal(reads.find(a=>a.agent==="pi").host,false);
        }
        await check("sessions");
        await tap(page.locator('[aria-label^="展开会话 "]').first());
        await text("NEXT_OK").scrollIntoViewIfNeeded();
        await check("conversation");
        await tap(text("网关对话"));
        for(const on of [true,false]){
          await go("记录网关对话");
          assert.equal((await api("sessions/manage?agent=gateway")).recording,on);
        }
        await check("gateway-sessions");
        await tap(page.locator('[aria-label^="展开会话 "][aria-label*="NEXT_"]').first());
        await text("NEXT_OK").scrollIntoViewIfNeeded();
        await check("gateway-conversation");
        if(width!==1280){await tap(text("Pi"));await check("pi-sessions");}
        await go("模型");await text("全部模型").waitFor();await check("providers");
        await tap(text("全部模型"));await check("models");
        assert.equal(await text("路由").count(),0);
        await tap(text("网关"));await text("复制地址").waitFor();
        const secondary = page.getByText(/^(更多$|收起$|网络共享|网关密钥|展开接入示例|收起接入示例|暴露的模型 ·|最近请求 ·)/);
        assert.equal(await secondary.count(),0);
        await tap(text("复制地址"));
        assert.equal(await page.evaluate(()=>window.copied),"http://127.0.0.1:8888");
        await tap(text("刷新状态"));
        await text("网关 · 运行中").waitFor();
        assert.equal(await secondary.count(),0);
        await check("gateway");
        if(width===1280)continue;
        await go("资源库");await tap(page.getByText(/^技能库 \d+$/).first());await text("next-check").waitFor();await check("skills");
        await go("收藏技能 next-check");
        await go("取消收藏技能 next-check");
        await tap(text("MCP"));await text("next-test").waitFor();
        assert.equal(await page.getByText("next-test",{exact:true}).count(),1);
        await text("~/.claude.json").waitFor();
        await text("~/.pi/agent/mcp.json").waitFor();
        await text("编辑与分发").waitFor();
        await check("mcp");
        await tap(text("编辑与分发"));
        assert.equal(await page.getByLabel("MCP 命令").inputValue(),"true");
        await tap(text("关闭"));
        await tap(text("指令"));await check("instructions");
        await tap(text("更多 ⌄"));await tap(text("子代理"));await check("subagents");
        await tap(text("Hooks"));await check("hooks");
        await tap(text("RTK"));
        await text("更新 RTK ↗").waitFor();
        await page.getByLabel("RTK 图标",{exact:true}).first().waitFor();
        assert.equal(await page.getByText(/^本机 (子代理|Hooks) ·/).count(),0);
        assert.equal(await page.getByText(/^RTK rtk /i).count(),0);
        await check("rtk");
        await tap(text("Hooks"));
        assert.equal(await page.getByText(/^本机 Hooks ·/).count(),1);
        assert.equal(await text("更新 RTK ↗").count(),0);
        await go("用量");await check("usage");
        const chart=page.locator('[aria-label="用量柱状绘图区"]');
        await chart.waitFor();
        const moved=await chart.evaluate(e=>{
          for(let p=e.parentElement;p;p=p.parentElement) {
            if(/auto|scroll/.test(getComputedStyle(p).overflowX)&&p.scrollWidth>p.clientWidth){
              p.scrollLeft=p.scrollWidth;
              return p.scrollLeft>0;
            }
          }
          return false;
        });
        assert.ok(moved,"usage chart should scroll horizontally");
        assert.equal(await page.getByRole("tab",{name:"插件"}).count(),0);
        await go("回收站");await check("trash");
        await go("设置");
        assert.equal(await text("请求脱敏").count(),0);
        assert.equal(await text("打开脱敏").count(),0);
        assert.equal(await page.getByText(/^兼容性/).count(),0);
        await check("settings");
        await tap(text("English"));await text("Language").waitFor();
        await tap(text("简体中文"));await text("语言").waitFor();
        await check("language");
      }catch(e){
        console.log('PAGE', (await page.locator('body').innerText()).slice(0,520));
        await page.screenshot({path:join(out,'failure.png')});
        throw e;
      }finally{await page.close()}
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close()}
}
