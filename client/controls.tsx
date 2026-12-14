import { Pressable, Text, View } from 'react-native';

export type Colors = { text:string; muted:string; line:string; pill:string; card:string; green:string; purple:string; red:string };
export const flow = { flexDirection:'row', alignItems:'center', flexWrap:'wrap', gap:8 } as const;
export const heading = (colors:Colors) => ({ color:colors.text, fontSize:16, fontWeight:'600' as const });
export const surface = (colors:Colors) => ({ backgroundColor:colors.card, borderColor:colors.line, borderWidth:1, borderRadius:14, padding:16, gap:12 });
export function Tabs({items,active,select,colors,disabled}: {items:string[][];active:string;select:(id:string)=>void;colors:Colors;disabled?:boolean}) {
  return <View style={{...flow,gap:4}}>{items.map(([id,title]) => <Pressable key={id} accessibilityRole="tab" accessibilityState={{selected:active===id}}
    disabled={disabled} onPress={()=>select(id)} style={{paddingHorizontal:11,minHeight:38,justifyContent:'center',borderRadius:9,backgroundColor:active===id?colors.purple+'20':'transparent'}}>
    <Text style={{fontSize:13,fontWeight:active===id?'600':'400',color:active===id?colors.purple:colors.muted}}>{title}</Text>
  </Pressable>)}</View>;
}
