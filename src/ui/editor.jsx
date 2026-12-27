import React,{useState,useRef,useEffect,useMemo,useLayoutEffect} from 'react'
import {EditorView,Decoration,keymap,drawSelection,placeholder} from '@codemirror/view'
import {EditorState,StateField} from '@codemirror/state'
import {defaultKeymap} from '@codemirror/commands'
import {getTrack,record,withOutline,delta} from './timeline.mjs'
import {Versions} from './Versions'
import {ChevronDown,ChevronRight,ChevronLeft,Plus,Search,FileText,FilePlus2,FolderPlus,FolderOpen,FolderClosed,MoreHorizontal,Undo2,Redo2,History,Maximize,Minimize,PanelLeftClose,PanelLeftOpen,Sparkles,PenLine,Target,BookOpen,Settings2,ArrowRight} from 'lucide-react'
import {useApp,Icon,Menu,Option,Select,putChange,travel,write,all,fontOptions,count,num} from './shared'
import {NewChapter,NewVolume,Manage,SearchDialog,SettingsDialog} from './dialogs'
import {Variants} from './Variants'
import {GitBranch} from 'lucide-react'
import {ToolsDialog} from './Tools'
import {MarkDialog,NewNote,dueNotes} from './Reference'
import {Boards} from './Boards'
import {Bookmark,Flag,UserRound,LayoutGrid,PanelsTopLeft,Columns2} from 'lucide-react'
import {Landscape} from './illustration'
const countsCache=new WeakMap()
function chapterCount(c){
  if(!countsCache.has(c))countsCache.set(c,count(c.text))
  return countsCache.get(c)
}
function Daily(){
  const {book,prefs,today,modal}=useApp()
  const n=book.daily[today]||0
  return <button className="daily" title="设置每日目标 · 按正文净增计算" onClick={()=>modal(<SettingsDialog/>)}>
    <div className="smallTitle"><Target size={16}/>今日目标<Settings2 size={14} className="right"/></div>
    <div className="progressText"><b>{num(Math.max(n,0))}</b> / {num(prefs.goal)} 字</div>
    <div className="progress"><i style={{width:Math.max(0,Math.min(n/prefs.goal*100,100))+'%'}}/></div>
    <Landscape/>
  </button>
}
export function Catalog(){
  const {book,ch,go,edit,modal,toast}=useApp()
  const [closed,collapse]=useState({})
  const drag=useRef()
  const [over,setOver]=useState('')
  const counts=useMemo(()=>Object.fromEntries(all(book).map(c=>[c.id,chapterCount(c)])),[book.volumes])
  useEffect(()=>{
    const v=book.volumes.find(v=>v.chapters.some(x=>x.id===ch.id))
    collapse(s=>({...s,[v.id]:false}))
    requestAnimationFrame(()=>document.querySelector('.chap.active')?.scrollIntoView({block:'nearest'}))
  },[ch.id])
  function drop(e,vId,cId){
    e.preventDefault();setOver('')
    const source=drag.current;drag.current=null
    if(!source||source===cId)return
    edit(b=>{
      const v=b.volumes.find(v=>v.chapters.some(c=>c.id===source))
      const chapter=v.chapters.splice(v.chapters.findIndex(c=>c.id===source),1)[0]
      const dest=b.volumes.find(v=>v.id===vId)
      dest.chapters.splice(cId?dest.chapters.findIndex(c=>c.id===cId):dest.chapters.length,0,chapter)
    })
    collapse(s=>({...s,[vId]:false}))
  }
  const manage=target=>modal(<Manage target={target}/>)
  return <aside className="catalog">
    <div className="catalogHead"><h2>章节目录</h2><div className="spacer"/>
      <Icon label="全书查找  Ctrl+F" icon={Search} onClick={()=>modal(<SearchDialog/>)}/>
      <Menu label="新建" className="add" trigger={<Plus size={18}/>}>
        <Option icon={FilePlus2} onClick={()=>modal(<NewChapter/>)}>新建章节</Option>
        <Option icon={FolderPlus} onClick={()=>modal(<NewVolume/>)}>新建分卷</Option>
      </Menu>
    </div>
    <div className="tree">{book.volumes.map(v=><div key={v.id}>
      <div className={'volume '+(over===v.id?'drop':'')} onDragOver={e=>{e.preventDefault();setOver(v.id)}} onDrop={e=>drop(e,v.id)} onContextMenu={()=>manage(v.id)}>
        <button className="volName" onClick={()=>collapse({...closed,[v.id]:!closed[v.id]})}>
          {closed[v.id]?<ChevronRight size={15}/>:<ChevronDown size={15}/>}
          {closed[v.id]?<FolderClosed size={17}/>:<FolderOpen size={17}/>}<b>{v.title}</b>
        </button>
        <Icon label="管理分卷" icon={MoreHorizontal} size={16} onClick={()=>manage(v.id)}/>
        <Icon label={'在「'+v.title+'」新建章节'} icon={Plus} size={16} onClick={()=>modal(<NewChapter volume={v.id}/>)}/>
      </div>
      {!closed[v.id]&&v.chapters.map(c=><div key={c.id} className={'chap '+(ch.id===c.id?'active ':'')+(over===c.id?'drop':'')}
        draggable onDragStart={e=>{drag.current=c.id;e.dataTransfer.setData('application/zheye',c.id);e.dataTransfer.effectAllowed='move'}}
        onDragOver={e=>{e.preventDefault();setOver(c.id)}} onDrop={e=>drop(e,v.id,c.id)} onDragEnd={()=>{drag.current=null;setOver('')}}
        onContextMenu={e=>{e.preventDefault();manage(c.id)}}>
        <button onClick={()=>go(c.id)} title={c.title+' · '+num(counts[c.id])+' 字'}>
          {ch.id===c.id?<PenLine size={15}/>:<FileText size={15}/>}<span>{c.title||'未命名章节'}</span><small>{num(counts[c.id])}</small>
        </button><Icon label={'管理'+c.title} icon={MoreHorizontal} onClick={()=>manage(c.id)}/>
      </div>)}
    </div>)}
      <button className="quickNew" onClick={()=>modal(<NewChapter/>)}><Plus size={16}/>新建章节</button>
    </div>
    <Daily/>
    <div className="bookTotal"><BookOpen size={14}/>全书 {all(book).length} 章<span>共 {num(Object.values(counts).reduce((a,b)=>a+b,0))} 字</span></div>
  </aside>
}
function layout(state){
  const spans=[]
  for(let n=1;n<=state.doc.lines;n++){
    const line=state.doc.line(n)
    if(!line.length)spans.push(Decoration.line({class:'cm-gap'}).range(line.from))
  }
  return Decoration.set(spans)
}
const spacing=StateField.define({
  create:layout,
  update:(value,t)=>t.docChanged?layout(t.state):value,
  provide:f=>EditorView.decorations.from(f)
})
function Typography(){
  const {prefs,setting}=useApp()
  return <Menu label="排版设置" className="typography" align="left" trigger={<><span className="aa">Aa</span><span className="toolName">排版</span><ChevronDown size={13}/></>}>
    {()=> <div className="typeBody">
      <div>字体<Select options={fontOptions} value={prefs.font} onChange={font=>setting({font})}/></div>
      <div>字号<div className="stepper"><button disabled={prefs.size<=14} onClick={()=>setting({size:prefs.size-1})}>−</button>{prefs.size}<button disabled={prefs.size>=32} onClick={()=>setting({size:prefs.size+1})}>+</button></div></div>
      <div>行距<Select options={[[1.55,'紧凑'],[1.95,'舒适'],[2.3,'宽松']]} value={prefs.leading} onChange={x=>setting({leading:+x})}/></div>
      <label>回车自动空行<input type="checkbox" checked={prefs.double} onChange={e=>setting({double:e.target.checked})}/></label>
      <label>回车缩进两格<input type="checkbox" checked={prefs.indent} onChange={e=>setting({indent:e.target.checked})}/></label>
    </div>}
  </Menu>
}
export function Editor(){
  const {ch,book,editor,edit,prefs,selection,setSelection,modal,left,setLeft,right,setRight,isFocus,setFocus,go,pendingJump,runAI,showSide,lockReading}=useApp()
  const mount=useRef(),latest=useRef(),syncing=useRef(false)
  latest.current={prefs,ch}
  const {index:step,steps}=getTrack(ch)
  function back(direction,focus=true){
    const target=latest.current.ch
    const t=getTrack(target)
    const entry=t.steps[t.index+(direction<0?-1:0)]
    if(!entry)return true
    edit((b,c)=>{if(c.id===target.id)travel(b,c,getTrack(c).index+direction)})
    if(focus)editor.current?.view.focus()
    return true
  }
  useLayoutEffect(()=>{
    const inspect=view=>{
      const s=view.state.selection.main
      const line=view.state.doc.lineAt(s.head)
      setSelection({from:s.from,to:s.to,line:line.number,column:s.head-line.from+1,text:view.state.sliceDoc(s.from,s.to)})

    }
    const insert=(v,str)=>{
      v.dispatch(v.state.replaceSelection(str),{scrollIntoView:true,userEvent:'input.type'})
      return true
    }
    let typingKey=crypto.randomUUID()
    const view=new EditorView({parent:mount.current,state:EditorState.create({doc:ch.text,extensions:[
      drawSelection(),EditorView.lineWrapping,spacing,
      EditorView.contentAttributes.of({'aria-label':'章节正文',role:'textbox','aria-multiline':'true',spellcheck:'false'}),
      placeholder('从这里写下故事……'),
      keymap.of([
        {key:'Mod-z',run:()=>back(-1)}, {key:'Mod-y',run:()=>back(1)}, {key:'Mod-Shift-z',run:()=>back(1)},
        {key:'Enter',run:v=>{
          if(v.composing)return false
          const {double,indent}=latest.current.prefs
          return insert(v,(double?'\n\n':'\n')+(indent?'　　':''))
        }},
        {key:'Shift-Enter',run:v=>insert(v,'\n')},
        {key:'Tab',run:v=>insert(v,'　　')},...defaultKeymap]),
      EditorView.updateListener.of(u=>{
        if(!u.view.composing&&u.selectionSet&&!u.docChanged)typingKey=crypto.randomUUID()
        if(u.docChanged&&!syncing.current){
          if(!u.startState.selection.main.empty&&!u.view.composing)typingKey=crypto.randomUUID()
          const group=typingKey
          const text=u.state.doc.toString()
          const t=u.transactions[0]
          const action=t?.isUserEvent('input.paste')?'粘贴文字':t?.isUserEvent('delete.cut')?'剪切文字':t?.isUserEvent('input.drop')?'拖放文字':''
          const head=u.state.selection.main.head
          edit((b,c)=>{if(c.id===ch.id){
            write(b,c,text,null,action?{name:action,group:''}:{group})
            c.cursor=head
          }})
        }
        if(u.selectionSet||u.docChanged)inspect(u.view)
      })
    ]})})
    const select=(from,to=from)=>{
      const len=view.state.doc.length
      view.focus()
      view.dispatch({selection:{anchor:Math.min(from,len),head:Math.min(to,len)},effects:EditorView.scrollIntoView(Math.min(from,len),{y:'center'})})
    }
    editor.current={view,select,back,id:ch.id,put:(text,from,to,reason)=>{
      const next=view.state.doc.toString().slice(0,from)+text+view.state.doc.toString().slice(to)
      edit((b,c)=>write(b,c,next,reason))
      syncing.current=true
      try{view.dispatch({changes:{from,to,insert:text},selection:{anchor:from+text.length},scrollIntoView:true,userEvent:'input.paste'});view.focus();requestAnimationFrame(()=>{if(editor.current?.view===view&&!document.querySelector('dialog[open]'))view.focus()})}finally{syncing.current=false}
    }}
    inspect(view)
    const jump=pendingJump.current
    if(jump&&jump.cid===ch.id){select(jump.from,jump.to);pendingJump.current=null}
    else if(ch.cursor){
      const pos=Math.min(ch.cursor,view.state.doc.length)
      view.dispatch({selection:{anchor:pos},effects:EditorView.scrollIntoView(pos,{y:'center'})})
    }
    return ()=>{view.destroy();editor.current=null}
  },[ch.id])
  useLayoutEffect(()=>{
    const view=editor.current?.view
    if(!view||view.state.doc.toString()===ch.text)return
    syncing.current=true
    const change=delta(view.state.doc.toString(),ch.text)
    const pos=change.at+change.next.length
    try{view.dispatch({changes:{from:change.at,to:change.at+change.old.length,insert:change.next},selection:{anchor:pos},scrollIntoView:true})}
    finally{syncing.current=false}
  },[ch.text])
  useEffect(()=>{editor.current?.view.requestMeasure()},[prefs.font,prefs.leading,prefs.size,left,right,isFocus])
  const chapters=all(book),index=chapters.findIndex(x=>x.id===ch.id)
  const n=count(selection.text)
  return <section className="editor">
    <div className="toolbar">
      {!isFocus&&<><Icon label={left?'收起目录  Ctrl+B':'展开目录  Ctrl+B'} icon={left?PanelLeftClose:PanelLeftOpen} onClick={()=>setLeft(!left)}/><i className="sep"/></>}
      <Icon label="撤销  Ctrl+Z" icon={Undo2} disabled={!step} onClick={()=>back(-1)}/>
      <Icon label="重做  Ctrl+Y" icon={Redo2} disabled={step>=steps.length} onClick={()=>back(1)}/>
      <i className="sep"/><Typography/>
      <div className="spacer"/>
      <button className="lr-enter" aria-label="锁定阅读" title="锁定阅读  F10" onClick={lockReading}><BookOpen size={17}/><span>锁定阅读</span></button>
      <Icon label="试写分支  Ctrl+D" icon={GitBranch} onClick={()=>modal(<Variants/>)}/>
      <Icon label="查找替换  Ctrl+H" icon={Search} onClick={()=>modal(<SearchDialog replacing/>)}/>
      <button className="txt histOpen" title="改动历史与版本比对  Ctrl+Shift+H" onClick={()=>modal(<Versions/>)}><History size={17}/><span className="toolName">历史</span></button>
      <Icon label={isFocus?'退出专注  Esc':'专注写作  F11'} icon={isFocus?Minimize:Maximize} onClick={()=>setFocus(!isFocus)}/>
      {!right&&!isFocus&&<><i className="sep"/><Icon label="展开侧栏  Ctrl+J" icon={Columns2} className="accent" onClick={()=>setRight(true)}/></>}
    </div>
    <div className="page">
      <input className="chapterTitle" value={ch.title} placeholder="未命名章节" aria-label="章节标题" maxLength={120} onChange={e=>{const val=e.target.value;edit((b,c)=>putChange(b,c,{title:val},{group:'title'}))}} onBlur={()=>{if(!ch.title.trim())edit((b,c)=>putChange(b,c,{title:'未命名章节'},{group:'title'}))}} onKeyDown={e=>{if(e.nativeEvent.isComposing)return;if(e.key==='Enter')editor.current.view.focus();if(e.ctrlKey&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();back(e.shiftKey||e.key.toLowerCase()==='y'?1:-1,false)}}}/>
      <div ref={mount} className="writingArea"/>
    </div>
    <div className="statusbar">
      <span>本章 {num(count(ch.text))} 字</span><i className="sep"/>
      {n?<><button className="accent" onClick={()=>prefs.hideAI?modal(<MarkDialog/>):runAI('润色文段')}><PenLine size={14}/>已选 {num(n)} 字 · {prefs.hideAI?'批注':'润色'}</button>
      <Icon label="选段记伏笔" icon={Flag} size={14} onClick={()=>modal(<NewNote kind="伏笔"/>)}/><Icon label="选段记人物" icon={UserRound} size={14} onClick={()=>modal(<NewNote/>)}/>
      </>:<><span>第 {selection.line} 行，第 {selection.column} 列</span><button className="chapter-stage" onClick={()=>edit((b,c)=>{c.stage=({'草稿':'修订中','修订中':'定稿','定稿':'草稿'})[c.stage||'草稿']})} title="点击切换草稿、修订中、定稿">{ch.stage||'草稿'}</button></>}
      <Icon label="添加批注  Ctrl+M" icon={Bookmark} size={14} onClick={()=>modal(<MarkDialog/>)}/>
      <div className="spacer"/>
      <Icon label="上一章" icon={ChevronLeft} disabled={!index} onClick={()=>go(chapters[index-1].id)}/>
      <span>{index+1} / {chapters.length}</span>
      {index<chapters.length-1?<Icon label="下一章" icon={ChevronRight} onClick={()=>go(chapters[index+1].id)}/>:<Icon label="新建下一章" icon={Plus} onClick={()=>modal(<NewChapter/>)}/>}
    </div>
  </section>
}
export function Outline(){
  const {book,edit,go,modal}=useApp()
  return <div className="outline">
    <section><div className="sectionHead"><h2>全书大纲</h2><div className="spacer"/><span className="muted">{num(count(book.outline))} 字</span><button className="txt" onClick={()=>modal(<Versions outline/>)}><History size={16}/>历史</button></div>
    <textarea className="outlineDoc" value={book.outline} placeholder="故事主线、人物弧光、关键转折与结局……" onChange={e=>{const val=e.target.value;edit(b=>withOutline(b,o=>record(o,{text:val},{group:'outline'})))}}/></section>
    <section><div className="sectionHead"><h2>分章梗概</h2><div className="spacer"/><button className="btn" onClick={()=>modal(<Boards/>)}><PanelsTopLeft size={15}/>看板</button><button className="btn" onClick={()=>modal(<NewChapter/>)}><Plus size={15}/>新建章节</button></div>
    <div className="summaries">{book.volumes.map(v=><div key={v.id}><h4><FolderOpen size={16}/>{v.title}</h4>{v.chapters.map(c=><div className="summary" key={c.id}>
      <button onClick={()=>go(c.id)} title="跳转到正文">{c.title}<ArrowRight size={16}/></button>
      <textarea value={c.summary||''} placeholder="记录本章情节或待写内容…" onChange={e=>{const val=e.target.value;edit(b=>putChange(b,all(b).find(x=>x.id===c.id),{summary:val},{group:'summary'}))}}/>
    </div>)}</div>)}</div></section>
  </div>
}
