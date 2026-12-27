import React,{useEffect,useState} from 'react'
import {BookOpen,DatabaseBackup,HardDrive,FolderOpen,RotateCcw,Trash2,ShieldCheck,CheckCircle2,CircleAlert,LoaderCircle} from 'lucide-react'
import {useApp,Icon} from './shared'
import './locations.css'

const api=window.zheye
const rows=[['library','书架',BookOpen],['backups','备份',DatabaseBackup],['cache','缓存',HardDrive]]
function size(bytes){
  if(bytes==null)return '暂时无法统计'
  if(bytes<1024)return bytes+' B'
  if(bytes<1048576)return (bytes/1024).toFixed(1)+' KB'
  if(bytes<1073741824)return (bytes/1048576).toFixed(1)+' MB'
  return (bytes/1073741824).toFixed(2)+' GB'
}
export function Locations(){
  const {flushLocal,refreshLocations}=useApp()
  const [info,setInfo]=useState(null),[draft,setDraft]=useState(null),[busy,setBusy]=useState(false)
  const [confirmation,confirm]=useState(false),[message,report]=useState(null)
  const error=e=>report({error:true,text:e.message||'操作失败，请重新尝试。'})
  useEffect(()=>{
    let live=true
    api.locationStatus().then(result=>{
      if(live){setInfo(result);setDraft(result.paths)}
    }).catch(e=>{if(live)error(e)})
    return ()=>{live=false}
  },[])
  if(!info)return <p className={message?'danger':'muted'}>{message?.text||'正在读取存储信息…'}</p>
  const changes=rows.filter(([key])=>draft[key]!==info.paths[key])
  const description={
    library:'当前书架 '+size(info.librarySize)+'，含正文、大纲、历史和设定',
    backups:info.backupCount+' 份本地备份 · '+size(info.backupSize),
    cache:'可清理的网络缓存 '+size(info.cacheSize)
  }
  async function pick(key){
    setBusy(true)
    try{
      const path=await api.locationPick(key)
      if(path){setDraft({...draft,[key]:path});report(null);confirm(false)}
    }catch(e){error(e)}finally{setBusy(false)}
  }
  async function apply(){
    report(null);setBusy(true)
    try{
      if(!await flushLocal())throw Error('当前稿件尚未保存，请先保存书架再迁移。')
      const result=await api.locationApply({...draft,allowMissingBackups:!!info.backupWarning})
      setInfo(result);setDraft(result.paths)
      await refreshLocations()
      report({text:result.pendingRestart?'位置已保存。退出并重新打开折页行舟后，缓存将使用新目录。':'位置已更新，原有文件已保留。'})
    }catch(e){error(e)}finally{confirm(false);setBusy(false)}
  }
  async function clear(){
    report(null);setBusy(true)
    try{
      const result=await api.locationClearCache()
      setInfo(result)
      report({text:'已清理本次运行的网络缓存。书稿、备份和账号配置均未改动。'})
    }catch(e){error(e)}finally{setBusy(false)}
  }
  function reset(paths){setDraft({...draft,...paths});confirm(false);report(null)}
  return <div className="loc-pane">
    <p className="loc-intro">更改时选择父目录，折页行舟会为书架、备份和缓存各建一个独立文件夹。</p>
    {rows.map(([key,label,Picture])=>{
      const changed=draft[key]!==info.paths[key]
      return <section className="loc-row" key={key}>
        <div className="loc-head">
          <Picture size={17}/><strong>{label}位置</strong><span>{description[key]}</span>
          <div className="spacer"/>
          <Icon icon={FolderOpen} size={16} label={'打开当前'+label+'位置'} disabled={busy} onClick={()=>api.locationOpen(key).catch(error)}/>
          <button className="btn" disabled={busy} aria-label={'更改'+label+'位置'} onClick={()=>pick(key)}>更改</button>
        </div>
        <div className={'loc-path'+(changed?' loc-changed':'')} title={draft[key]}>
          <span>{changed?'待应用 · ':''}{draft[key]}</span>
          {draft[key]!==info.defaults[key]&&<button className="mj-pref-link" disabled={busy} onClick={()=>reset({[key]:info.defaults[key]})}>用默认位置</button>}
        </div>
        {changed&&<small className="loc-prev">原位置 · {info.paths[key]}</small>}
        {key==='cache'&&info.pendingRestart&&<small className="loc-prev">本次运行仍用 {info.activeCache}，重启后切换。</small>}
        {key==='cache'&&info.cacheWarning&&<small className="loc-warning">{info.cacheWarning}</small>}
        {key==='backups'&&info.backupWarning&&<small className="loc-warning">{info.backupWarning}</small>}
      </section>
    })}
    {confirmation?<div className="mj-pref-note loc-confirm"><ShieldCheck size={17}/><div>
      <strong>确认更改{changes.map(r=>r[1]).join('、')}位置？</strong>
      <p>先保存书稿，再复制并校验需要迁移的文件。原件会保留，切换后只更新新位置。返回已有位置时，较早的同名文件会先另存。</p>
      {changes.some(([k])=>k==='backups')&&info.backupWarning&&<p className="danger">{info.backupWarning}</p>}
      {changes.some(([k])=>k==='cache')&&<p>缓存将在下次启动时重新生成，旧缓存不会自动删除。</p>}
    </div></div>:<div className="mj-pref-note">
      <ShieldCheck size={17}/><span>书架和备份会随位置更改复制，原件保留。缓存位置重启后生效。清理只针对网络缓存，不删除书稿、备份或其他目录。</span>
    </div>}
    {message&&<div role="status" className={'mj-pref-status'+(message.error?' mj-pref-error':'')}>
      {message.error?<CircleAlert size={16}/>:<CheckCircle2 size={16}/>}{message.text}
    </div>}
    <div className="loc-actions">
      {confirmation?<><div className="spacer"/><button className="btn" disabled={busy} onClick={()=>confirm(false)}>取消</button>
        <button className="btn primary" disabled={busy} onClick={apply}>{busy&&<LoaderCircle size={14} className="spin"/>}确认迁移</button></>:<>
        <button className="mj-pref-link" onClick={clear} disabled={busy}><Trash2 size={15}/>清理缓存</button>
        <div className="spacer"/>
        <button className="btn" disabled={busy||rows.every(([key])=>draft[key]===info.defaults[key])} onClick={()=>reset(info.defaults)}><RotateCcw size={14}/>恢复默认位置</button>
        <button className="btn primary" disabled={busy||!changes.length} onClick={()=>{confirm(true);report(null)}}>应用更改</button>
      </>}
    </div>
  </div>
}
