import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {BookOpen,Check,ChevronLeft,ChevronRight,Headphones,LockKeyhole,Minus,Pause,Play,Plus,Square,Unlock} from 'lucide-react'
import {useApp,Dialog,Select,Menu,Icon,all,num,count,fontOptions} from './shared'
import './locked-reader.css'

export function UnlockReading({unlock}){
  const {modal}=useApp()
  return <Dialog title="退出锁定阅读？" width={430} footer={<>
    <button className="btn" onClick={()=>modal(null)}>继续阅读</button>
    <button className="btn primary" onClick={()=>{modal(null);unlock()}}><Unlock size={15}/>确认解锁</button>
  </>}>
    <p className="explain">解锁后将回到当前章节的写作界面，可以修改标题和正文。</p>
  </Dialog>
}

function Layout(){
  const {prefs,setting}=useApp()
  const current=prefs.dark?'night':prefs.paper||'white'
  return <Menu className="lr-layout" label="阅读排版" trigger={<><span className="aa">Aa</span>阅读排版</>}>
    {()=> <div className="lr-options">
      <div>字号<div className="stepper">
        <Icon label="减小字号" icon={Minus} disabled={prefs.size<=14} onClick={()=>setting({size:prefs.size-1})} size={15}/>
        <b>{prefs.size}</b>
        <Icon label="增大字号" icon={Plus} disabled={prefs.size>=32} onClick={()=>setting({size:prefs.size+1})} size={15}/>
      </div></div>
      <div>行距<Select aria-label="阅读行距" options={[[1.55,'紧凑'],[1.95,'舒适'],[2.3,'宽松']]} value={prefs.leading} onChange={value=>setting({leading:+value})}/></div>
      <div>字体<Select aria-label="阅读字体" options={fontOptions} value={prefs.font} onChange={font=>setting({font})}/></div>
      <div>纸色</div>
      <div className="lr-colors">{[['white','白纸'],['cream','暖纸'],['green','浅竹'],['night','夜间']].map(([key,text])=>
        <button key={key} aria-label={text} aria-pressed={current===key} onClick={()=>setting(key==='night'?{dark:true}:{paper:key,dark:false})}>
          <i className={'lr-swatch '+key}>{current===key&&<Check size={16}/>}</i>{text}
        </button>)}</div>
    </div>}
  </Menu>
}

export function LockedReader(){
  const {book,ch,edit,reader,askUnlock,prefs}=useApp()
  const sections=all(book),i=sections.findIndex(x=>x.id===ch.id)
  const [progress,percent]=useState(0)
  const scroll=useRef(null)
  function turn(id){
    if(!id||id===ch.id)return
    reader.stop()
    edit(b=>{b.active=id},false)
  }
  function measure(){
    const view=scroll.current
    if(!view)return
    const range=view.scrollHeight-view.clientHeight
    percent(range>0?Math.round(Math.min(1,Math.max(0,view.scrollTop/range))*100):100)
  }
  useLayoutEffect(()=>{
    const view=scroll.current
    view.scrollTop=0
    view.focus({preventScroll:true})
    measure()
    const observer=new ResizeObserver(measure)
    observer.observe(view);observer.observe(view.firstElementChild)
    return ()=>observer.disconnect()
  },[ch.id])
  useEffect(()=>{
    const keys=e=>{
      if(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey||e.isComposing||
        document.querySelector('dialog[open],.lr-layout.opened')||e.target.closest('select,input,textarea'))return
      const view=scroll.current
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
        e.preventDefault()
        if(!e.repeat)turn(sections[i+(e.key==='ArrowLeft'?-1:1)]?.id)
      }else if(e.key==='PageDown'||e.key==='PageUp'){
        e.preventDefault()
        view.scrollBy(0,view.clientHeight*.88*(e.key==='PageDown'?1:-1))
      }else if(e.key==='Home'||e.key==='End'){
        e.preventDefault()
        view.scrollTop=e.key==='Home'?0:view.scrollHeight
      }
    }
    window.addEventListener('keydown',keys)
    return ()=>window.removeEventListener('keydown',keys)
  })
  return <main className="locked-reader" aria-label="锁定阅读">
    <div className="lr-bar">
      <span className="lr-label"><LockKeyhole size={15}/>只读</span>
      <Select aria-label="选择章节" value={ch.id} options={sections.map(c=>[c.id,c.title||'未命名章节'])} onChange={turn}/>
      <span className="lr-tally">{i+1} / {sections.length}</span>
      <div className="spacer"/>
      {reader.status?<div className="lr-speech">
        <Headphones size={16}/><small>{reader.current.join(' / ')}</small>
        <Icon label={reader.status==='paused'?'继续朗读':'暂停朗读'} icon={reader.status==='paused'?Play:Pause} onClick={reader.toggle} size={15}/>
        <Icon label="停止朗读" icon={Square} onClick={reader.stop} size={14}/>
      </div>:<button className="txt" title="朗读本章  F9" onClick={()=>reader.start('chapter')}><Headphones size={17}/>朗读本章</button>}
      <Layout/>
      <button className="btn" title="解锁编辑  F10 / Esc" onClick={askUnlock}><Unlock size={15}/>解锁编辑</button>
    </div>
    <div className="lr-track" aria-hidden="true"><span style={{width:progress+'%'}}/></div>
    <div className="locked-scroll" tabIndex={0} ref={scroll} onScroll={measure} aria-label="阅读区域">
      <div className="lr-page">
        <div className="lr-meta"><BookOpen size={15}/><span>{book.title}</span><i/>本章 {num(count(ch.text))} 字</div>
        <h1>{ch.title||'未命名章节'}</h1>
        <article className="locked-text">{ch.text||<span className="muted">本章还没有正文。</span>}</article>
        <div className="lr-end" aria-hidden="true"><i/>◆<i/></div>
      </div>
    </div>
    <footer className="lr-bar lr-foot">
      <button className="txt" title="上一章  ←" disabled={!i} onClick={()=>turn(sections[i-1]?.id)}><ChevronLeft size={16}/>上一章</button>
      <span>本章 {progress}%</span>
      <button className="txt" title="下一章  →" disabled={i>=sections.length-1} onClick={()=>turn(sections[i+1]?.id)}>下一章<ChevronRight size={16}/></button>
    </footer>
  </main>
}
