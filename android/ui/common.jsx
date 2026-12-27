import React,{useContext,useState,useRef,useEffect} from 'react'
import {ArrowLeft,ChevronRight,ChevronDown,X,Check,Plus} from 'lucide-react'
import {all,count,day,newBook,chapter,id,num} from '../../src/ui/shared'
import {request} from './bridge.mjs'
import {transportBook} from '../../src/ui/local-book.mjs'
export const Context=React.createContext(null)
export const usePhone=()=>useContext(Context)
export const human=t=>new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
export const total=b=>all(b).reduce((n,c)=>n+count(c.text),0)
export function Action({label,icon:I,children,size=21,...props}){
  return <button type="button" className="act" title={label} aria-label={label} {...props}>{I&&<I size={size}/>}{children}</button>
}
export function Top({title,sub,children,onBack}){
  const {back}=usePhone()
  return <header className="top"><Action label="返回" icon={ArrowLeft} onClick={onBack||back}/><div className="grow"><b className="cut">{title}</b>{sub&&<small className="cut">{sub}</small>}</div>{children}</header>
}
export function Line({icon:I,label,sub,end,arrow=true,onClick,...rest}){
  return <button className="item" onClick={onClick} {...rest}>
    {I&&<span className="itemIcon"><I size={19}/></span>}<span className="grow"><b>{label}</b>{sub&&<small>{sub}</small>}</span>
    {end}{arrow&&<ChevronRight size={17}/>}</button>
}
export function Picker({value,options,onChange,label}){
  return <span className="picker"><select value={value} aria-label={label} onChange={e=>onChange(e.target.value)}>
    {options.map(([v,text])=><option key={v} value={v}>{text}</option>)}</select><ChevronDown size={16}/></span>
}
export function Sheet({title,children,close}){
  const {sheet}=usePhone()
  const dismiss=close||(()=>sheet(null))
  return <div className="overlay" onClick={e=>{if(e.target===e.currentTarget)dismiss()}}>
    <section className="sheet" role="dialog" aria-label={title}>
      <div className="sheetH"><h3>{title}</h3><Action icon={X} label="关闭" onClick={dismiss}/></div>{children}
    </section>
  </div>
}
export function Ask({title,description,button='确认',action}){
  const {sheet}=usePhone()
  return <Sheet title={title}><p className="hint">{description}</p>
    <div className="row buttons"><button className="button grow" onClick={()=>sheet(null)}>取消</button><button className="button primary grow" onClick={()=>{sheet(null);action()}}>{button}</button></div>
  </Sheet>
}
export function Naming({title,initial='',action,button='确定',placeholder='输入名称'}){
  const {sheet}=usePhone(),[val,set]=useState(initial)
  return <Sheet title={title}><form onSubmit={e=>{e.preventDefault();if(val.trim()){sheet(null);action(val.trim())}}}>
    <input autoFocus className="field" maxLength={120} value={val} placeholder={placeholder} onChange={e=>set(e.target.value)}/>
    <button className="button primary wide" disabled={!val.trim()} type="submit">{button}</button>
  </form></Sheet>
}
export function NewBook({editing}){
  const {sheet,change,go}=usePhone()
  const [title,type]=useState(editing?.title||''),[author,set]=useState(editing?.author||'')
  const save=()=>{
    if(!title.trim())return
    sheet(null)
    change(db=>{
      if(editing){editing.title=title.trim();editing.author=author.trim();editing.updated=Date.now()}
      else{const b=newBook(title.trim(),author.trim());db.books.unshift(b);db.active=b.id}
    },true)
    if(!editing)go('write')
  }
  return <Sheet title={editing?'作品信息':'新建作品'}>
    <label>书名<input className="field" placeholder="给故事起个名字" value={title} maxLength={120} autoFocus onChange={e=>type(e.target.value)}/></label>
    <label>作者<input className="field" placeholder="笔名（可选）" value={author} maxLength={80} onChange={e=>set(e.target.value)}/></label>
    <button className="button primary wide" disabled={!title.trim()} onClick={save}>{editing?'保存':'开始写作'}</button>
  </Sheet>
}
export function newChapterDialog({book,change,go,sheet},vol){
  const ordinal=all(book).length+1
  const group=vol||book.volumes.find(v=>v.chapters.some(c=>c.id===book.active))||book.volumes.at(-1)
  sheet(<Naming title={'新建章节 · '+group.title} initial={'第'+ordinal+'章 '} button="开始写作" action={title=>{
    change(()=>{const c=chapter(title);group.chapters.push(c);book.active=c.id;book.updated=Date.now()},true);go('write')
  }}/>)
}
export function fileText(b){
  return ['《'+b.title+'》',b.author?'作者：'+b.author:'',...b.volumes.flatMap(v=>[v.title==='正文'?'':v.title,...v.chapters.flatMap(c=>[c.title,c.text])])].filter(Boolean).join('\n\n')
}
export function splitText(name,raw){
  const source=raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
  const title=source.match(/^\s*《([^》\n]+)》\s*\n/)?.[1]||name.replace(/\.(txt|md)$/i,'')||'导入作品'
  const heads=[...source.matchAll(/^(?:#{1,4}[ \t]+)?(第[0-9一二三四五六七八九十百千零两〇０-９]+[章回节](?:[ \t　][^\n]{0,65})?)[ \t]*$/gm)]
  if(!heads.length)return newBook(title,'',[{title:'正文',chapters:[{title:'第一章',text:source}]}])
  const body=heads.map((h,i)=>({title:h[1].trim(),text:source.slice(h.index+h[0].length,heads[i+1]?.index).replace(/^\n+/,'').replace(/\n+$/,'')}))
  const pre=source.slice(0,heads[0].index).trim().replace(/^《[^》\n]+》\s*/,'')
  if(pre)body.unshift({title:'卷首语',text:pre})
  return newBook(title,'',[{title:'正文',chapters:body}])
}
export function ExportBook({target}){
  const {toast,sheet,flush}=usePhone()
  async function emit(action,format){
    try{
      flush()
      const data={title:target.title,format}
      if(format==='txt')data.text=fileText(target)
      else data.book=transportBook(target)
      await request(action,data);sheet(null)
      if(action==='export')toast('已导出作品')
    }catch(e){toast(e.message)}
  }
  return <Sheet title={'导出 · '+target.title}>
    <Line label="保存整书备份" sub="包含设定、历史和试写，.zheye 文件未加密" onClick={()=>emit('export','zheye')}/>
    <Line label="导出 TXT 正文" sub="保留卷章顺序，不带批注和历史" onClick={()=>emit('export','txt')}/>
    <Line label="分享整书文件" sub="可选系统蓝牙或附近分享，视设备支持而定" onClick={()=>emit('share','zheye')}/>
    <Line label="分享 TXT 正文" sub="请选择可信的接收方" onClick={()=>emit('share','txt')}/>
  </Sheet>
}
