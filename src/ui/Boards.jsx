import React,{useRef,useState} from 'react'
import {
  ArrowLeftRight,ArrowRight,ArrowUpRight,BookOpen,Check,Clock3,LayoutGrid,
  MapPin,Network,Pencil,Plus,Search,Trash2,UserRound,UsersRound,X
} from 'lucide-react'
import {Dialog,Icon,Select,all,discard,id,putChange,useApp} from './shared'
import {EventDialog} from './Timeline.jsx'
import './boards.css'

const unique=values=>[...new Set(values.filter(Boolean))]
const modes=[['chapter','章节'],['people','人物'],['place','地点'],['thread','故事线']]
const clip=(s,n)=>Array.from(s).length>n?Array.from(s).slice(0,n-1).join('')+'…':s
const contains=(values,query)=>!query||values.some(v=>v?.toLowerCase().includes(query))
const blank={title:'',time:'',place:'',people:[],text:'',thread:''}

function SearchField({value,setValue,placeholder}){
  return <div className="sb-search">
    <Search size={15}/><input aria-label={placeholder} placeholder={placeholder} value={value} onChange={e=>setValue(e.target.value)}/>
    {value&&<Icon size={14} label="清空搜索" icon={X} onClick={()=>setValue('')}/>}
  </div>
}

// A scene exists once in book.events. The groups below are projections, so
// editing an event in one character's lane updates everyone else's lane too.
function groupCards(book,mode,query){
  const groups=new Map()
  const chapters=all(book)
  const chapterTitles=new Map(chapters.map(c=>[c.id,c.title]))
  function group(key,name,chapter){
    if(!groups.has(key))groups.set(key,{key,name,chapter,events:[]})
    return groups.get(key)
  }
  if(mode==='chapter')chapters.forEach(c=>group(c.id,c.title||'未命名章节',c))
  const noteKind=mode==='people'?'人物':mode==='place'?'地点':''
  if(noteKind)book.notes.filter(n=>n.kind===noteKind).forEach(n=>group(n.title,n.title))
  for(const e of book.events||[]){
    const keys=mode==='chapter'?[chapterTitles.has(e.chapterId)?e.chapterId:'']:
      mode==='people'?e.people:[e[mode]]
    const unassigned={chapter:'未关联章节',people:'未填写人物',place:'未填写地点',thread:'未分配故事线'}[mode]
    const fields=[e.title,e.time,e.place,e.thread,e.text,chapterTitles.get(e.chapterId),...e.people]
    if(!contains(fields,query))continue
    for(const key of keys.length?keys:[''])group(key||'',key||unassigned).events.push(e)
  }
  return [...groups.values()].filter(g=>g.events.length||contains([g.name,g.chapter?.summary],query))
}

function Scenes({mode,focus,setFocus,groups,open}){
  const {book,ch,go}=useApp()
  const chapterTitles=new Map(all(book).map(c=>[c.id,c.title]))
  const shown=focus===null?groups:groups.filter(g=>g.key===focus)
  const label=modes.find(([id])=>id===mode)[1]
  const add=group=>open({kind:'event',defaults:{
    ...blank,chapterId:mode==='chapter'?group.key:ch.id,
    ...(mode==='people'?{people:group.key?[group.key]:[]}:mode!=='chapter'?{[mode]:group.key}:{})
  }})
  return <div className="sb-scenes">
    <div className="sb-groups">
      <button aria-pressed={focus===null} onClick={()=>setFocus(null)}>全部{label}</button>
      {groups.map(g=><button key={g.key} aria-pressed={g.key===focus} onClick={()=>setFocus(g.key)} title={g.name}>
        <span>{g.name}</span><small>{g.events.length}</small>
      </button>)}
    </div>
    <div className="sb-cards" key={mode+focus}>
      {!shown.length&&<div className="sb-empty">
        <LayoutGrid size={34}/><h3>{groups.length?'未找到对应的分组':'这里还没有匹配的场景'}</h3>
        <p>给场景填上{label}，就能从这里追踪相关情节。</p>
      </div>}
      {shown.map(g=><section key={g.key}>
        <div className="sb-section">
          <h3>{g.name}</h3>
          {g.chapter&&<Icon label="跳到正文" icon={ArrowUpRight} size={15} onClick={()=>go(g.chapter.id)}/>}
          <div className="spacer"/>
          {g.chapter&&<button className="txt" onClick={()=>open({kind:'summary',item:g.chapter})}><Pencil size={13}/>{g.chapter.summary?'编辑梗概':'添加梗概'}</button>}
          <button className="txt" onClick={()=>add(g)}><Plus size={15}/>添加场景</button>
        </div>
        {g.chapter?.summary&&<p className="sb-summary"><b>梗概</b>{g.chapter.summary}</p>}
        {!g.events.length&&<button className="sb-placeholder" onClick={()=>add(g)}>
          <Plus size={15}/>{g.chapter?'为这一章记录场景，卡片会同步到时间线':'添加相关场景'}
        </button>}
        <div className="sb-grid">{g.events.map(e=><article className="sb-card" key={e.id}>
          <div className="sb-line">
            <button className="sb-event-name" onClick={()=>open({kind:'event',item:e})}>{e.title}</button>
            <Icon icon={Pencil} size={14} label="编辑场景" onClick={()=>open({kind:'event',item:e})}/>
            <Icon icon={Trash2} className="sb-remove" size={14} label="删除场景" onClick={()=>open({kind:'remove',item:e,type:'事件'})}/>
          </div>
          <div className="sb-facts">
            {e.thread&&<b>{e.thread}</b>}
            {e.time&&<span><Clock3 size={13}/>{e.time}</span>}
            {e.place&&<span><MapPin size={13}/>{e.place}</span>}
            {e.people.length>0&&<span><UserRound size={13}/>{e.people.join('、')}</span>}
          </div>
          {e.text&&<p title={e.text}>{e.text}</p>}
          {mode!=='chapter'&&chapterTitles.has(e.chapterId)&&<button className="sb-jump" onClick={()=>go(e.chapterId)}>
            <BookOpen size={13}/>{chapterTitles.get(e.chapterId)}<ArrowUpRight size={13}/>
          </button>}
        </article>)}</div>
      </section>)}
    </div>
  </div>
}

