import {strict as assert} from 'node:assert';
const {pluginInfo,pageUrlFor}=await import("../server/plugins.ts");
const spec="/tmp/example";
const entry=await pluginInfo({spec,page:{title:"Example"},off:true,options:{servicePort:3999}},
  [{spec,id:"test",name:"Test",models:8,signedIn:true},{spec:"other",id:"other",name:"Other",models:0,signedIn:false}]);
assert.equal(entry.name,"Example");
assert.equal(entry.enabled,false);
assert.equal(entry.providers.length,1);
assert.equal(entry.providers[0].models,8);
assert.equal(entry.providers[0].signedIn,true);
assert.equal(entry.page?.url,"http://127.0.0.1:3999/");
assert.equal(entry.page?.up,false);
assert.equal((await pluginInfo({spec},[])).page,null);
for(const bad of [null,undefined,0,-1,70000,NaN,Infinity,1.5])assert.equal(pageUrlFor(bad),null);
console.log("PASS Magpie TS community providers, login state and local service ports");
