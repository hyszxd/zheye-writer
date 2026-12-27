import React,{useState,useRef,useMemo,useEffect} from 'react'
import {Bookmark,Check,Pin,PinOff,ArrowRight,Plus,Search,ChevronUp,ChevronDown,SquareArrowOutUpRight,Link2,ClipboardCheck,PenLine,Trash2,UserRound,BookOpen,Tag,Flag,Clock,GripVertical} from 'lucide-react'
import {id,Icon,Dialog,Select,useApp,all,count,num,datestr} from './shared'
import {NoteDialog} from './Extras'

export function dueNotes(book,ch){
  const order=new Map(all(book).map((c,i)=>[c.id,i]))
  return book.notes.filter(n=>n.kind==='伏笔'&&!order.has(n.payoffId)&&order.get(n.dueId)<=order.get(ch.id))
}
export function NewNote({kind='人物',note}){
  const {ch,selection,view}=useApp()
  const text=view==='write'?selection.text.trim():''
  const seed={title:text.length<=24?text:'',text:text.length>24?text:'',plantId:kind==='伏笔'?ch.id:''}
  return <NoteDialog initialKind={note?.kind||kind} note={note} seed={seed} onSaved={()=>{}}/>
}
export function MarkDialog({kind='回头改',mark}){
  const {book,ch,selection:actual,view,edit,modal,toast,showSide}=useApp()
  const selection=view==='write'?actual:{text:'',from:ch.cursor||0}
  const [text,set]=useState(mark?.text||'')
  const [type,pick]=useState(mark?.kind||kind)
  const at=mark?.at??selection.from,quote=mark?.quote??(selection.text.slice(0,400)||ch.text.slice(Math.max(at-18,0),Math.min(ch.text.length,at+22)))
  function save(){
    if(!text.trim())return
    const entry=mark?{...mark,kind:type,text:text.trim()}:{id:id(),kind:type,text:text.trim(),time:Date.now(),chapterId:ch.id,quote,
      at:selection.text?at:Math.max(at-18,0),done:false}
    edit(b=>{b.marks??=[]
      if(mark)b.marks=b.marks.map(m=>m.id===entry.id?entry:m)
      else b.marks.unshift(entry)
    })
    modal(null);showSide('marks');toast('已记下，不会导出到正文')
  }
  return <Dialog title={mark?'编辑批注':'新建批注'} width={520} footer={<><button className="btn" onClick={()=>modal(null)}>取消</button><button className="btn primary" onClick={save} disabled={!text.trim()}>保存批注</button></>}>
    <div className="lib-switch">{['回头改','下次接着写','书签'].map(k=><button key={k} aria-pressed={k===type} onClick={()=>pick(k)}>{k}</button>)}</div>
    <article className="ref-quote">{quote||'空白章节'}</article>
    <textarea data-start className="field" rows={4} placeholder={type==='下次接着写'?'下次先写谁？接下来要发生什么？':'给这里留一句提醒…'} value={text} onChange={e=>set(e.target.value)}/>
  </Dialog>
}
function findMark(ch,m){
  if(!ch)return null
  if(!m.quote)return 0
  if(ch.text.startsWith(m.quote,m.at))return m.at
  let idx=ch.text.indexOf(m.quote),best=-1
  while(idx!==-1){
    if(best<0||Math.abs(idx-m.at)<Math.abs(best-m.at))best=idx
    idx=ch.text.indexOf(m.quote,idx+1)
  }
  return best
}
export function Marks(){
  const {book,edit,go,modal,toast,confirm}=useApp()
  const [done,toggle]=useState(false)
  const chapters=all(book),entries=book.marks||[]
  const sorted=entries.filter(m=>!!m.done===done).sort((a,b)=>Number(b.kind==='下次接着写')-Number(a.kind==='下次接着写'))
  return <div className="ref-pane">
    <div className="ref-head"><button className="btn" onClick={()=>toggle(!done)}>{done?'查看待办':'查看已完成'}</button><button className="btn primary" onClick={()=>modal(<MarkDialog/>)}><Plus size={14}/>批注</button></div>
    <div className="ref-scroll">
      {sorted.map(m=>{
        const chapter=chapters.find(c=>c.id===m.chapterId)
        const i=findMark(chapter,m)
        const locate=()=>{if(!chapter){toast('请先从回收站恢复章节');return}
          if(i===-1)toast('原句有改动，已跳转至附近位置')
          const pos=i>=0?i:Math.min(m.at,chapter.text.length)
          go(chapter.id,pos,i>=0?pos+m.quote.length:pos)
        }
        return <div className="mark-card" key={m.id}>
          <div className="ref-head"><b>{m.kind}</b><small>{datestr(m.time)}</small></div>
          <article>{m.text}</article>
          <button onClick={locate} className="goto-mark"><small>{chapter?.title||'章节已删除'}{i===-1?' · 原句已变':''}</small><span>{m.quote||'跳到章节'}</span></button>
          <div className="ref-head"><button className="txt" onClick={()=>edit(b=>{b.marks.find(x=>x.id===m.id).done=!m.done})}><Check size={14}/>{m.done?'重新打开':'完成'}</button>
          <div className="spacer"/><Icon label="编辑批注" icon={PenLine} size={15} onClick={()=>modal(<MarkDialog mark={m}/>)}/>
          <Icon label="删除批注" icon={Trash2} size={15} onClick={()=>confirm('删除批注？','只删除这条批注，正文保持原样。',()=>edit(b=>{b.marks=b.marks.filter(x=>x.id!==m.id)}))}/></div>
        </div>
      })}
      {!sorted.length&&<div className="empty"><Bookmark size={25}/>{done?'还没有已完成的批注':'选中正文，按 Ctrl+M 留下提醒。'}</div>}
    </div>
  </div>
}
function highlight(text,query,index){
  if(!query)return text
  const list=text.split(query)
  return list.map((s,i)=><React.Fragment key={i}>{i>0&&<mark className={i-1===index?'ref-current':''}>{query}</mark>}{s}</React.Fragment>)
}
export function Reference(){
  const {book,ch,modal,edit,go,toast}=useApp()
  const list=all(book),at=list.findIndex(c=>c.id===ch.id)
  const notes=book.notes,events=book.events||[]
  const [section,change]=useState(book.pin?.section||'章节')
  const [active,pick]=useState(book.pin?.id||'prev')
  const [q,search]=useState(''),[index,hit]=useState(0)
  const [filter,find]=useState('')
  const scroller=useRef()
  const prev=list[at-1],next=list[at+1]
  const choices=section==='章节'?[{id:'prev',title:'上一章 · '+(prev?.title||'无'),text:prev?.text,chapterId:prev?.id},{id:'next',title:'下一章 · '+(next?.title||'无'),text:next?.text,chapterId:next?.id},...list.map(c=>({id:c.id,title:c.title,text:c.text,chapterId:c.id}))]:
    section==='大纲'?[{id:'outline',title:'全书大纲',text:book.outline},...list.map(c=>({id:c.id,title:c.title,text:c.summary,chapterId:c.id}))]:
    section==='时序'?events.map(e=>({...e,text:[e.time,e.place,e.people.join('、'),e.text].filter(Boolean).join('\n')})):
    notes.filter(n=>section==='设定'||n.kind==='伏笔').map(n=>({...n,title:n.kind+' · '+n.title,
      text:[n.aliases?.length?'别名 · '+n.aliases.join('、'):'',...['plantId','dueId','payoffId'].flatMap((k,i)=>n[k]?[['埋设','预计回收','实际回收'][i]+' · '+(list.find(c=>c.id===n[k])?.title||'章节已删除')]:[]),n.text].filter(Boolean).join('\n\n')}))
  const matches=filter?choices.filter(n=>[n.title,n.text].some(s=>s?.includes(filter))):choices
  const item=matches.find(n=>n.id===active)||matches[0]
  const refText=item?.text||''
  const total=q?refText.split(q).length-1:0
  const target=item?.id==='prev'||item?.id==='next'?item?.chapterId:item?.id
  const pinned=!!target&&book.pin?.section===section&&target===book.pin?.id
  const note=notes.find(n=>n.id===item?.id)
  const due=dueNotes(book,ch)
  useEffect(()=>{if(q&&total)scroller.current?.querySelector('.ref-current')?.scrollIntoView({block:'center'})},[index,q,item?.id,total])
  useEffect(()=>{if(scroller.current&&!q)scroller.current.scrollTop=item?.id==='prev'?scroller.current.scrollHeight:0},[item?.id,ch.id])
  const select=v=>{pick(v);hit(0);search('')}
  function pin(){
    edit(b=>{b.pin=pinned?null:{id:target,section}},false)
    if(!pinned)pick(target)
    toast(pinned?'已取消固定':'下次打开参照时优先显示这一项')
  }
  return <div className="ref-pane">
    <div className="ref-head">
      <Select value={section} onChange={v=>{change(v);find('');select('')}} options={['章节','大纲','设定','伏笔','时序'].map(k=>[k,k])}/>
      {book.pin&&!pinned&&<button className="ref-small" onClick={()=>{change(book.pin.section);find('');select(book.pin.id)}}>回到固定项</button>}
      <Icon icon={pinned?PinOff:Pin} label={pinned?'取消固定':'固定这份参照'} disabled={!target} onClick={pin} className={pinned?'accent':''}/>
    </div>
    {choices.length>5&&<input className="field ref-filter" value={filter} onChange={e=>{find(e.target.value);hit(0)}} placeholder="筛选资料…"/>}
    {item&&<Select value={item.id} onChange={select} options={matches.map(n=>[n.id,n.title])}/>}
    {due.length>0&&<button className="due-flag" onClick={()=>{change('伏笔');find('');select(due[0].id)}}><Flag size={14}/>{due.length} 条伏笔已到回收章</button>}
    {!!refText&&<div className="ref-find"><Search size={14}/><input value={q} onChange={e=>{search(e.target.value);hit(0)}} placeholder="在参照里查找…" onKeyDown={e=>{if(e.key==='Enter'&&total&&!e.nativeEvent.isComposing)hit((index+1)%total)}}/>
      {q&&<small>{total?index+1:0}/{total}</small>}<Icon size={14} label="上一处" icon={ChevronUp} disabled={!total} onClick={()=>hit((index+total-1)%total)}/><Icon size={14} label="下一处" icon={ChevronDown} disabled={!total} onClick={()=>hit((index+1)%total)}/></div>}
    <article className="ref-scroll ref-text" ref={scroller}>{refText?highlight(refText,q,index):<p className="muted">{item?'这里还没有内容。':'找不到相关资料。'}</p>}</article>
    <div className="ref-head">
      {note&&<button className="btn" onClick={()=>modal(<NewNote note={note}/>)}>编辑设定</button>}
      {item?.chapterId&&<button className="btn" onClick={()=>go(item.chapterId)}><BookOpen size={14}/>转到正文</button>}
      <button className="btn" onClick={()=>modal(<NewNote kind={section==='伏笔'?'伏笔':'人物'}/>)}><Plus size={15}/>{section==='伏笔'?'记伏笔':'记人物'}</button>
    </div>
  </div>
}