function Connections({links,focus,setFocus,open}){
  const [highlight,setHighlight]=useState(null)
  const pairs=new Map(),degree=new Map()
  for(const edge of links){
    const key=JSON.stringify([edge.from,edge.to].sort())
    if(!pairs.has(key)){
      pairs.set(key,[])
      for(const s of [edge.from,edge.to])degree.set(s,(degree.get(s)||0)+1)
    }
    pairs.get(key).push(edge)
  }
  if(!links.length)return <div className="sb-empty">
    <UsersRound size={40}/><h3>{focus?'没有找到这个人物的关系':'没有匹配的人物关系'}</h3>
    <p>选择设定里的人物，或直接输入两个姓名，再写下他们之间的联系。</p>
    <button className="btn" onClick={()=>open({kind:'relation'})}><Plus size={15}/>添加一条关系</button>
  </div>
  const people=[...degree.keys()].sort((a,b)=>degree.get(b)-degree.get(a))
  const hub=focus||(degree.get(people[0])>=3?people[0]:null)
  const ring=people.filter(p=>p!==hub)
  const radius=Math.max(125,Math.ceil(ring.length*24))
  const width=2*radius+225,height=2*radius+90,cx=width/2,cy=height/2
  const positions=new Map()
  if(hub)positions.set(hub,[cx,cy])
  ring.forEach((name,i)=>{
    const angle=2*Math.PI*i/ring.length-(ring.length<3?0:Math.PI/2)
    positions.set(name,[cx+(radius+58)*Math.cos(angle),cy+(ring.length===2&&hub?65:radius)*Math.sin(angle)])
  })
  if(people.length===2){
    positions.set(people[0],[cx-124,cy])
    positions.set(people[1],[cx+124,cy])
  }
  return <div className="sb-relations">
    <div className="sb-map">
      <svg viewBox={'0 0 '+width+' '+height} style={{minWidth:width*.79,minHeight:height*.79}} aria-label="人物关系图">
        <defs><marker id="sb-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto-start-reverse">
          <path d="M0 0L6 3 0 6Z" fill="var(--accent)"/>
        </marker></defs>
        {[...pairs].map(([key,edges])=>{
          const edge=edges[0], reverse=edges.some(e=>e.to===edge.from)
          const [x,y]=positions.get(edge.from),[u,v]=positions.get(edge.to)
          const len=Math.hypot(u-x,v-y),dx=(u-x)/len,dy=(v-y)/len
          const label=edges.length>1?edges.length+' 条关系':clip(edge.text.replace(/\s+/g,' '),Math.min(9,Math.max(3,Math.floor((len-82)/13))))
          const active=edges.some(e=>e.id===highlight)
          const tw=Array.from(label).length*12+12
          return <g key={key} className={'sb-edge'+(active?' sb-lit':'')}
            onMouseEnter={()=>setHighlight(edge.id)} onMouseLeave={()=>setHighlight(null)}>
            <title>{edges.map(e=>e.title+' · '+e.text).join('\n')}</title>
            <line x1={x+dx*36} y1={y+dy*36} x2={u-dx*36} y2={v-dy*36}
              markerStart={reverse?'url(#sb-arrow)':undefined} markerEnd="url(#sb-arrow)"/>
            {(active||pairs.size<=7)&&<g transform={'translate('+(x+u)/2+','+(y+v)/2+')'}>
              <rect x={-tw/2} y="-10" width={tw} height="20" rx="5"/>
              <text y="4">{label}</text>
            </g>}
          </g>
        })}
        {people.map(name=>{
          const [x,y]=positions.get(name)
          const letters=Array.from(clip(name,8)),split=letters.length>4
          const activate=()=>setFocus(focus===name?'':name)
          return <g key={name} className={'sb-node'+(name===hub?' sb-hub':'')} transform={'translate('+x+','+y+')'}
            role="button" tabIndex={0} aria-label={'查看人物 '+name} onClick={activate}
            onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();activate()}}}>
            <title>{name}</title><circle r="33"/>
            <text y={split?-4:5}>{letters.slice(0,4).join('')}</text>
            {split&&<text y="13">{letters.slice(4).join('')}</text>}
          </g>
        })}
      </svg>
    </div>
    <div className="sb-edges">
      <div className="sb-tally">{people.length} 人 · {links.length} 条关系<span>点击人物筛选</span></div>
      {links.map(e=><div key={e.id} className={'sb-detail'+(e.id===highlight?' sb-selected':'')}
        onMouseEnter={()=>setHighlight(e.id)} onMouseLeave={()=>setHighlight(null)}>
        <div className="sb-line">
          <strong>{e.from}<ArrowRight size={14}/>{e.to}</strong>
          <Icon icon={Pencil} label="编辑关系" size={14} onClick={()=>open({kind:'relation',item:e})}/>
          <Icon icon={Trash2} label="删除关系" className="sb-remove" size={14} onClick={()=>open({kind:'remove',item:e,type:'人物关系'})}/>
        </div>
        <p>{e.text}</p>
      </div>)}
    </div>
  </div>
}

