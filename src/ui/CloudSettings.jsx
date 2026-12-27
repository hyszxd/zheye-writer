import React,{useState} from 'react'
import {Cloud,CloudOff,HardDrive,Server,FolderOpen,LockKeyhole,ArrowRight,RefreshCw,Trash2,Check,BookOpen,LoaderCircle,AlertCircle,Pause,Settings2,CloudCheck,Square} from 'lucide-react'
import {useApp,Select} from './shared'
import {Review} from './CloudReview'
import './cloud.css'
const api=window.zheye
const statuses={sent:'已写入',clean:'版本一致',behind:'云端有更新',conflict:'版本冲突',remote:'仅云端',missing:'未找到云端版本',failed:'读取失败',paused:'未勾选'}
const format=t=>new Date(t).toLocaleString('zh-CN',{hour12:false})
const pending=r=>['behind','conflict','remote','missing'].includes(r.type)
const warn=r=>['conflict','missing','failed'].includes(r.type)
export function CloudBadge({open}){
  const {cloud:c}=useApp()
  if(!c)return null
  const count=c.rows.filter(pending).length
  const issue=c.error||c.rows.some(warn)
  const Icon=c.busy?LoaderCircle:issue?AlertCircle:!c.config?.enabled?CloudOff:count||c.pending||!c.lastTime?Cloud:CloudCheck
  const caption=c.busy?'同步中':issue?'需检查':!c.config?.enabled?'已暂停':count?count+' 部待确认':c.pending||!c.lastTime?'待检查':c.config.mode==='folder'?'已写入网盘目录':'已同步'
  return <button aria-label="云存档" title={'云存档 · '+(c.configured||c.broken?(c.error||caption):'未启用')} className={'cloud-badge '+(issue?'danger':'')} onClick={open}>
    {c.configured||c.broken?<><Icon className={c.busy?'spin':''} size={16}/><span>{caption}</span></>:<Cloud size={17}/>}
  </button>
}
const intervals=[[0,'仅手动'],[1,'每 1 分钟'],[3,'每 3 分钟'],[5,'每 5 分钟'],[10,'每 10 分钟'],[15,'每 15 分钟'],[30,'每 30 分钟'],[60,'每小时']]
const targetLabel=c=>c.mode==='folder'?'网盘同步文件夹':'WebDAV'
function Account({done,stop}){
  const {state,cloud,flushLocal}=useApp()
  const saved=cloud.config
  const [form,update]=useState(()=>({mode:'folder',url:'',folder:'',user:'',password:'',secret:'',space:'Zheye',encrypted:true,books:[],interval:5,...saved}))
  const [result,show]=useState(null),[busy,working]=useState('')
  const folder=form.mode==='folder'
  const same=saved&&form.mode===saved.mode&&(folder?saved.folder===form.folder:form.url===saved.url&&form.user===saved.user)
  const keepSecret=same&&saved.encrypted&&form.space===saved.space
  const change=patch=>{update(s=>{
    const next={...s,...patch}
    if(['mode','url','user','folder','space','encrypted'].some(k=>next[k]!==s[k]))next.books=[]
    return next
  });show(null)}
  const input=k=>({value:form[k],onChange:e=>change({[k]:e.target.value,...(['url','user','space'].includes(k)?{secret:''}:{}),...(k==='url'||k==='user'?{password:''}:{})})})
  async function doAction(type){
    if(busy)return
    working(type);show(null)
    try{
      if(type==='pick'){
        const path=await api.cloudPick()
        if(path)change({folder:path,secret:''})
      }else if(type==='test'){
        const info=await api.cloudTest(form)
        show({ok:true,text:'目录已连接，发现 '+info.books+' 部作品、'+info.versions+' 个版本。未上传书稿。'})
      }else{
        if(!await flushLocal())throw Error('请先保存本地书架。')
        try{await api.cloudEnable(form);done()}
        catch(e){
          const status=await api.cloudStatus()
          if(status.config&&!status.config.enabled&&status.error?.startsWith('首次同步未完成')){done();return}
          throw e
        }
      }
    }catch(e){show({ok:false,text:e.message})}
    finally{working('')}
  }
  const list=state.books,selected=list.filter(b=>form.books.includes(b.id))
  return <div className="cs-account">
    <fieldset disabled={!!busy||cloud.busy}>
      <div className="cs-modes">
        {[['folder',HardDrive,'网盘同步文件夹','由电脑上的网盘客户端同步'],['webdav',Server,'WebDAV','连接坚果云、NAS 或自建服务']].map(([v,I,title,hint])=>
          <button key={v} aria-pressed={form.mode===v} onClick={()=>change({mode:v,password:'',secret:''})}><I size={20}/><span><b>{title}</b><small>{hint}</small></span>{form.mode===v&&<Check size={16}/>}</button>)}
      </div>
      {folder?<div className="cs-field"><label htmlFor="cloud-directory">同步目录</label><div className="cs-row"><input id="cloud-directory" readOnly value={form.folder} className="field" placeholder="选择网盘客户端已同步的本机目录"/><button className="btn" onClick={()=>doAction('pick')}><FolderOpen size={15}/>选择文件夹</button></div></div>:
        <>
          <label className="cs-field">WebDAV 地址<input className="field" autoComplete="off" spellCheck={false} placeholder="https://dav.jianguoyun.com/dav/" {...input('url')}/></label>
          <div className="cs-grid">
            <label className="cs-field">账号<input className="field" autoComplete="off" placeholder="邮箱或用户名" {...input('user')}/></label>
            <label className="cs-field">应用密码<input type="password" className="field" autoComplete="off" placeholder={same?'留空沿用本机密码':'由网盘或服务器生成'} {...input('password')}/></label>
          </div>
        </>}
      <div className="cs-grid">
        <label className="cs-field">存档子目录<input className="field" placeholder="Zheye" {...input('space')}/></label>
        <label className="cs-field">自动同步<Select value={form.interval} onChange={v=>change({interval:+v})} options={intervals}/></label>
      </div>
      <div className="cs-lock">
        <label><input type="checkbox" checked={form.encrypted} onChange={e=>change({encrypted:e.target.checked,secret:''})}/><LockKeyhole size={15}/>上传前加密</label>
        {form.encrypted&&<input type="password" aria-label="同步口令" className="field" autoComplete="new-password" placeholder={keepSecret?'留空沿用此目录的同步口令':'自定同步口令，至少 8 位'} {...input('secret')}/>}
        <p className={form.encrypted?'muted':'danger'}>{form.encrypted?'换电脑须输入同一口令。请另行保管，丢失后无法从云端找回。':'云端文件未加密，能够访问该目录的人可以读取书稿和改稿历史。'}</p>
      </div>
      <div className="cs-row cs-count"><b>同步哪些作品</b><small>已选 {selected.length} / {list.length}</small><div className="spacer"/><button onClick={()=>change({books:selected.length===list.length?[]:list.map(b=>b.id)})}>{selected.length===list.length?'清空选择':'全选本机作品'}</button></div>
      <div className="cs-choose">{list.map(b=><label key={b.id}><input type="checkbox" checked={form.books.includes(b.id)}
        onChange={e=>change({books:e.target.checked?[...form.books,b.id]:form.books.filter(k=>k!==b.id)})}/><span>{b.title}</span></label>)}</div>
      <p className="cs-hint">{selected.length?'勾选后，正文、设定、试写和修改历史将随整书上传。新建作品需单独勾选。':'不勾选时只检查云端作品。'}测试连接会检查并按需创建子目录，不上传书稿。</p>
    </fieldset>
    {result&&<p className={'cs-feedback '+(result.ok?'accent':'danger')} role="status">{result.text}</p>}
    <div className="cs-bottom">
      {saved&&<button className="btn" disabled={!!busy} onClick={done}>返回</button>}
      <div className="spacer"/>
      {busy&&<button className="txt" onClick={stop}>停止</button>}
      <button className="btn" disabled={!!busy||cloud.busy} onClick={()=>doAction('test')}>{busy==='test'?'检查中…':'测试连接'}</button>
      <button className="btn primary" disabled={!!busy||cloud.busy} onClick={()=>doAction('save')}>{busy==='save'?'正在同步…':selected.length?'启用并同步':'启用并检查云端'}</button>
    </div>
  </div>
}
export function CloudSettings({back}){
  const {cloud:c,modal,flushLocal}=useApp()
  const [settings,toggle]=useState(!c.config&&!c.broken),[message,report]=useState(''),[forget,confirm]=useState(false)
  const cfg=c.config
  function stop(){api.cloudCancel().catch(e=>report(e.message))}
  async function act(name){
    report('')
    try{
      if(name==='refresh'){
        if(await flushLocal())await api.cloudSync()
      }else if(name==='pause')await api.cloudPause()
      else if(name==='forget'){await api.cloudForget();confirm(false);toggle(true)}
    }catch(e){report(e.message)}
  }
  if(settings)return <Account done={()=>toggle(false)} stop={stop}/>
  const folder=cfg?.mode==='folder'
  return <div className="cs-home">
    {cfg&&<>
      <div className="cs-account-bar">
        <span className="cs-logo">{folder?<HardDrive size={21}/>:<Cloud size={23}/>}</span>
        <div><b>{targetLabel(cfg)} · {cfg.space}</b><small title={cfg.folder||cfg.url}>{cfg.folder||cfg.url}</small></div>
        <button className="btn" disabled={c.busy} onClick={()=>{report('');toggle(true)}}><Settings2 size={15}/>编辑配置</button>
      </div>
      <div className="cs-row cs-overview">
        <div>
          <b>{c.busy?'正在处理…':!cfg.enabled?'同步已暂停':c.error?'同步未完成':c.lastTime?'最近检查 · '+format(c.lastTime):'等待检查'}</b>
          <small>{cfg.encrypted?'已加密':'未加密'}　·　{intervals.find(i=>i[0]===cfg.interval)?.[1]}　·　已勾选 {cfg.books.length} 部</small>
        </div>
        {!!cfg.enabled&&(c.busy?<button className="btn" onClick={stop}><Square size={14}/>停止</button>:<button className="btn primary" onClick={()=>act('refresh')}><RefreshCw size={15}/>立即同步</button>)}
        {!cfg.enabled&&<button className="btn primary" onClick={()=>toggle(true)}>重新启用</button>}
      </div>
      {cfg.enabled&&c.message&&!c.error&&<p className="cs-hint">{c.message}</p>}
    </>}
    {(c.error||message)&&<p role="alert" className="cs-feedback danger">{c.error||message}{cfg?.enabled&&cfg.interval>0?' 自动同步会按设定间隔重试。':''}</p>}
    {cfg?.enabled&&<div className="cs-list">
      {c.rows.map(r=><div className="cs-row cs-book" key={r.key}>
        <BookOpen size={16}/><div><b>{r.title}</b><small>{r.versions.length} 个版本{r.versions[0]?'　·　'+format(r.versions[0].time):''}</small></div>
        <span className={warn(r)?'cs-tag amber':'cs-tag'} title={r.issue}>{statuses[r.type]}</span>
        <button className="btn" disabled={c.busy} onClick={()=>modal(<Review row={r} back={back}/>)}>{pending(r)?'查看并处理':'版本记录'}<ArrowRight size={14}/></button>
      </div>)}
      {!c.rows.length&&<p className="cs-hint">可点「立即同步」检查新版本，或进入「编辑配置」选择要上传的作品。</p>}
    </div>}
    <div className="mj-pref-note"><LockKeyhole size={17}/><span>{folder?'写入文件夹后，还需网盘客户端完成上传。':'服务需支持 WebDAV 的目录列表、下载和上传。'}定时检查只上传有变化的作品，云端更新须手动确认。各版独立保留，占用网盘空间。账号、API 密钥和缓存不参加同步。</span></div>
    <div className="cs-bottom">
      {forget?<><span>移除本机连接和保存的口令？云端文件会保留。</span><div className="spacer"/><button className="btn" onClick={()=>confirm(false)}>取消</button><button className="btn danger" onClick={()=>act('forget')}>确认移除</button></>:
      <><button className="txt danger" disabled={c.busy} onClick={()=>confirm(true)}><Trash2 size={14}/>移除连接</button><div className="spacer"/>
        {cfg?.enabled&&<button className="btn" disabled={c.busy} onClick={()=>act('pause')}><Pause size={14}/>暂停同步</button>}</>}
    </div>
  </div>
}
