import React,{useLayoutEffect,useMemo,useRef,useState} from 'react'
import {
  ArrowDown,ArrowUp,ArrowUpDown,BookOpen,Check,Clock3,ListOrdered,
  MapPin,Pencil,Plus,RotateCcw,Trash2,TriangleAlert,UserRound,X
} from 'lucide-react'
import {Dialog,Icon,Select,all,discard,id,useApp} from './shared'
import './timeline-view.css'

const unique=values=>[...new Set(values.filter(Boolean))]
const names=text=>unique(text.split(/[、,，;；\n]/).map(s=>s.trim()))
const normal=text=>text.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()
const NO_CHAPTER='unlinked'
const emptyFilters={person:'',place:'',chapter:'',review:false}

function dayNumber(raw){
  if(/^\d+$/.test(raw))return Number(raw)
  let result=0,digit=0
  for(const c of raw){
    const unit={十:10,百:100,千:1000}[c]
    if(unit){result+=(digit||1)*unit;digit=0}
    else digit=digit*10+(c==='两'?2:Math.max(0,'零一二三四五六七八九'.indexOf(c)))
  }
  return result+digit
}

// A relative day and a calendar date have no implicit conversion. Return
// separate scales, and keep names like “暮春” untouched during a sort.
function timestamp(text){
  let value=normal(text).replace(/([日号天])(?=\S)/g,'$1 ')
  let scale='clock',day=0
  const date=/^(?:(\d{2,4})[-./年])?(\d{1,2})[-./月](\d{1,2})(?:日|号)?(?:[ t]+(.*))?$/.exec(value)
  const relative=/^第\s*(\d+|[零〇一二三四五六七八九十百千两]+)\s*[天日](?:\s+(.*))?$/.exec(value)
  if(date){
    const [,year,month,d]=date
    if(+month<1||+month>12||+d<1||+d>31)return null
    scale=year?'date':'month'
    day=Number(year||0)*10000+Number(month)*100+Number(d)
    value=date[4]||''
  }else if(relative){
    scale='day'
    day=dayNumber(relative[1])
    value=relative[2]||''
  }
  if(!value)return scale==='clock'?null:{scale,rank:day*86401}
  const time=/^(凌晨|早上|上午|中午|下午|傍晚|晚上)?\s*(\d{1,2})[:点时](\d{1,2})(?:分|:(\d{1,2}))?$/.exec(value)
  if(!time)return null
  let hour=Number(time[2])
  const minute=Number(time[3]),second=Number(time[4]||0)
  if(hour>23||minute>59||second>59)return null
  if(['下午','傍晚','晚上'].includes(time[1])&&hour<12)hour+=12
  if(time[1]==='凌晨'&&hour===12)hour=0
  return {scale,rank:day*86401+hour*3600+minute*60+second+1}
}

function byTime(events){
  const groups=new Map(),result=events.slice()
  events.forEach((event,index)=>{
    const stamp=timestamp(event.time)
    if(!stamp)return
    if(!groups.has(stamp.scale))groups.set(stamp.scale,[])
    groups.get(stamp.scale).push({index,event,rank:stamp.rank})
  })
  for(const group of groups.values()){
    const ordered=group.slice().sort((a,b)=>a.rank-b.rank)
    group.forEach(({index},i)=>{result[index]=ordered[i].event})
  }
  return result
}

function conflicts(events){
  const groups=new Map(),issues=new Map()
  for(const event of events){
    if(!event.time||!event.place)continue
    const stamp=timestamp(event.time)
    const when=stamp?stamp.scale+':'+stamp.rank:'free:'+normal(event.time)
    for(const name of event.people){
      const key=JSON.stringify([when,normal(name)])
      if(!groups.has(key))groups.set(key,{name,places:new Map(),ids:[]})
      const group=groups.get(key)
      group.places.set(normal(event.place),event.place)
      group.ids.push(event.id)
    }
  }
  for(const {name,places,ids} of groups.values()){
    if(places.size<2)continue
    const info=name+' 在同一时间标记下出现于'+[...places.values()].map(p=>'「'+p+'」').join('、')
    for(const key of ids){
      if(!issues.has(key))issues.set(key,[])
      issues.get(key).push(info)
    }
  }
  return issues
}