function EditDetail({item,summary,initial,people,back,save}){
  const [from,setFrom]=useState(item?.from||initial||''),[to,setTo]=useState(item?.to||'')
  const [text,setText]=useState((summary?item.summary:item?.text)||'')
  const [target,setTarget]=useState(from?'to':'from'),[dirty,setDirty]=useState(false),[leaving,setLeaving]=useState(false)
  const second=useRef()
  const valid=summary||from.trim()&&to.trim()&&from.trim()!==to.trim()&&text.trim()
  const title=summary?'编辑章节梗概':item?'编辑关系':'新建关系'
  function close(){if(dirty)setLeaving(true);else back()}
  function change(){setDirty(true);setLeaving(false)}
  function pick(name){
    change()
    if(target==='from'){setFrom(name);setTarget('to');second.current.focus()}
    else setTo(name)
  }
  function submit(e){
    e.preventDefault()
    if(!valid)return
    save(summary?text:{id:item?.id||id(),from:from.trim(),to:to.trim(),text:text.trim(),title:from.trim()+' → '+to.trim()})
  }
  return <Dialog title={title} width={540} close={close} footer={leaving?<React.Fragment>
    <span className="muted">放弃未保存的更改？</span><div className="spacer"/>
    <button className="btn" onClick={()=>setLeaving(false)}>继续编辑</button><button className="btn danger" onClick={back}>放弃更改</button>
  </React.Fragment>:<>
    <button className="btn" onClick={close}>取消</button>
    <button className="btn primary" type="submit" form="sb-edit" disabled={!valid}>{summary?'保存梗概':'保存关系'}</button>
  </>}>
    <form id="sb-edit" onSubmit={submit} onChange={change}>
      {!summary&&<>
        <div className="sb-endpoints">
          <label>人物甲<input className="field" data-start={!from||undefined} maxLength={120} placeholder="选择或填写姓名" value={from} onChange={e=>setFrom(e.target.value)} onFocus={()=>setTarget('from')}/></label>
          <Icon icon={ArrowLeftRight} label="交换方向" onClick={()=>{change();setFrom(to);setTo(from)}}/>
          <label>人物乙<input className="field" data-start={!!from||undefined} ref={second} maxLength={120} placeholder="选择或填写姓名" value={to} onChange={e=>setTo(e.target.value)} onFocus={()=>setTarget('to')}/></label>
        </div>
        {people.length>0&&<div className="sb-people">
          {people.map(name=><button key={name} type="button" aria-pressed={name===from||name===to} onClick={()=>pick(name)}>
            {(name===from||name===to)&&<Check size={12}/>}{name}
          </button>)}
        </div>}
        {from.trim()&&from.trim()===to.trim()&&<small className="danger">请选择两个不同的人物。</small>}
      </>}
      <label>{summary?item.title:'关系描述'}<textarea className="field" aria-label={summary?'章节梗概':'关系描述'} data-start={summary||undefined} value={text}
        onChange={e=>setText(e.target.value)} placeholder={summary?'记录本章情节或待写内容…':'从人物甲到人物乙，比如「曾经的搭档，如今互相隐瞒线索」'} rows={summary?7:4}/></label>
    </form>
  </Dialog>
}

