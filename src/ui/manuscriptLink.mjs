import {checkpoint,record,withOutline} from './timeline.mjs'

// Keep tracking information on the library, outside the exported book and its cloud data.
const plain=s=>String(s??'').replace(/\r\n?/g,'\n').replace(/\n+$/,'')
export function chapterNumber(title){
  const found=title.match(/^第([〇零一二三四五六七八九十百千万两\d]+)章/)
  if(!found)return null
  if(/^\d+$/.test(found[1]))return Number(found[1])
  let total=0,block=0,digit=0
  for(const c of found[1].replaceAll('〇','零').replaceAll('两','二')){
    const n='零一二三四五六七八九'.indexOf(c)
    if(n>=0)digit=digit*10+n
    else if(c==='万'){total+=(block+digit||1)*10000;block=digit=0}
    else{block+=(digit||1)*({十:10,百:100,千:1000}[c]);digit=0}
  }
  return total+block+digit
}
const uuid=()=>crypto.randomUUID()
const digest=async value=>{
  const bytes=new TextEncoder().encode(JSON.stringify(value))
  const buf=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(buf),n=>n.toString(16).padStart(2,'0')).join('')
}
const noteData=n=>({kind:n.kind,title:n.title,aliases:n.aliases||[],text:plain(n.text),
  plantId:n.plantId||'',dueId:n.dueId||'',payoffId:n.payoffId||''})
function revision(doc,patch){
  checkpoint(doc,'本地联动前',true)
  record(doc,patch,{name:'本地稿件联动'})
}
const describe=d=>d?[d.title,d.aliases?.join('、'),d.text].filter(Boolean).join('\n\n'):'（折页行舟里已删除）'
export async function planLink(state,source,decision=null){
  const {bookId,rev}=source
  const original=state.books.find(b=>b.id===bookId)
  const warnings=[...source.warnings],conflicts=[]
  if(!original)return {warnings:['联动的作品不在这份书架里。'],conflicts,changed:0}
  const book=structuredClone(original)
  const previous=state.manuscriptLink?.bookId===bookId?state.manuscriptLink.items:{}
  const items={...previous}
  const seen=new Set()
  let changed=0,dirty=false,resolved=false
  const chapters=book.volumes.flatMap(v=>v.chapters)
  async function pair(key,label,targets,fromSource,read,write){
    seen.add(key)
    const base=items[key]
    if(targets.length>1){warnings.push('折页行舟内有多项匹配，已略过 '+label);return}
    const target=targets[0],local=target?read(target):null
    const [incoming,current]=await Promise.all([digest(fromSource),digest(local)])
    if(base?.hash===incoming)return
    const approved=decision&&decision.rev===rev&&decision.key===key&&decision.current===current
    const occupied=base?(!target||base.hash!==current):Boolean(target)
    if(occupied&&current!==incoming&&!approved){
      conflicts.push({key,label,rev,current,before:describe(local),after:describe(fromSource)})
      return
    }
    if(approved)resolved=true
    let id=target?.id||base?.id||''
    if(current!==incoming&&!(approved&&decision.keep)){
      id=write(target,fromSource)
      changed++
    }
    items[key]={hash:incoming,id,label}
    dirty=true
  }
  const byNumber=new Map()
  for(const c of source.chapters){
    const num=chapterNumber(c.file)
    if(num==null||num!==chapterNumber(c.title)){warnings.push('文件名与章号不符 '+c.file);continue}
    if(!byNumber.has(num))byNumber.set(num,[])
    byNumber.get(num).push(c)
  }
  for(const [num,group] of [...byNumber].sort(([a],[b])=>a-b)){
    const key='chapter:'+num,base=items[key]
    if(group.length!==1){warnings.push('章号重复，已保留折页行舟原稿 '+group.map(c=>c.file).join('、'));seen.add(key);continue}
    const {title,text}=group[0]
    const matches=chapters.filter(c=>chapterNumber(c.title)===num||c.id===base?.id)
    if(base&&matches.some(c=>c.id!==base.id)){warnings.push('章号已由其他章节占用 '+title);seen.add(key);continue}
    await pair(key,title,matches,{title,text},c=>({title:c.title,text:plain(c.text)}),(target,patch)=>{
      if(target)revision(target,patch)
      else{
        target={id:uuid(),...patch,history:[],summary:''}
        const next=chapters.find(c=>chapterNumber(c.title)>num)
        const volume=book.volumes.find(v=>v.chapters.includes(next))||book.volumes.at(-1)
        const at=next?volume.chapters.indexOf(next):volume.chapters.length
        volume.chapters.splice(at,0,target)
        chapters.splice(next?chapters.indexOf(next):chapters.length,0,target)
      }
      return target.id
    })
  }
  if(source.outline!==null){
    await pair('outline','全书大纲',book.outline||items.outline?[book]:[],{text:plain(source.outline)},
      b=>({text:plain(b.outline)}),(_,patch)=>{withOutline(book,o=>revision(o,patch));return book.id})
  }
  const ids=new Map(chapters.map(c=>[c.title,c.id]))
  for(const note of source.notes){
    const key='card:'+note.kind+':'+note.title,base=items[key]
    if(seen.has(key)){warnings.push('设定卡重名 '+note.title);continue}
    const matches=book.notes.filter(n=>n.id===base?.id||(note.kind===n.kind&&note.title===n.title))
    if(base&&matches.some(n=>n.id!==base.id)){warnings.push('设定卡已更换 '+note.title);seen.add(key);continue}
    const data=noteData({...note,plantId:ids.get(note.plant),dueId:ids.get(note.due),payoffId:ids.get(note.payoff)})
    await pair(key,note.title,matches,data,noteData,(target,patch)=>{
      if(!target){target={id:uuid()};book.notes.push(target)}
      Object.assign(target,patch)
      return target.id
    })
  }
  for(const [k,p] of Object.entries(previous))if(!seen.has(k))warnings.push('未找到原文件，已保留 '+p.label)
  if(changed)book.updated=Date.now()
  const next=dirty?{...state,books:state.books.map(b=>b.id===bookId?book:b),manuscriptLink:{bookId,items}}:null
  return {next,warnings,conflicts,changed,resolved}
}
