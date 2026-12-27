import React,{useContext,useState,useEffect,useRef} from 'react'
import {X,Check,ChevronDown} from 'lucide-react'

export const ctx=React.createContext(null)
export const useApp=()=>useContext(ctx)
export const id=()=>crypto.randomUUID()
export const day=(date=new Date())=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')
export const count=s=>(s||'').replace(/\s/gu,'').replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g,'a').length
export const num=n=>n.toLocaleString('zh-CN')
export const all=b=>b.volumes.flatMap(v=>v.chapters)
export const active=d=>d.books.find(b=>b.id===d.active)||d.books[0]
export const current=b=>all(b).find(c=>c.id===b.active)||all(b)[0]
export const datestr=t=>new Date(t).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
export const bookCount=b=>all(b).reduce((n,c)=>n+count(c.text),0)
export const chinese=n=>{
  if(!n)return '零'
  if(n>=10000)return n
  return String(n).split('').map((x,i,a)=>+x?'零一二三四五六七八九'[+x]+' 十百千'[a.length-i-1].trim():'零').join('').replace(/零+/g,'零').replace(/零$/,'').replace(/^一十/,'十')
}
export const chapter=(title='第一章',text='')=>({id:id(),title,text,history:[],summary:''})
export function newBook(title='未命名作品',author='',volumes=[{title:'正文',chapters:[chapter()]}]){
  const vols=volumes.map(v=>({id:id(),title:v.title,chapters:v.chapters.map(c=>chapter(c.title,c.text))}))
  if(!vols.some(v=>v.chapters.length))vols[0].chapters.push(chapter())
  return {id:id(),title,author,outline:'',notes:[],daily:{},volumes:vols,updated:Date.now(),active:vols.flatMap(v=>v.chapters)[0].id}
}
import {checkpoint,record,moveTo} from './timeline.mjs'
export function putChange(b,c,patch,options={}){
  const old=c.text
  if(options.snapshot)checkpoint(c,options.snapshot,true)
  else if(c.text&&(!c.history?.length||Date.now()-c.history[0].time>=10*60*1000))checkpoint(c,'自动快照')
  record(c,patch,options)
  if(c.text!==old)account(b,c,old)
}
export function travel(b,c,index){
  const old=c.text
  moveTo(c,index)
  if(c.text!==old)account(b,c,old)
}
function account(b,c,old){
  const d=day()
  b.daily[d]=(b.daily[d]||0)+count(c.text)-count(old)
}
export function write(b,c,text,reason,extra={}){
  if(text===c.text)return
  putChange(b,c,{text},reason?{name:reason.replace(/前$/,''),snapshot:reason,...extra}:{group:'typing',...extra})
}
export function discard(data,item){
  data.trash??=[]
  data.trash.unshift({...item,id:id(),time:Date.now()})
  data.trash.length=Math.min(30,data.trash.length)
}
export const fontOptions=[
  ['serif','宋体','"Noto Serif SC","Source Han Serif SC","SimSun",serif'],
  ['sans','微软雅黑','"Microsoft YaHei UI",sans-serif'],
  ['kai','楷体','KaiTi, STKaiti, serif'],['fang','仿宋','FangSong, serif']
]
export const defaults={dark:false,font:'serif',size:18,leading:1.95,goal:3000,indent:false,double:true,model:'deepseek-flash',thinking:false,closeAction:'exit'}
export function Icon({label,icon:I,size=17,className='',...props}){
  return <button type="button" title={label} aria-label={label} className={'icon '+className} {...props}><I size={size}/></button>
}
export function Dialog({title,children,width=440,close,footer}){
  const {modal:setModal}=useApp()
  const ref=useRef()
  useEffect(()=>{
    const el=ref.current
    el.showModal()
    const input=el.querySelector('[data-start]')
    if(input){input.focus();input.select?.()}
    return ()=>el.close()
  },[])
  const exit=()=>close?close():setModal(null)
  return <dialog ref={ref} style={{width}} onCancel={e=>{e.preventDefault();exit()}} onMouseDown={e=>{if(e.target===ref.current){const r=ref.current.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)exit()}}}>
    <div className="dialogHead"><h2>{title}</h2><Icon label="关闭" icon={X} onClick={exit}/></div>
    <div className="dialogBody">{children}</div>
    {footer&&<div className="dialogFoot">{footer}</div>}
  </dialog>
}
export function InputBox({title,initial='',placeholder,onSubmit,button='确定',extra}){
  const {modal}=useApp()
  const [value,set]=useState(initial)
  return <Dialog title={title} footer={<><button className="btn" onClick={()=>modal(null)}>取消</button><button className="btn primary" disabled={!value.trim()} form="single" type="submit">{button}</button></>}>
  <form id="single" onSubmit={e=>{e.preventDefault();if(value.trim()){modal(null);onSubmit(value.trim())}}}>
    <input data-start maxLength={120} className="field" placeholder={placeholder} value={value} onChange={e=>set(e.target.value)}/>{extra}</form></Dialog>
}
export function Menu({trigger,children,className='',align='right',label}){
  const [open,set]=useState(false)
  const ref=useRef()
  useEffect(()=>{
    if(!open)return
    const click=e=>{if(!ref.current?.contains(e.target))set(false)}
    const esc=e=>{if(e.key==='Escape'){e.stopPropagation();set(false)}}
    window.addEventListener('pointerdown',click,true);window.addEventListener('keydown',esc,true)
    return ()=>{window.removeEventListener('pointerdown',click,true);window.removeEventListener('keydown',esc,true)}
  },[open])
  return <div ref={ref} className={'menu '+(open?'opened ':'')+className}>
    <button className="trigger" aria-expanded={open} aria-label={label} title={label} onClick={()=>set(!open)}>{trigger}</button>
    {open&&<div className={'popover '+align}>{typeof children==='function'?children(()=>set(false)):<div onClick={()=>set(false)}>{children}</div>}</div>}
  </div>
}
export function Option({icon:I,children,active=false,...props}){
  return <button className={'option '+(active?'highlight':'')} {...props}>{I&&<I size={16}/>}{children}{active&&<Check size={14} className="right"/>}</button>
}
export function Select({value,onChange,options,...props}){
  return <div className="select"><select value={value} onChange={e=>onChange(e.target.value)} {...props}>
    {options.map(([v,t])=><option value={v} key={v}>{t}</option>)}</select><ChevronDown size={14}/></div>
}