export function Boards(){
  const {book,ch,edit,toast}=useApp()
  const [graph,setGraph]=useState(false),[mode,setMode]=useState('chapter')
  const [query,setQuery]=useState(''),[group,setGroup]=useState(null),[person,setPerson]=useState('')
  const [form,open]=useState(null)
  const relations=book.relations||[]
  const actors=unique(relations.flatMap(e=>[e.from,e.to]))
  const names=unique([...book.notes.filter(n=>n.kind==='人物').map(n=>n.title),...actors,...(book.events||[]).flatMap(e=>e.people)])
  const q=query.trim().toLowerCase()
  const groups=groupCards(book,mode,q)
  const links=relations.filter(e=>(!person||e.from===person||e.to===person)&&contains([e.from,e.to,e.text],q))
  const back=()=>open(null)
  const clear=()=>{setGroup(null);setPerson('');setQuery('')}
  function save(value){
    if(form.kind==='summary'){
      edit(b=>putChange(b,all(b).find(c=>c.id===form.item.id),{summary:value},{group:'summary'}))
    }else{
      const key=form.kind==='event'?'events':'relations'
      edit(b=>{
        b[key]??=[]
        if(form.item)b[key]=b[key].map(e=>e.id===value.id?value:e)
        else b[key].push(value)
      })
      setQuery('')
      if(graph&&person&&person!==value.from&&person!==value.to)setPerson('')
      if(!graph&&group!==null){
        const groupKey=mode==='chapter'?value.chapterId:mode==='people'?value.people[0]:value[mode]
        if(!(mode==='people'&&value.people.includes(group)))setGroup(groupKey||'')
      }
    }
    back()
    toast(form.kind==='event'?'场景已同步到时间线':form.kind==='summary'?'梗概已保存':'人物关系已保存')
  }
  function remove(){
    const key=form.type==='事件'?'events':'relations'
    edit((b,c,d)=>{
      const index=b[key].findIndex(e=>e.id===form.item.id)
      if(index<0)return
      discard(d,{kind:form.type,value:form.item,bookId:b.id,bookName:b.title,index})
      b[key].splice(index,1)
    })
    clear()
    back()
    toast('已移入回收站')
  }
  if(form?.kind==='event')return <EventDialog unit="场景" item={form.item} defaults={form.defaults} onSave={save} onClose={back}/>
  if(form?.kind==='remove')return <Dialog title={'删除'+(graph?'关系':'场景')} close={back} footer={<>
    <button className="btn" onClick={back}>取消</button><button className="btn danger" onClick={remove}>移入回收站</button>
  </>}><p className="explain">确定删除「{form.item.title}」吗？{!graph&&'时间线中的对应事件也会删除。'}可在书架回收站中恢复。</p></Dialog>
  if(form)return <EditDetail item={form.item} summary={form.kind==='summary'} initial={person} people={names} back={back} save={save}/>
  const selected=groups.find(g=>g.key===group)
  function create(){
    if(graph){open({kind:'relation'});return}
    const defaults={...blank,chapterId:ch.id}
    if(selected){
      if(mode==='chapter')defaults.chapterId=group
      else if(mode==='people')defaults.people=group?[group]:[]
      else defaults[mode]=group
    }
    open({kind:'event',defaults})
  }
  return <Dialog title="故事看板" width={1100}>
    <div className="sb-toolbar">
      <div className="sb-tabs">
        <button aria-pressed={!graph} onClick={()=>{setGraph(false);clear()}}><LayoutGrid size={16}/>剧情卡</button>
        <button aria-pressed={graph} onClick={()=>{setGraph(true);clear()}}><Network size={16}/>人物关系</button>
      </div>
      <div className="spacer"/>
      {graph?<Select aria-label="筛选人物关系" value={person} onChange={setPerson} options={[['','全部人物'],...actors.map(s=>[s,s])]}/>:
        <Select aria-label="剧情卡分组" value={mode} onChange={v=>{setGroup(null);setMode(v)}} options={modes.map(([k,s])=>[k,'按'+s])}/>}
      <SearchField value={query} setValue={v=>{setQuery(v);setGroup(null)}} placeholder={graph?'搜索姓名或关系':'搜索场景或梗概'}/>
      <button className="btn primary" onClick={create}><Plus size={16}/>{graph?'新建关系':'新建场景'}</button>
    </div>
    {graph?<Connections links={links} focus={person} setFocus={setPerson} open={open}/>:
      <Scenes {...{mode,open,groups}} focus={group} setFocus={setGroup}/>}
  </Dialog>
}
