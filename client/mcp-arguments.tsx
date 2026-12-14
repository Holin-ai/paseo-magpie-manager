import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { flow, Tabs, type Colors } from './controls';

export function McpArguments({colors,value,change}:{colors:Colors;value:string;change:(value:string)=>void}) {
  const [mode,setMode]=useState('fields');
  let args:string[]|undefined;
  try {
    const parsed=JSON.parse(value);
    if(Array.isArray(parsed)&&parsed.every(item=>typeof item==='string')) args=parsed;
  } catch {}
  const input={color:colors.text,backgroundColor:colors.pill,padding:12,borderRadius:8};
  return <View style={{gap:8}}>
    <Tabs colors={colors} items={[["fields","参数"],["json","JSON"]]} active={mode} select={setMode}/>
    {mode==='json'||!args?<>
      <TextInput accessibilityLabel="MCP 参数 JSON" value={value} onChangeText={change} multiline style={input}/>
      {!args&&<Text style={{color:colors.red}}>请输入字符串数组后切换到参数列表</Text>}
    </>:<>
      {args.map((arg,index)=><View key={index} style={flow}>
        <TextInput accessibilityLabel={`参数 ${index+1}`} value={arg} style={{...input,flex:1}} autoCapitalize="none" onChangeText={text=>change(JSON.stringify(args?.map((item,position)=>index===position?text:item)))}/>
        <Pressable onPress={()=>change(JSON.stringify(args?.filter((_,position)=>index!==position)))} style={{padding:10}}><Text style={{color:colors.red}}>移除</Text></Pressable>
      </View>)}
      <Pressable onPress={()=>change(JSON.stringify([...(args??[]),'']))} style={{padding:10}}><Text style={{color:colors.purple}}>＋ 添加参数</Text></Pressable>
    </>}
  </View>;
}
