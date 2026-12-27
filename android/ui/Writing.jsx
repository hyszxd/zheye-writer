import React,{useState,useEffect,useRef,useLayoutEffect} from 'react'
import {LockKeyhole,Headphones,X,ArrowLeft,ChevronDown,Undo2,Redo2,Check,CheckCheck,History,Clock3,BookOpen,Eye,Ellipsis,Plus,Quote,PenLine,Bookmark,Lightbulb,Sun,Moon,Type,Volume2,List,ChevronLeft,ChevronRight,FolderOpen,FilePlus2,Send,ArrowRight,NotebookPen,ClipboardPen,ScanText,GitBranch,StopCircle,Search,Feather,TriangleAlert,Flag,BookMarked,Maximize2,Minimize2} from 'lucide-react'
import {usePhone,Action,Line,Top,Sheet,Ask,Picker,Naming,ExportBook,human,newChapterDialog} from './common'
import {NoteEdit} from './Library'
import {request} from './bridge.mjs'
import {all,current,count,num,id,putChange,travel} from '../../src/ui/shared'
import {getTrack,stateAt,checkpoint,capture} from '../../src/ui/timeline.mjs'
import {Diff} from '../../src/ui/Diff'

export function Appearance(){
  const {prefs,setting}=usePhone()
  return <Sheet title="阅读与排版">
    <div className="paper-list">{[['white','白纸'],['warm','暖杏'],['mint','青瓷'],['night','夜读']].map(([k,title])=>
      <button className={k} key={k} aria-pressed={prefs.dark?k==='night':k===prefs.paper} onClick={()=>setting(k==='night'?{dark:true}:{paper:k,dark:false})}>字<small>{title}</small></button>)}</div>
    <div className="fieldRow">字号<div className="adjust"><button onClick={()=>setting({size:Math.max(15,prefs.size-1)})}>A−</button>{prefs.size}<button onClick={()=>setting({size:Math.min(32,prefs.size+1)})}>A+</button></div></div>
    <div className="fieldRow">行距<Picker label="行距" value={prefs.leading} onChange={v=>setting({leading:+v})} options={[[1.6,'紧凑'],[1.95,'舒适'],[2.35,'宽松']]}/></div>
    <div className="fieldRow">字体<Picker label="字体" value={prefs.font} onChange={v=>setting({font:v})} options={[['sans-serif','系统黑体'],['serif','系统衬线']]}/></div>
    <label className="fieldRow">回车自动缩进<input type="checkbox" checked={prefs.indent} onChange={e=>setting({indent:e.target.checked})}/></label>
    <div className="fieldRow">朗读语速<Picker label="语速" value={prefs.rate} onChange={v=>setting({rate:+v})} options={[.7,.85,1,1.15,1.3,1.5,1.8].map(r=>[r,r+' 倍'])}/></div>
  </Sheet>
}
export function MarkSheet({kind='回头改',from=0,to=0}){
  const {ch,book,change,sheet,toast}=usePhone()
  const [type,set]=useState(kind),[text,input]=useState('')
  const pos=Math.min(from,ch.text.length),at=from===to?Math.max(0,pos-15):pos
  const quote=ch.text.slice(at,from===to?pos+25:Math.min(pos+400,to))
  function save(){
    const entry={id:id(),time:Date.now(),text:text.trim()||quote||ch.title||'书签',at,chapterId:ch.id,done:false,quote,kind:type}
    change(()=>{book.marks??=[];book.marks.unshift(entry);book.updated=Date.now()},true)
    sheet(null);toast('已添加到本书批注')
  }
  return <Sheet title="留下批注">
    <div className="tabs compact">{['回头改','下次接着写','书签'].map(k=><button key={k} className={type===k?'sel':''} onClick={()=>set(k)}>{k}</button>)}</div>
    <div className="excerpt">{quote||ch.title}</div>
    <textarea autoFocus={kind!=='书签'} className="field" placeholder={type==='下次接着写'?'下次从哪个情节继续？':'给自己留句话（可选）'} rows={3} value={text} onChange={e=>input(e.target.value)}/>
    <button className="button primary wide" onClick={save}>保存批注</button>
  </Sheet>
}
function Summary(){
  const {ch,book,change,sheet}=usePhone()
  return <Sheet title="本章梗概">
    <textarea rows={7} placeholder="本章要写什么？" className="field" value={ch.summary||''} onChange={e=>{const summary=e.target.value;change(()=>{putChange(book,ch,{summary},{group:'summary'});book.updated=Date.now()})}}/>
    <details><summary>参照全书大纲</summary><article>{book.outline||'暂无全书大纲'}</article></details>
    <button className="button primary wide" onClick={()=>sheet(null)}>完成</button>
  </Sheet>
}
function HistorySheet(){
  const {book,ch,change,sheet,toast}=usePhone()
  const t=getTrack(ch),snaps=ch.history||[]
  const [mode,set]=useState('step'),[pick,choose]=useState(t.index)
  const snap=mode==='snap',v=snap?snaps[pick]:stateAt(ch,pick)
  const list=snap?snaps.map((s,i)=>[i,s.label+' · '+human(s.time)]):[...[...t.steps].map((s,i)=>[i+1,(i+1===t.index?'当前 · ':'')+(i+1)+' '+s.name+' · '+human(s.time)]).reverse(),[0,'起始版本']]
  const diff=v&&['text','title','summary'].find(k=>(v[k]||'')!==(ch[k]||''))
  function restore(){
    change(()=>{if(snap)putChange(book,ch,capture(v),{name:'恢复快照',snapshot:'恢复前'})
      else travel(book,ch,pick)
      book.updated=Date.now()},true)
    sheet(null);toast('已恢复，可在历史中继续回退或重做')
  }
  return <Sheet title="改动历史">
    <div className="tabs compact"><button className={!snap?'sel':''} onClick={()=>{set('step');choose(t.index)}}>历史步骤 · {t.steps.length}</button><button className={snap?'sel':''} onClick={()=>{set('snap');choose(0)}}>快照 · {snaps.length}</button></div>
    {v&&<><Picker label="历史版本" value={pick} options={list} onChange={v=>choose(+v)}/>
    <small className="fine">原文为当前稿，右侧为所选版本。恢复会同时还原本章标题、正文和梗概。</small>
    <div className="mobile-diff"><Diff before={ch[diff||'text']||''} after={v[diff||'text']||''}/></div></>}
    <div className="row buttons"><button className="button grow" onClick={()=>{change(()=>checkpoint(ch,'手机快照',true),true);set('snap');choose(0);toast('已保存当前稿')}}>新建快照</button>
    <button className="button primary grow" disabled={!diff} onClick={restore}>恢复此版</button></div>
  </Sheet>
}
function ReferenceSheet(){
  const {book,ch}=usePhone(),cs=all(book),idx=cs.findIndex(c=>c.id===ch.id)
  const choices=[['outline','全书大纲',book.outline],['plan','本章梗概',ch.summary],...book.notes.map(n=>['n'+n.id,n.kind+' · '+n.title,n.text]),...cs.map(c=>['c'+c.id,c.title,c.text])]
  const [key,set]=useState(idx>0?'c'+cs[idx-1].id:'outline')
  return <Sheet title="查前文和资料"><Picker label="参照内容" options={choices} value={key} onChange={set}/><article className="reference">{choices.find(x=>x[0]===key)?.[2]||'暂无内容'}</article></Sheet>
}
function WritingMenu({selection}){
  const app=usePhone(),{sheet,ch,book,go,change,toast}=app
  return <Sheet title={ch.title||'章节工具'}>
    <Line icon={List} label="章节目录与全书搜索" onClick={()=>go('book')}/>
    <Line icon={FilePlus2} label="新建章节" onClick={()=>newChapterDialog(app)}/>
    <Line icon={ClipboardPen} label="本章梗概" onClick={()=>sheet(<Summary/>)}/>
    <Line icon={BookOpen} label="查前文和资料" onClick={()=>sheet(<ReferenceSheet/>)}/>
    <Line icon={History} label="改动历史与快照" onClick={()=>sheet(<HistorySheet/>)}/>
    <Line icon={Flag} label="记下伏笔" onClick={()=>sheet(<NoteEdit seed={ch.text.slice(selection.from,selection.to)} kind="伏笔"/>)}/>
    <Line icon={Type} label="排版设置" onClick={()=>sheet(<Appearance/>)}/>
    <Line icon={Send} label="导出与分享" onClick={()=>sheet(<ExportBook target={book}/>)}/>
    <div className="fieldRow">章节进度<Picker label="章节进度" value={ch.stage||'草稿'} options={['草稿','修订中','定稿'].map(s=>[s,s])} onChange={v=>change(()=>{ch.stage=v;book.updated=Date.now()})}/></div>
  </Sheet>
}
export function Writing(){
  const app=usePhone(),{book,ch,go,sheet,change,prefs,saved,flush,jump}=app
  const editor=useRef(),range=useRef({from:0,to:0})
  const [focus,zen]=useState(false),[n,number]=useState(0)
  const index=getTrack(ch).index,steps=getTrack(ch).steps
  function observe(){
    const el=editor.current
    if(!el)return
    range.current={from:el.selectionStart,to:el.selectionEnd}
    number(el.selectionEnd-el.selectionStart)
  }
  function locate(from,to=from){
    const el=editor.current
    if(!el)return
    const p=Math.min(from,el.value.length)
    el.setSelectionRange(p,Math.min(to,el.value.length))
    const box=document.createElement('div'),s=getComputedStyle(el)
    Object.assign(box.style,{position:'absolute',visibility:'hidden',width:el.clientWidth+'px',whiteSpace:'pre-wrap',overflowWrap:'anywhere',font:s.font,fontSize:s.fontSize,fontFamily:s.fontFamily,lineHeight:s.lineHeight,letterSpacing:s.letterSpacing,padding:s.padding})
    box.textContent=el.value.slice(0,p)+'\u200b'
    document.body.appendChild(box)
    el.scrollTop=Math.max(0,box.offsetHeight-el.clientHeight*.5-parseFloat(s.paddingBottom))
    box.remove();observe()
  }
  useLayoutEffect(()=>{
    const point=jump.current
    jump.current=null
    if(point&&point.cid===ch.id){editor.current.focus();locate(point.from,point.to)}
    else if(ch.cursor)locate(ch.cursor)
  },[ch.id])
  function update(text,cursor,group='typing'){
    change(()=>{putChange(book,ch,{text},{group});ch.cursor=cursor;book.updated=Date.now()})
  }
  function insert(left,right=''){
    const el=editor.current
    const {from,to}=range.current
    const keep=right?ch.text.slice(from,to):''
    const next=ch.text.slice(0,from)+left+keep+right+ch.text.slice(to)
    const pos=from+left.length+keep.length
    update(next,pos,'punctuation')
    el.focus()
    requestAnimationFrame(()=>{el.setSelectionRange(pos,pos);observe()})
  }
  function undo(d){
    const item=steps[d<0?index-1:index]
    if(!item)return
    change(()=>{travel(book,ch,index+d);book.updated=Date.now()})
    const patch=item.changes.find(p=>p.field==='text')
    if(patch)requestAnimationFrame(()=>locate(patch.at+patch[d<0?'old':'next'].length))
  }
  function mark(){observe();sheet(<MarkSheet {...range.current}/>)}
  const tools=[['“','”'],['，'],['。'],['？'],['！'],['……'],['——'],['「','」'],['《','》'],['：'],['、'],['　　']]
  return <section className={'screen writing'+(focus?' focus':'')}>
    {focus?<div className="zen"><Action icon={Minimize2} label="退出专注" onClick={()=>zen(false)}/></div>:<Top title={book.title} sub={(saved==='error'?'未保存':saved==='busy'?'保存中':'已存本机')+'  ·  '+num(count(ch.text))+' 字'}>
      <Action icon={Undo2} label="撤销" disabled={!index} onClick={()=>undo(-1)}/>
      <Action icon={Redo2} label="重做" disabled={index>=steps.length} onClick={()=>undo(1)}/>
      <Action icon={Eye} label="阅读模式" onClick={()=>go('reader')}/>
      <Action icon={Ellipsis} label="章节工具" onClick={()=>{observe();sheet(<WritingMenu selection={range.current}/>)}}/>
    </Top>}
    {saved==='error'&&<button className="noticeBox" onClick={flush}>保存失败，点这里重试或尽快导出</button>}
    {!focus&&<input className="chapter-title" aria-label="章节标题" placeholder="未命名章节" maxLength={120} value={ch.title} onChange={e=>{const title=e.target.value;change(()=>{putChange(book,ch,{title},{group:'title'});book.updated=Date.now()})}} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)editor.current.focus()}}/>}
    <textarea className="prose" ref={editor} aria-label="章节正文" spellCheck="false" placeholder="从这里写下第一句…" value={ch.text}
      onChange={e=>{const el=e.target;let text=el.value,at=el.selectionEnd
        if(prefs.indent&&e.nativeEvent.inputType==='insertLineBreak'&&!e.nativeEvent.isComposing){
          text=text.slice(0,at)+'　　'+text.slice(at);at+=2;const pos=at;requestAnimationFrame(()=>{el.setSelectionRange(pos,pos);observe()})
        }
        update(text,at,e.nativeEvent.inputType==='insertFromPaste'?'':'typing')
      }}
      onKeyDown={e=>{if(e.ctrlKey&&(e.key==='z'||e.key==='y')){e.preventDefault();undo(e.key==='z'?-1:1)}}}
      onSelect={observe} onClick={observe} onKeyUp={observe} onBlur={observe}/>
    {!focus&&<><div className="punctuation">{tools.map(([l,r])=><button key={l} onPointerDown={e=>e.preventDefault()} onClick={()=>{observe();insert(l,r)}}>{l==='　　'?'缩进':l+(r||'')}</button>)}</div>
    <div className="writerbar"><button onClick={()=>go('book')}><List size={18}/>目录</button>
      <button onClick={mark}><Bookmark size={18}/>{n?'已选 '+n:'批注'}</button>
      <button onClick={()=>sheet(<NoteEdit seed={ch.text.slice(range.current.from,range.current.to)}/>)}><Lightbulb size={17}/>灵感</button>
      <button onClick={()=>zen(true)}><Maximize2 size={16}/>专注</button>
    </div></>}
  </section>
}
export function Reader(){
  const {book,ch,go,sheet,change,prefs,toast,atChapter}=usePhone()
  const [speaking,set]=useState(false),[pos,select]=useState(-1)
  const paragraphs=useMemoLines(ch.text)
  const cs=all(book),idx=cs.findIndex(c=>c.id===ch.id)
  useEffect(()=>{
    function stop(){set(false)}
    window.addEventListener('zye-speechEnd',stop)
    return ()=>{window.removeEventListener('zye-speechEnd',stop);request('stop').catch(()=>{})}
  },[])
  async function speak(){
    try{
      if(speaking){await request('stop');set(false)}
      else{set(true);await request('speak',{text:ch.text.slice(pos>=0?paragraphs[pos].from:0),rate:prefs.rate})}
    }catch(e){toast(e.message);set(false)}
  }
  const page=useRef()
  const resume='reading:'+book.id+':'+ch.id
  useLayoutEffect(()=>{
    const el=page.current
    try{const value=Number(localStorage.getItem(resume));if(value>0&&value<=1)el.scrollTop=value*(el.scrollHeight-el.clientHeight)}catch{}
    const save=()=>{try{if(el.scrollHeight>el.clientHeight)localStorage.setItem(resume,String(el.scrollTop/(el.scrollHeight-el.clientHeight)))}catch{}}
    window.addEventListener('zye-pause',save)
    return ()=>{save();window.removeEventListener('zye-pause',save)}
  },[resume])
  function currentLine(){
    if(pos>=0)return paragraphs[pos]
    const y=page.current.getBoundingClientRect().top+8
    const i=Array.from(page.current.querySelectorAll('p')).findIndex(p=>p.getBoundingClientRect().bottom>y)
    return paragraphs[i]||paragraphs[0]
  }
  const unlock=()=>{
    const line=currentLine()
    sheet(<Sheet title="退出锁定阅读？"><p className="hint">解锁后可以在当前段落继续写作。</p>
      <div className="row buttons"><button className="button grow" onClick={()=>sheet(null)}>继续阅读</button>
      <button className="button primary grow" onClick={()=>atChapter(ch.id,line?.from)}>确认解锁</button></div></Sheet>)
  }
  const chooseChapter=()=>sheet(<Sheet title="阅读目录">{book.volumes.map(v=><div key={v.id}><small>{v.title}</small>{v.chapters.map(c=>
    <Line key={c.id} label={c.title} end={ch.id===c.id?<small>正在读</small>:null} onClick={()=>{change(()=>{book.active=c.id});sheet(null)}}/>)}</div>)}</Sheet>)
  const target=pos>=0?paragraphs[pos]:null
  const direction=d=>change(()=>{book.active=cs[idx+d].id})
  return <section className="screen reader">
    <Top title={book.title} sub={'已锁定阅读 · '+(idx+1)+' / '+cs.length}><Action icon={List} label="阅读目录" onClick={chooseChapter}/><Action label="排版" icon={Type} onClick={()=>sheet(<Appearance/>)}/>
      <button className="reader-lock" aria-label="解锁编辑" onClick={unlock}><LockKeyhole size={15}/>解锁</button></Top>
    <article ref={page} className="scroll read-body" aria-label="只读正文"><h1>{ch.title}</h1>
      {paragraphs.map((p,i)=><p key={p.from} className={pos===i?'picked':''} onClick={()=>select(i===pos?-1:i)}>{p.text}</p>)}
      {!paragraphs.length&&<div className="empty">这章还没有正文</div>}
    </article>
    <div className="writerbar"><Action label="上一章" icon={ChevronLeft} onClick={()=>direction(-1)} disabled={idx===0}/>
      <button disabled={!ch.text.trim()} onClick={speak}>{speaking?<StopCircle size={17}/>:<Headphones size={17}/>}{speaking?'停止':target?'从此朗读':'朗读'}</button>
      <button onClick={()=>{const p=currentLine();sheet(<MarkSheet kind="书签" from={p?.from||0} to={p?.to||0}/>)}}><Bookmark size={17}/>{target?'批注此段':'书签'}</button>
      <Action label="下一章" icon={ChevronRight} onClick={()=>direction(1)} disabled={idx===cs.length-1}/></div>
  </section>
}
function useMemoLines(text){
  return React.useMemo(()=>[...text.matchAll(/[^\n]+/g)].filter(m=>m[0].trim()).map(m=>({from:m.index,to:m.index+m[0].length,text:m[0]})),[text])
}