export function EventDialog({item,defaults,onSave,onClose,unit='事件'}){
  const {book,modal}=useApp()
  const initial={thread:'',...(item||defaults)}
  const exit=()=>onClose?onClose():modal(null)
  const [draft,setDraft]=useState(()=>({...initial,people:initial.people.join('、')}))
  const [leaving,setLeaving]=useState(false)
  const people=names(draft.people)
  const cast=unique(book.notes.filter(n=>n.kind==='人物').map(n=>n.title))
  const places=unique([...book.notes.filter(n=>n.kind==='地点').map(n=>n.title),...(book.events||[]).map(e=>e.place)])
  const threads=unique((book.events||[]).map(e=>e.thread))
  const chapters=all(book).map(ch=>[ch.id,ch.title||'未命名章节'])
  if(initial.chapterId&&!chapters.some(([key])=>key===initial.chapterId))chapters.push([initial.chapterId,'原章节已删除'])
  const change=(k,value)=>{setDraft({...draft,[k]:value});setLeaving(false)}
  const field=k=>({value:draft[k],onChange:e=>change(k,e.target.value)})
  const toggle=name=>change('people',(people.includes(name)?people.filter(p=>p!==name):[...people,name]).join('、'))
  const close=()=>{
    if(['title','time','chapterId','place','thread','text'].some(k=>initial[k]!==draft[k])||draft.people!==initial.people.join('、'))setLeaving(true)
    else exit()
  }
  const submit=e=>{
    e.preventDefault()
    if(!draft.title.trim())return
    onSave({...draft,id:item?.id||id(),title:draft.title.trim(),time:draft.time.trim(),people,place:draft.place.trim(),thread:draft.thread.trim()})
    exit()
  }
  return <Dialog title={(item?'编辑':'新建')+unit} width={620} close={close} footer={leaving?<React.Fragment>
    <span className="stx-leave">放弃未保存的更改？</span>
    <button className="btn" onClick={()=>setLeaving(false)}>继续编辑</button>
    <button className="btn danger" onClick={exit}>放弃更改</button>
  </React.Fragment>:<>
    <button className="btn" onClick={close}>取消</button>
    <button form="stx-event" type="submit" className="btn primary" disabled={!draft.title.trim()}>保存{unit}</button>
  </>}>
    <form id="stx-event" onSubmit={submit} onKeyDown={e=>{
      if(e.ctrlKey&&e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();e.currentTarget.requestSubmit()}
    }}>
      <label>{unit}标题<input className="field" {...field('title')} maxLength={160} data-start required placeholder="发生了什么？"/></label>
      <label>故事线<input className="field" {...field('thread')} maxLength={100} list="stx-threads" placeholder="输入或选择故事线"/>
        <datalist id="stx-threads">{threads.map(t=><option key={t} value={t}/>)}</datalist>
      </label>
      <label>故事时间<input className="field" {...field('time')} maxLength={90} placeholder="第二天 05:50 或 2025-05-06 17:32"/></label>
      <label>关联章节<Select value={draft.chapterId} onChange={v=>change('chapterId',v)} options={[['','暂不关联'],...chapters]}/></label>
      <label>出场人物<input className="field" {...field('people')} placeholder="多人用顿号或逗号分隔"/></label>
      <label>地点<input className="field" {...field('place')} maxLength={120} list="stx-places" placeholder="输入地点或选取已有地点"/>
        <datalist id="stx-places">{places.map(p=><option key={p} value={p}/>)}</datalist>
      </label>
      {cast.length>0&&<div className="stx-full stx-cast" role="group" aria-label="从人物设定选取">
        {cast.map(name=><button type="button" aria-pressed={people.includes(name)} key={name} onClick={()=>toggle(name)}>
          {people.includes(name)?<Check size={13}/>:<Plus size={13}/>}{name}
        </button>)}
      </div>}
      <label className="stx-full">{unit}描述<textarea className="field" aria-label={unit+'描述'} {...field('text')} placeholder="谁做了什么，这件事改变了谁的计划？" spellCheck={false}/></label>
    </form>
  </Dialog>
}

function Blank({open}){
  return <div className="stx-blank">
    <svg width="182" height="92" viewBox="0 0 182 92" fill="none" aria-hidden="true">
      <path d="M4 68H39Q56 68 62 54L71 34Q77 20 94 20H178" stroke="var(--accent)" strokeOpacity=".48" strokeWidth="1.5" strokeDasharray="4 4"/>
      {[23,139,162].map((x,i)=><circle key={x} cx={x} cy={i?20:68} r={i===2?4:6} fill="var(--tint)" stroke="var(--accent)" strokeWidth="1.6"/>)}
      <circle cx="89" cy="46" r="42" fill="var(--tint)"/><circle cx="89" cy="46" r="33" fill="var(--bg)" stroke="var(--accent)" strokeWidth="2"/>
      <path d="M89 18v4m0 48v4M61 46h4m48 0h4M89 30v16l13 8" stroke="var(--accent)" strokeWidth="2.3" strokeLinecap="round"/>
      <circle cx="89" cy="46" r="3.4" fill="var(--accent)"/>
    </svg>
    <h2>记下故事里的第一件事</h2>
    <p>你可以按发生先后梳理事件，再按章节顺序检查倒叙和插叙。<br/>同一人物在同一时间出现在不同地点时，这里会提示你核对。</p>
    <button className="btn" onClick={open}><Plus size={16}/>添加第一个事件</button>
  </div>
}

