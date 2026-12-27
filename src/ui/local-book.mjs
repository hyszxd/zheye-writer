import schema from '../shared/book-schema.cjs'
const {validate,BOOK,EXTRA}=schema
export const chapters=b=>b.volumes.flatMap(v=>v.chapters)
export const copy=x=>JSON.parse(JSON.stringify(x))
export function transportBook(b){
  const data=Object.fromEntries([...BOOK,...EXTRA].filter(k=>b[k]!==undefined).map(k=>[k,b[k]]))
  return validate(copy(data))
}
const changed=(x,y)=>JSON.stringify(x)!==JSON.stringify(y)
const groups=[
  ['notes','设定与伏笔',n=>[n.kind,n.title,...n.aliases||[],n.text,n.plantId,n.dueId,n.payoffId]],
  ['marks','书签与批注',m=>[m.kind,m.text,m.quote,m.done?'已完成':'待办',m.chapterId]],
  ['events','故事时序',e=>[e.title,e.time,e.place,e.people.join('、'),e.thread,e.text,e.chapterId]],
  ['relations','人物关系',r=>[r.from,r.to,r.text]]
]
function view(c){
  return [c.title,c.stage||'',c.summary?'章纲 · '+c.summary:'',c.text,...(c.variants||[]).map(v=>'试写 · '+v.title+'\n'+v.text)].filter(Boolean).join('\n')
}
export function transferDiff(local,incoming){
  if(!local)return []
  const before=new Map(chapters(local).map(c=>[c.id,c]))
  const after=new Map(chapters(incoming).map(c=>[c.id,c]))
  const rows=[]
  for(const key of new Set([...after.keys(),...before.keys()])){
    const l=before.get(key),r=after.get(key)
    const body=l?view(l):'',next=r?view(r):''
    if(!l||!r||body!==next)rows.push({key:'c:'+key,title:(r||l).title,left:body,right:next,
      available:!!r,tag:!r?'仅本机':!l?'对方新增':'正文或章纲'})
  }
  if(local.outline!==incoming.outline)rows.push({key:'outline',title:'全书大纲',left:local.outline,right:incoming.outline,available:true,tag:'大纲'})
  const labels=b=>new Map(chapters(b).map(c=>[c.id,c.title]))
  const lm=labels(local),rm=labels(incoming)
  for(const [field,tag,info] of groups){
    const mine=new Map((local[field]||[]).map(x=>[x.id,x]))
    for(const n of incoming[field]||[]){
      const v=mine.get(n.id)
      if(!changed(v,n))continue
      const body=(v,m)=>v?info(v).filter(Boolean).map(x=>m.get(x)||x).join('\n'):''
      rows.push({key:field+':'+n.id,title:n.title||n.kind||tag,tag:v?tag:'新增 · '+tag,available:true,left:body(v,lm),right:body(n,rm)})
    }
  }
  const meta=b=>[b.title,b.author,b.styleGuide||'',...b.volumes.map(v=>[v.title,...v.chapters.map(c=>c.title)].join(' / ')),
    ...groups.map(([key,label])=>label+' · '+(b[key]||[]).length)].join('\n')
  if(meta(local)!==meta(incoming))rows.push({key:'info',title:'书名、目录及资料概况',left:meta(local),right:meta(incoming),tag:'整书信息',available:false})
  return rows
}
export function mergeLocal(local,incoming,selected){
  if(!local||local.id!==incoming.id||!selected.size)throw Error('请先选择要合并的内容。')
  const out=copy(local)
  const index=new Map(chapters(out).map(c=>[c.id,c]))
  for(const vol of incoming.volumes)for(const c of vol.chapters){
    if(!selected.has('c:'+c.id))continue
    if(index.has(c.id)){
      const obj=index.get(c.id)
      for(const k of Object.keys(obj))delete obj[k]
      Object.assign(obj,copy(c))
    }else{
      let target=out.volumes.find(v=>v.id===vol.id)
      if(!target){target={id:vol.id,title:vol.title,chapters:[]};out.volumes.push(target)}
      target.chapters.push(copy(c))
    }
  }
  if(selected.has('outline')){
    out.outline=incoming.outline;out.outlineHistory=copy(incoming.outlineHistory||[])
    if(incoming.outlineTrack)out.outlineTrack=copy(incoming.outlineTrack)
    else delete out.outlineTrack
  }
  for(const [field] of groups)for(const n of incoming[field]||[]){
    if(!selected.has(field+':'+n.id))continue
    out[field]??=[]
    const where=out[field].findIndex(x=>x.id===n.id)
    if(where===-1)out[field].push(copy(n))
    else out[field][where]=copy(n)
  }
  out.updated=Date.now()
  transportBook(out)
  return out
}
// Never infer identity from a title, overwrite a different book or propagate deletions on merge.
export function receiveBook(shelf,incoming,action,selected=new Set()){
  const target=shelf.books.findIndex(b=>b.id===incoming.id)
  const prev=target===-1?null:shelf.books[target]
  function duplicate(b,suffix){
    const item=copy(b)
    item.id=crypto.randomUUID()
    let stem=b.title+'（'+suffix+'）'
    item.title=stem
    let i=2
    while(shelf.books.some(b=>b.title===item.title))item.title=stem+' '+i++
    delete item.sprint
    return item
  }
  if(!['new','merge','replace','copy'].includes(action))throw Error('请选择接收方式。')
  const book=transportBook(incoming)
  if(action==='new'&&prev)throw Error('本机已有此书，请先核对版本。')
  const next=action==='merge'?mergeLocal(prev,book,selected):action==='copy'?duplicate(book,'接收副本'):book
  if(prev&&action!=='copy'){
    const archive=duplicate(prev,'传输前备份')
    if(prev.sprint)next.sprint=prev.sprint
    shelf.books[target]=next
    shelf.books.push(archive)
  }else shelf.books.unshift(next)
  shelf.active=next.id
  return next
}
