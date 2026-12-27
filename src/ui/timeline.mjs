// A chapter keeps one current copy and a reversible sequence of small text patches.
// The cursor is stored with the patches so that redo survives an application restart.
export const fields=['text','title','summary']
const session=crypto.randomUUID()
export const getTrack=doc=>doc.track||{index:0,steps:[]}
export function capture(doc){
  return {text:doc.text||'',title:doc.title||'',summary:doc.summary||''}
}
const low=c=>c>=0xdc00&&c<=0xdfff
export function delta(old,value,field='text'){
  if(old===value)return null
  let at=0,a=old.length,b=value.length
  while(at<a&&at<b&&old.charCodeAt(at)===value.charCodeAt(at))at++
  if(at&&(low(old.charCodeAt(at))||low(value.charCodeAt(at))))at--
  while(a>at&&b>at&&old.charCodeAt(a-1)===value.charCodeAt(b-1)){a--;b--}
  if(low(old.charCodeAt(a))||low(value.charCodeAt(b))){a++;b++}
  const line=old.slice(0,at).split('\n').length
  return {field,at,line,old:old.slice(at,a),next:value.slice(at,b)}
}
function apply(doc,step,forward){
  for(const {field,at,old,next} of step.changes){
    const s=doc[field]||'',remove=forward?old:next
    if(s.slice(at,at+remove.length)!==remove)throw Error('这一版和正文不匹配，已停止还原。')
    doc[field]=s.slice(0,at)+(forward?next:old)+s.slice(at+remove.length)
  }
}
export function stateAt(doc,index){
  const t=getTrack(doc)
  if(!Number.isInteger(index)||index<0||index>t.steps.length)throw Error('找不到这一步改动。')
  const dest=capture(doc)
  if(t.index>index)for(let i=t.index-1;i>=index;i--)apply(dest,t.steps[i],false)
  else for(let i=t.index;i<index;i++)apply(dest,t.steps[i],true)
  return dest
}
export function moveTo(doc,index){
  if(!doc.track||doc.track.index===index)return
  const dest=stateAt(doc,index)
  Object.assign(doc,dest)
  doc.track.index=index
  doc.track.sealed=true
}
const trim=(s,n=18)=>{
  const str=Array.from(s.replace(/\n/g,'↵').replace(/ /g,'␣').replace(/　/g,'□'))
  return str.length>n?str.slice(0,n).join('')+'…':str.join('')
}
export function describe(change){
  const {field,line,old,next}=change
  const prefix=field==='title'?'章名':field==='summary'?'章纲':'第 '+line+' 行'
  const diff=old&&next?'「'+trim(old,10)+'」→「'+trim(next,10)+'」':(old?'删去':'新增')+'「'+trim(old||next)+'」'
  return prefix+' · '+diff
}
export function checkpoint(doc,label,force=false,version=capture(doc)){
  doc.history??=[]
  const last=doc.history[0]
  if(!force&&last&&fields.every(k=>version[k]===(last[k]||'')))return
  doc.history.unshift({...version,time:Date.now(),label})
  doc.history.length=Math.min(doc.history.length,25)
  if(doc.track)doc.track.sealed=true
}
function patches(before,after){
  return fields.map(k=>delta(before[k],after[k],k)).filter(Boolean)
}
export function record(doc,patch,options={}){
  const {name='',group='',detail='',batch='',now=Date.now()}=options
  const before=capture(doc),after={...before,...patch}
  let changes=patches(before,after)
  if(!changes.length)return
  doc.track??={index:0,steps:[]}
  const t=doc.track
  if(t.index<t.steps.length){
    checkpoint(doc,'分支前的最新稿',true,stateAt(doc,t.steps.length))
    t.steps.splice(t.index)
  }
  const prev=t.steps.at(-1),cur=changes[0],p=prev?.changes[0]
  let start=now
  // Adjacent keystrokes share one step, unlike paste, replace, AI or explicit checkpoints.
  if(group&&prev&&!t.sealed&&prev.session===session&&prev.group===group&&
    changes.length===1&&prev.changes.length===1&&p.field===cur.field&&
    now-prev.time<2800&&now-prev.start<24000&&
    cur.at<=p.at+p.next.length+1&&cur.at+cur.old.length>=p.at-1&&
    !(p.next&&!p.old&&cur.old&&!cur.next)&&
    !(p.next&&!p.old&&cur.next.includes('\n')&&!p.next.endsWith('\n'))){
    const original=stateAt(doc,t.index-1)
    t.steps.pop()
    changes=patches(original,after)
    start=prev.start
  }
  if(changes.length){
    const x=changes[0]
    const kind=x.field==='title'?'修改章名':x.field==='summary'?'编辑章纲':!x.next?'删除文字':!x.old?'输入文字':'改写文字'
    t.steps.push({time:now,start,session,group,name:name||kind,detail:detail||describe(x),batch,changes})
  }
  if(t.steps.length>120)t.steps.splice(0,t.steps.length-120)
  let size=0
  for(let i=t.steps.length-1;i>=0;i--){
    for(const x of t.steps[i].changes)size+=x.old.length+x.next.length
    if(size>800000&&i<t.steps.length-1){t.steps.splice(0,i+1);break}
  }
  t.index=t.steps.length
  t.sealed=false
  Object.assign(doc,after)
}
export function outlineDoc(b){
  return {title:'全书大纲',text:b.outline||'',summary:'',track:b.outlineTrack,history:b.outlineHistory||[]}
}
export function withOutline(b,fn){
  const o=outlineDoc(b)
  fn(o)
  b.outline=o.text
  b.outlineTrack=o.track
  b.outlineHistory=o.history
}