export function Timeline(){
  const {book}=useApp()
  return <Story key={book.id}/>
}

function Story(){
  const {book,ch,edit,modal,confirm,go,toast}=useApp()
  const events=book.events??[]
  const [mode,setMode]=useState('story'),[filters,setFilters]=useState(emptyFilters)
  const [undo,setUndo]=useState(null)
  const target=useRef(''),rows=useRef(new Map())
  const story=mode==='story'
  const chapters=all(book)
  const chapterIndex=new Map(chapters.map((c,i)=>[c.id,i]))
  const people=unique(events.flatMap(e=>e.people))
  const places=unique(events.map(e=>e.place))
  const issues=useMemo(()=>conflicts(events),[events])
  const linked=e=>chapterIndex.has(e.chapterId)?e.chapterId:NO_CHAPTER
  const matches=e=>(!filters.person||e.people.includes(filters.person))&&(!filters.place||filters.place===e.place)&&
    (!filters.chapter||filters.chapter===linked(e))&&(!filters.review||issues.has(e.id))
  const filtered=Object.values(filters).some(Boolean)
  const shown=events.filter(matches)
  if(!story)shown.sort((a,b)=>(chapterIndex.get(a.chapterId)??Infinity)-(chapterIndex.get(b.chapterId)??Infinity))
  const change=(key,val)=>setFilters({...filters,[key]:val})
  const reset=()=>setFilters(emptyFilters)
  useLayoutEffect(()=>{
    if(target.current){
      rows.current.get(target.current)?.scrollIntoView({block:'nearest'})
      target.current=''
    }
  },[events])
  function open(item){
    const defaults={title:'',time:'',text:'',chapterId:filters.chapter===NO_CHAPTER?'':filters.chapter||ch.id,
      people:filters.person?[filters.person]:[],place:filters.place}
    modal(<EventDialog item={item} defaults={defaults} onSave={value=>{
      edit(b=>{
        b.events??=[]
        if(item)b.events=b.events.map(e=>e.id===value.id?value:e)
        else b.events.push(value)
      })
      if(!matches(value)||filters.review)reset()
      target.current=value.id
      setUndo(null)
      toast(item?'事件已更新':'已添加到故事顺序末尾')
    }}/>)
  }
  function remove(event){
    confirm('删除事件','将「'+event.title+'」移入书架回收站？关联章节的正文会保留。',()=>{
      edit((b,c,d)=>{
        const index=b.events.findIndex(e=>e.id===event.id)
        if(index<0)return
        discard(d,{kind:'事件',bookId:b.id,bookName:b.title,value:event,index})
        b.events.splice(index,1)
      })
      setUndo(null)
      reset()
      toast('事件已移入回收站')
    })
  }
  // Only exchange slots occupied by visible rows. Filtering never moves
  // a hidden event, and chapter order is always derived from the book.
  function arrange(next){
    const visible=new Set(shown.map(e=>e.id))
    let cursor=0
    const ordered=events.map(e=>visible.has(e.id)?next[cursor++]:e)
    edit(b=>{b.events=ordered})
  }
  function move(i,step){
    const next=shown.slice()
    target.current=next[i].id
    next.splice(i+step,0,...next.splice(i,1))
    setUndo(null)
    arrange(next)
  }
  function sort(){
    const sorted=byTime(shown)
    if(sorted.every((e,i)=>e===shown[i])){
      toast('顺序未变。可用日期、“第几天”或时分，在同类时间之间排序。')
      return
    }
    setUndo(events.map(e=>e.id))
    arrange(sorted)
    toast('已按同类时间排序，其他时间标记保留原位')
  }
  function restoreOrder(){
    const positions=new Map(undo.map((key,i)=>[key,i]))
    edit(b=>{b.events.sort((a,b)=>(positions.get(a.id)??Infinity)-(positions.get(b.id)??Infinity))})
    setUndo(null)
  }
  return <section className="stx-page" aria-label="故事时间线">
    <div className="stx-wrap">
      <header className="stx-head">
        <h1>故事时间线</h1><span title={book.title}>{book.title}</span>
        <button className="btn primary" onClick={()=>open()}><Plus size={16}/>新建事件</button>
      </header>
      {!events.length?<Blank open={()=>open()}/>:<>
        <div className="stx-tabs">
          <button aria-pressed={story} onClick={()=>setMode('story')}><Clock3 size={16}/>故事顺序</button>
          <button aria-pressed={!story} onClick={()=>setMode('chapter')}><ListOrdered size={17}/>章节顺序</button>
          <div className="spacer"/>
          {story&&undo&&<button className="txt" onClick={restoreOrder}><RotateCcw size={15}/>撤销排序</button>}
          {story&&<button className="txt" disabled={shown.length<2} onClick={sort}
            title="仅在显示的同类时间中重排。日期、第几天、时分各自排序，未识别的时间保留原位。">
            <ArrowUpDown size={15}/>{filtered?'按时间排序筛选结果':'按时间排序'}
          </button>}
          {!story&&<small>跟随章节目录，同章按故事顺序排列</small>}
        </div>
        <div className="stx-filters" role="group" aria-label="筛选事件">
          <Select aria-label="筛选人物" value={filters.person} onChange={v=>change('person',v)} options={[['','全部人物'],...people.map(v=>[v,v])]}/>
          <Select aria-label="筛选地点" value={filters.place} onChange={v=>change('place',v)} options={[['','全部地点'],...places.map(v=>[v,v])]}/>
          <Select aria-label="筛选章节" value={filters.chapter} onChange={v=>change('chapter',v)}
            options={[['','全部章节'],[NO_CHAPTER,'未关联章节'],...chapters.map(c=>[c.id,c.title||'未命名章节'])]}/>
          {(issues.size>0||filters.review)&&<button className="stx-review" aria-pressed={filters.review} onClick={()=>change('review',!filters.review)}>
            <TriangleAlert size={14}/>待核 {issues.size}
          </button>}
          {filtered&&<button className="txt" onClick={reset}><X size={14}/>清除筛选</button>}
          <small>共 {shown.length} 个事件</small>
        </div>
        {!shown.length?<div className="stx-blank"><h2>没有符合条件的事件</h2>
          <button className="btn" onClick={reset}>查看全部事件</button></div>:
          <ol className="stx-track">{shown.map((e,i)=>{
            const chapter=chapters[chapterIndex.get(e.chapterId)]
            const time=e.time||'时间待定'
            const link=chapter?<button className="stx-link" title={'跳到'+chapter.title} onClick={()=>go(chapter.id)}>
              <BookOpen size={14}/><span>{chapter.title||'未命名章节'}</span>
            </button>:<span className="stx-unlinked">{e.chapterId?'原章节已删除':'未关联章节'}</span>
            return <li key={e.id} ref={node=>{if(node)rows.current.set(e.id,node);else rows.current.delete(e.id)}}>
              <div className="stx-when">{story?<strong>{time}</strong>:link}</div>
              <i className="stx-mark"/>
              <article className="stx-card">
                <div className="stx-top">
                  <button className="stx-title" onClick={()=>open(e)}>{e.title}</button>
                  <div className="stx-controls">
                    {story&&<><Icon icon={ArrowUp} size={15} label="上移事件" disabled={i===0} onClick={()=>move(i,-1)}/>
                      <Icon icon={ArrowDown} size={15} label="下移事件" disabled={i===shown.length-1} onClick={()=>move(i,1)}/></>}
                    <Icon icon={Pencil} size={15} label="编辑事件" onClick={()=>open(e)}/>
                    <Icon icon={Trash2} className="stx-remove" size={15} label="删除事件" onClick={()=>remove(e)}/>
                  </div>
                </div>
                <div className="stx-meta">
                  {story?link:<span><Clock3 size={14}/>{time}</span>}
                  {e.people.length>0&&<span><UserRound size={14}/>{e.people.join('、')}</span>}
                  {e.place&&<span><MapPin size={14}/>{e.place}</span>}
                  {e.thread&&<span>故事线 · {e.thread}</span>}
                </div>
                {e.text&&<p>{e.text}</p>}
                {issues.get(e.id)?.map((note,n)=><div className="stx-alert" key={n}><TriangleAlert size={14}/>待核 · {note}</div>)}
              </article>
            </li>
          })}</ol>}
      </>}
    </div>
  </section>
}
