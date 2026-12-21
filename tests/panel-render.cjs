// Exercise the actual React components against a disposable Paseo daemon.
// Only the native view primitives and the Paseo client shell are simulated.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const ts = require("typescript");
const React = require("react");
const { create, act } = require("react-test-renderer");
const { QueryClient, QueryClientProvider } = require("@tanstack/react-query");
const pause = ms => new Promise(resolve => setTimeout(resolve,ms));

module.exports = async function renderPages(invoke) {
  const handlers = new Map();
  const inflight = new Set();
  const failures = [];
  let local,skills;
  const useRpc = contract => {
    if (!handlers.has(contract.name)) handlers.set(contract.name,input=>{
      const call = invoke(contract.name,contract.input.parse(input)).then(data=>{
        if (data.ok===false) failures.push(contract.name+" "+input.path);
        if(contract.name==="magpie-ts.local-resources")local=data;
        if(contract.name==="magpie-ts.local-skills")skills=data;
        return contract.output.parse(data);
      });
      inflight.add(call);
      call.then(()=>inflight.delete(call),()=>inflight.delete(call));
      return call;
    });
    return handlers.get(contract.name);
  };
  const previous = Module._load;
  const previousTs = require.extensions[".ts"];
  const previousTsx = require.extensions[".tsx"];
  const views = ["View","Text","TextInput","Pressable","ActivityIndicator","ScrollView","Switch","Image","Modal"];
  Module._load = function(name,...args) {
    if(name==="react-native") return {
      ...Object.fromEntries(views.map(id=>[id,id])),
      useWindowDimensions:()=>({width:360,height:800}),Platform:{OS:'web'},KeyboardAvoidingView:'View',
    };
    if(name==="@getpaseo/plugin/client") return {useRpc};
    if(name==="@getpaseo/plugin/client/ui") return {Icon:"Icon",SidebarRow:"SidebarRow"};
    return previous.call(this,name,...args);
  };
  require.extensions[".ts"]=require.extensions[".tsx"]=(mod,fileName)=>{
    const output = ts.transpileModule(fs.readFileSync(fileName,"utf8"),{
      fileName, compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}
    });
    mod._compile(output.outputText,fileName);
  };
  const contributions={};
  try {
    let startup;
    require("../index.client.tsx").default({
      ...Object.fromEntries(["addScreen","addWorkspacePanel","addCommandCenterItem","addSidebarHeaderItem"]
        .map(name=>[name,c=>{contributions[name]=c}])),
      rpc(contract, input) {
        assert.equal(contract.name, "magpie-ts.pi.reconcile");
        return startup = useRpc(contract)(input);
      },
    });
    assert.equal((await startup).ok, true);
  } finally {
    Module._load=previous;
    require.extensions[".ts"]=previousTs;
    if(previousTsx) require.extensions[".tsx"]=previousTsx;
    else delete require.extensions[".tsx"];
  }
  assert.equal(Object.keys(contributions).length,4);
  assert.equal(contributions.addScreen.id,"paseo-magpie-manager");
  global.IS_REACT_ACT_ENVIRONMENT=true;
  async function settle(){
    for(let i=0;i<8;i++){
      await act(async()=>{ await Promise.all([...inflight]); await pause(15); });
      if(!inflight.size) return;
    }
    throw Error("Panel did not settle");
  }
  for(const [width,surface0] of [[360,"#171717"],[1280,"#ffffff"]]){
    const query=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});
    const theme={colors:{surface0}};
    let panel;
    try {
      await act(async()=>{panel=create(React.createElement(QueryClientProvider,{client:query},
          React.createElement(contributions.addScreen.Component,{theme})));});
      await settle();
      await act(async()=>panel.root.findAllByType("View")[0].props.onLayout({nativeEvent:{layout:{width}}}));
      for(const label of ["Agent","模型","资源库","会话","用量","脱敏","回收站","设置"]){
        const button=panel.root.findAllByType("Pressable").find(b=>b.props.accessibilityLabel===label);
        assert.ok(button,label);
        await act(async()=>button.props.onPress());
        await settle();
        const text=panel.root.findAllByType("Text").map(t=>t.children.join("")).join(" ");
        assert.ok(!text.includes("对比模式 · 独立数据"),label);
        assert.doesNotMatch(text,/Magpie 本体|检查 Magpie 更新|网页插件目录|web-key|magpie plugin add/);
        if(label==="Agent"){
          const header=panel.root.findByProps({accessibilityLabel:"路由组"});
          assert.equal(header.props.accessibilityState.expanded,false);
          assert.ok(text.includes("＋ 添加路由组"),label);
          assert.doesNotMatch(text,/暂无路由组|配置方案|新增方案|实时路由决策|自动路由组|三种标配模板/);
        }
        if(label==="资源库"){
          assert.ok(text.includes("本机技能"));
          assert.ok(skills && local,"Expected automatic local scans");
          const mcp=panel.root.findAllByType("Pressable").find(b=>b.props.accessibilityRole==="tab" &&
            b.findAllByType("Text").some(t=>t.children.join("")==="MCP"));
          assert.ok(mcp);
          await act(async()=>mcp.props.onPress());
          await settle();
          const content=panel.root.findAllByType("Text").map(t=>t.children.join("")).join(" ");
          const names=new Set(local.items.filter(i=>i.kind==="servers").map(i=>i.name.trim()));
          const count=names.size;
          for(const name of names)assert.equal(panel.root.findAllByType("Text").filter(t=>t.children.join("")===name).length,1);
          assert.ok(content.includes("本机 MCP · "+count),"Local MCP count");
          console.log("PASS automatic local scans",width,skills.items.length,"skills",count,"MCP entries");
        }
        if(label==="脱敏")assert.ok(text.includes("脱敏统计"),text);
        if(label==="设置")assert.doesNotMatch(text,/请求脱敏|打开脱敏|兼容性/);
        assert.deepEqual(failures,[],label);
        assert.equal(panel.root.findAllByType("Text").filter(t=>t.props.accessibilityRole==="alert").length,0,label);
      }
      assert.equal(panel.root.findAllByType("Pressable").filter(b=>b.props.accessibilityLabel==="插件").length,0);
      console.log("PASS panel components, 8 pages, width",width,surface0);
    } finally {
      if(panel) await act(async()=>panel.unmount());
      query.clear();
    }
  }
};
