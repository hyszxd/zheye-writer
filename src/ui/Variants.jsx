import React,{useState} from 'react'
import {Dialog,useApp,id,count,num,datestr,putChange} from './shared'
import {Diff} from './Diff'
import {Copy,Trash2,Plus,GitBranch,Check,PenLine,Columns2} from 'lucide-react'
import './variants.css'

// Only accept a replacement when the original can still be located unambiguously.
function target(ch,v){
  if(!v)return -1
  if(!v.origin)return ch.text===''?0:-1
  if(ch.text.startsWith(v.origin,v.from))return v.from
  const first=ch.text.indexOf(v.origin)
  return first>=0&&first===ch.text.lastIndexOf(v.origin)?first:-1
}
export function Variants(){
  const {book,ch,edit,selection,modal,toast,view}=useApp()
  const items=ch.variants||[]
  const [choice,select]=useState(items[0]?.id||'')
  const [review,compare]=useState(false),[remove,ask]=useState(false)
  const current=items.find(v=>v.id===choice)||items[0]
  const initial=selection.text&&view==='write'?selection.text:ch.text
  function create(fromOther=false){
    const v={id:id(),title:'试写 '+(items.length+1),origin:initial,from:selection.text&&view==='write'?selection.from:0,text:initial,time:Date.now()}
    if(fromOther&&current)Object.assign(v,{title:current.title+' · 副本',text:current.text,origin:current.origin,from:current.from})
    edit((b,c)=>{c.variants??=[];c.variants.unshift(v)})
    select(v.id);compare(false);ask(false)
  }
  function update(patch){
    edit((b,c)=>{const dst=c.variants.find(v=>v.id===current.id);Object.assign(dst,patch,{time:Date.now()})})
  }
  const at=target(ch,current)
  function accept(){
    if(at<0)return
    const next=ch.text.slice(0,at)+current.text+ch.text.slice(at+current.origin.length)
    edit((b,c)=>{if(ch.text===c.text)putChange(b,c,{text:next},{name:'采纳试写',detail:current.title+' · '+num(count(current.text))+' 字',snapshot:'采纳试写前'})})
    modal(null)
    toast('已采纳试写，原稿已留快照。其他试写仍然保留。')
  }
  return <Dialog width={1080} title="试写分支" footer={<>
    {remove?<><span className="danger">删除这份试写？正文保持不变。</span>
      <button className="btn" onClick={()=>ask(false)}>取消</button>
      <button className="btn danger" onClick={()=>{edit((b,c)=>{c.variants=c.variants.filter(v=>v.id!==current.id)});ask(false);compare(false);select('')}}>确认删除</button></>:<>
    {current&&<button className="btn danger" onClick={()=>ask(true)}><Trash2 size={14}/>删除试写</button>}
    <div className="spacer"/><button className="btn" onClick={()=>modal(null)}>返回正文</button>
    {current&&(review?<button className="btn primary" disabled={at<0||current.text===current.origin||!current.text.trim()} onClick={accept}>采纳到正文</button>:<button className="btn primary" onClick={()=>compare(true)}><Columns2 size={15}/>比对与采纳</button>)}
    </>}
  </>}>
    <div className="vr-grid">
      <aside>
        <button className="btn" onClick={()=>create()}><Plus size={15}/>{view==='write'&&selection.text?'从选段新建':'从本章新建'}</button>
        <div className="vr-list">{items.map(v=><button key={v.id} className={v.id===current.id?'highlight':''} onClick={()=>{select(v.id);ask(false);compare(false)}}><strong>{v.title||'未命名试写'}</strong><small>{datestr(v.time)} · {num(count(v.text))} 字</small></button>)}</div>
        <p>试写自动保存在本书。只在采纳后计入正文字数和交稿文件。</p>
      </aside>
      {current?<section>
        <div className="vr-controls">
          <input aria-label="试写标题" className="field" maxLength={80} value={current.title} onChange={e=>update({title:e.target.value})}/>
          <button className="btn" onClick={()=>create(true)}><GitBranch size={15}/>再写一版</button>
          <button className="btn" onClick={async()=>{try{await navigator.clipboard.writeText(current.text);toast('已复制试写稿')}catch{toast('请手动复制')}}}><Copy size={15}/>复制</button>
          {review&&<button className="btn" onClick={()=>compare(false)}><PenLine size={14}/>继续改</button>}
        </div>
        {at<0&&<p className="vr-warning">原文已变或无法唯一定位。为保护正文，这份试写仅供对照和复制。</p>}
        {review?<div className="vr-diff"><Diff before={current.origin} after={current.text}/></div>:
          <textarea key={current.id} className="vr-text" aria-label="试写内容" value={current.text} onChange={e=>update({text:e.target.value})} placeholder="这里的改动不会写入正文…"/>}
      </section>:<div className="empty"><GitBranch size={30}/><b>试试另一种写法</b><p>可以选中一段再来试写，也可以直接用整章开一个分支。</p>
        <button className="btn primary" onClick={()=>create()}>新建第一份试写</button></div>}
    </div>
  </Dialog>
}
