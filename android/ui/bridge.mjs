if(!crypto.randomUUID)crypto.randomUUID=()=>{
  const b=crypto.getRandomValues(new Uint8Array(16))
  b[6]=b[6]&15|64
  b[8]=b[8]&63|128
  return Array.from(b,(x,i)=>([4,6,8,10].includes(i)?'-':'')+x.toString(16).padStart(2,'0')).join('')
}
if(!Array.prototype.at)Object.defineProperty(Array.prototype,'at',{value:function(k){return this[k<0?this.length+k:k]}})
if(!window.structuredClone)window.structuredClone=x=>JSON.parse(JSON.stringify(x))
let seq=0
const pending=new Map()
export const request=(action,args={})=>new Promise((ok,no)=>{
  const id=String(++seq)
  pending.set(id,{ok,no})
  try{window.Native.call(id,action,JSON.stringify(args))}
  catch(e){pending.delete(id);no(Error('此操作需要安卓客户端。'))}
})
window.nativeReply=(id,ok,payload)=>{
  const p=pending.get(String(id))
  if(!p)return
  pending.delete(String(id))
  if(ok)p.ok(payload)
  else p.no(Error(String(payload||'操作失败')))
}
window.nativeEvent=(type,payload)=>window.dispatchEvent(new CustomEvent('zye-'+type,{detail:payload}))
export function load(){
  if(!window.Native)throw Error('请使用折页行舟 Android 客户端打开。')
  const raw=window.Native.load()
  const data=raw?JSON.parse(raw):{version:1,active:'',books:[],trash:[],prefs:{}}
  if(data.nativeError)throw Error(data.nativeError)
  if(!Array.isArray(data.books)||data.version!==1)throw Error('书架格式不兼容，已停止自动保存。')
  return data
}
export function persist(data){
  const message=window.Native.save(JSON.stringify(data))
  if(message)throw Error(message)
}
