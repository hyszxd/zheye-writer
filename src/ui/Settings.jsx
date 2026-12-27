import React, {useState,useEffect} from 'react'
import {
  SlidersHorizontal, Sparkles, DatabaseBackup, ExternalLink, FolderOpen,
  Keyboard, ShieldCheck, RefreshCw, CheckCircle2, CircleAlert, BookOpen
} from 'lucide-react'
import {Dialog,Icon,Select,useApp,all,bookCount,id,num} from './shared'
import './settings.css'
import {CloudSettings} from './CloudSettings'
import {Locations} from './Locations'
import {HardDrive,Cloud} from 'lucide-react'
import {Connections} from './AIConnections'

const api = window.zheye
const pages = [
  ['general', '通用', SlidersHorizontal],
  ['ai', 'AI 接口', Sparkles],
  ['locations', '存储位置', HardDrive],
  ['cloud', '云存档', Cloud],
  ['backup', '备份与恢复', DatabaseBackup]
]
const shortcuts = [
  ['改动历史', 'Ctrl + Shift + H'], ['撤销 / 重做', 'Ctrl + Z / Y'], ['立即保存', 'Ctrl + S'], ['新建章节', 'Ctrl + N'],
  ['打开书架', 'Ctrl + O'], ['导出书稿', 'Ctrl + E'],
  ['查找', 'Ctrl + F'], ['替换', 'Ctrl + H'],
  ['显示或隐藏目录', 'Ctrl + B'], ['显示或隐藏助手', 'Ctrl + J'],
  ['试写分支','Ctrl + D'], ['整书迁移','书架'], ['参照资料','F8'], ['添加批注','Ctrl + M'], ['开始或停止朗读','F9'], ['写作工具','Ctrl + K'],
  ['锁定阅读 / 解锁', 'F10'], ['切换专注模式', 'F11'], ['退出专注模式', 'Esc'], ['退出折页行舟', 'Ctrl + Q']
]

function Toggle({ name, label, hint }) {
  const { prefs, setting } = useApp()
  const on = !!prefs[name]
  return <button type="button" className="mj-pref-row mj-pref-toggle"
    role="switch" aria-label={label} aria-checked={on} onClick={() => setting({ [name]: !on })}>
    <span>{label}{hint && <small>{hint}</small>}</span>
    <span className="mj-pref-switch" aria-hidden="true"/>
  </button>
}

function General() {
  const { prefs, setting } = useApp()
  const [goal, setGoal] = useState(String(prefs.goal))
  function change(value) {
    if (!/^\d{0,6}$/.test(value)) return
    setGoal(value)
    if (+value > 0 && +value !== prefs.goal) setting({ goal: +value })
  }
  return <>
    <label className="mj-pref-row">每日写作目标
      <span className="mj-pref-goal">
        <input className="field" inputMode="numeric" value={goal} aria-label="每日写作目标"
          onChange={e => change(e.target.value)} onBlur={() => setGoal(String(prefs.goal))}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}/>字
      </span>
    </label>
    <div className="mj-pref-row">
      <label htmlFor="mj-close-action">点击关闭按钮时
        <small>{prefs.closeAction==='minimize'
          ? '点 × 隐藏窗口。托盘图标常驻，单击或双击恢复，右键可退出。'
          : '折页行舟运行时托盘图标常驻，点 × 保存书稿并退出。'}</small>
      </label>
      <Select id="mj-close-action" aria-label="点击关闭按钮时" value={prefs.closeAction}
        onChange={closeAction=>setting({closeAction})}
        options={[['exit','退出程序'],['minimize','最小化到系统托盘']]}/>
    </div>
    <Toggle name="indent" label="回车时首行缩进两字"/>
    <Toggle name="double" label="回车时段落间留一行"/>
    <Toggle name="dark" label="夜间模式"/>
    <div className="mj-pref-row">日间纸色<Select value={prefs.paper||'white'} options={[['white','纯白'],['cream','暖纸'],['green','浅竹']]} onChange={paper=>setting({paper,dark:false})}/></div>
    <Toggle name="hideAI" label="隐藏 AI 写作入口" hint="关闭写作页的 AI 面板，继续使用本地参照和批注。"/>
    <h3 className="mj-pref-heading"><Keyboard size={17}/>键盘快捷键</h3>
    <div className="mj-pref-keys">
      {shortcuts.map(([label, key]) => <div key={key}>{label}<kbd>{key}</kbd></div>)}
    </div>
  </>
}

function AssistantSettings() {
  return <Connections builtin={<DeepSeekSettings/>}/>
}

function DeepSeekSettings() {
  const { connections, refreshAI, prefs, setting, toast } = useApp()
  const {hasKey,models} = connections[0]
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState('')
  const [removing, setRemoving] = useState(false)
  const [status, setStatus] = useState(null)
  const key = draft.trim()
  async function action(kind) {
    if (busy) return
    setBusy(kind)
    setStatus(null)
    try {
      if (kind === 'verify') {
        await api.testKey(key)
        setStatus({ message: key ? '连接成功。点击「保存密钥」后即可用于写作。' : '连接成功，已读取 DeepSeek 的模型列表。' })
      } else {
        const saved = await api.key(kind === 'remove' ? null : key)
        await refreshAI()
        setDraft('')
        setRemoving(false)
        setStatus({ message: saved ? '已加密保存到本机。' : '已移除本机保存的密钥。' })
      }
    } catch (error) {
      setStatus({ error: true, message: error.message })
    } finally { setBusy('') }
  }
  return <>
    <div className="mj-pref-keyhead">
      <label htmlFor="mj-apikey">API Key</label>
      <button className="mj-pref-link" onClick={() => api.platform().catch(e => toast(e.message))}>
        获取密钥 <ExternalLink size={14}/>
      </button>
    </div>
    <form onSubmit={e => { e.preventDefault(); if (key && !removing) action('save') }}>
      <input id="mj-apikey" className="field" type="password" spellCheck={false} autoComplete="off"
        placeholder={hasKey ? '已在本机加密保存，粘贴新密钥可更换' : '粘贴 DeepSeek 开放平台的 API Key'}
        value={draft} disabled={!!busy || removing}
        onChange={e => { setDraft(e.target.value); setStatus(null) }}/>
      <div className="mj-pref-actions">
        {removing ? <>
          <span>移除本机保存的密钥？</span>
          <button className="btn" type="button" disabled={!!busy} onClick={() => setRemoving(false)}>取消</button>
          <button className="btn danger" type="button" disabled={!!busy} onClick={() => action('remove')}>确认移除</button>
        </> : <>
          <button className="btn primary" disabled={!key || !!busy} type="submit">保存密钥</button>
          <button className="btn" type="button" disabled={(!key && !hasKey) || !!busy}
            onClick={() => action('verify')}>{busy === 'verify' ? '验证中…' : '验证连接'}</button>
          {hasKey && <button className="mj-pref-link mj-pref-remove" type="button" disabled={!!busy}
            onClick={() => { setRemoving(true); setStatus(null) }}>移除密钥</button>}
        </>}
      </div>
    </form>
    {status && <div role="status" className={'mj-pref-status' + (status.error ? ' mj-pref-error' : '')}>
      {status.error ? <CircleAlert size={15}/> : <CheckCircle2 size={15}/>}{status.message}
    </div>}
    <div className="mj-pref-row mj-pref-model">
      <label htmlFor="mj-model">写作模型</label>
      <Select id="mj-model" value={prefs.model} options={models.map(m => [m, m])}
        onChange={model => setting({ model })}/>
    </div>
    <Toggle name="thinking" label="深度思考" hint="适合推敲情节和检查矛盾，回复可能更慢。"/>
    <div className="mj-pref-note">
      <ShieldCheck size={18}/><span>内置连接使用 api.deepseek.com。验证连接只查询模型列表。主动发送的指令和所选引用会交给当前连接，用量由接口提供方计费。</span>
    </div>
  </>
}

export function recoveryCopy(source, existing) {
  const copy = structuredClone(source)
  copy.id = id()
  copy.updated = Date.now()
  copy.author ??= ''
  copy.outline ??= ''
  copy.daily ??= {}
  copy.notes = (copy.notes || []).map(note => ({ ...note, id: id() }))
  const title = (copy.title || '未命名作品') + '（恢复副本）'
  copy.title = title
  let suffix = 2
  const names = new Set(existing.map(b => b.title))
  while (names.has(copy.title)) copy.title = title + ' ' + suffix++
  let active
  const chapterIds = new Map()
  for (const volume of copy.volumes) {
    volume.id = id()
    for (const chapter of volume.chapters) {
      const newId = id()
      chapterIds.set(chapter.id,newId)
      if (chapter.id === source.active) active = newId
      chapter.id = newId
      if(chapter.variants)chapter.variants=chapter.variants.map(v=>({...v,id:id()}))
      chapter.history ??= []
      chapter.summary ??= ''
    }
  }
  copy.active = active || all(copy)[0].id
  for(const n of copy.notes)for(const field of ['plantId','dueId','payoffId'])if(n[field])n[field]=chapterIds.get(n[field])||''
  copy.events=(copy.events||[]).map(e=>({...e,id:id(),chapterId:chapterIds.get(e.chapterId)||''}))
  copy.marks=(copy.marks||[]).map(m=>({...m,id:id(),chapterId:chapterIds.get(m.chapterId)||''}))
  delete copy.sprint
  if(copy.pin){
    const mapped=chapterIds.get(copy.pin.id)
      ||copy.notes[source.notes.findIndex(n=>n.id===copy.pin.id)]?.id
      ||copy.events[(source.events||[]).findIndex(e=>e.id===copy.pin.id)]?.id
      ||(copy.pin.id==='outline'?'outline':'')
    copy.pin=mapped?{...copy.pin,id:mapped}:null
  }
  copy.relations=(copy.relations||[]).map(r=>({...r,id:id()}))
  copy.proofIgnored=(copy.proofIgnored||[]).flatMap(s=>{
    try{
      const row=JSON.parse(s)
      if(!Array.isArray(row)||!chapterIds.has(row[1]))return []
      row[1]=chapterIds.get(row[1])
      if(row[5]&&!chapterIds.has(row[5]))return []
      if(row[5])row[5]=chapterIds.get(row[5])
      return [JSON.stringify(row)]
    }catch{return []}
  })
  return copy
}

function backupLabel({ name, time, size }) {
  const kind = name === 'previous.json' ? '上一版' : name.startsWith('daily-') ? '每日备份' : '定时备份'
  const stamp = new Date(time).toLocaleString('zh-CN', { hour12: false })
  const bytes = size < 1048576 ? Math.ceil(size / 1024) + ' KB' : (size / 1048576).toFixed(1) + ' MB'
  return kind + '　' + stamp + '　' + bytes
}

function Backups() {
  const { boot, state, edit, toast, navigate } = useApp()
  const [revision, setRevision] = useState(0)
  const [list, setList] = useState(null)
  const [selected, setSelected] = useState('')
  const [books, setBooks] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    api.backups().then(items => {
      if (!live) return
      setList(items)
      setSelected(items[0]?.name || '')
    }).catch(e => { if (live) setError(e.message) })
    return () => { live = false }
  }, [revision])
  useEffect(() => {
    if (!selected) return
    let live = true
    api.restore(selected).then(data => {
      if (live) setBooks(data.books)
    }).catch(e => { if (live) setError(e.message) })
    return () => { live = false }
  }, [selected])
  function select(name) {
    setError('')
    setBooks(null)
    setSelected(name)
  }
  function recover(source) {
    const copy = recoveryCopy(source, state.books)
    edit((b, c, data) => {
      data.books.unshift(copy)
      data.active = copy.id
    }, false)
    navigate('write')
    toast('已将《' + copy.title + '》加入书架')
  }
  return <>
    <div className="mj-pref-row mj-pref-path">
      <div>本地数据目录<small>{boot.dir}</small></div>
      <button className="btn" onClick={() => api.openData().catch(e => toast(e.message))}><FolderOpen size={16}/>打开目录</button>
    </div>
    <div className="mj-pref-keyhead">
      <label htmlFor="mj-backup">备份时间</label>
      <Icon label="刷新备份" icon={RefreshCw} size={15}
        onClick={() => { select(''); setList(null); setRevision(r => r + 1) }}/>
    </div>
    {list?.length > 0 && <div className="mj-pref-choice">
      <Select id="mj-backup" options={list.map(item => [item.name, backupLabel(item)])}
        value={selected} onChange={select}/>
    </div>}
    <div className="mj-pref-books">
      {error ? <p className="mj-pref-error" role="alert">{error}</p>
        : list?.length === 0 ? <p>暂无备份，首次保存书稿后可刷新查看。</p>
        : !books ? <p>正在读取备份…</p>
        : !books.length ? <p>这份备份中的书架为空。</p>
        : books.map(book => <div key={book.id} className="mj-pref-row">
          <BookOpen size={18}/>
          <div>{book.title || '未命名作品'}<small>{all(book).length} 章 · {num(bookCount(book))} 字</small></div>
          <button className="btn" onClick={() => recover(book)}>恢复为副本</button>
        </div>)}
    </div>
    <div className="mj-pref-note">
      <DatabaseBackup size={18}/><span>恢复的作品会作为新副本加入书架，现有书稿保持原样。折页行舟保留上一版、最近 14 个写作日的首次存档和 12 份间隔至少 30 分钟的定时备份。</span>
    </div>
  </>
}

export function SettingsDialog({ tab = 'general' }) {
  const [page, setPage] = useState(tab)
  const {modal}=useApp()
  return <Dialog title="设置" width={760}>
    <div className="mj-pref">
      <div className="mj-pref-pages" aria-label="设置分类" role="group">
        {pages.map(([key, label, Picture]) => <button key={key} aria-pressed={page === key}
          onClick={() => setPage(key)}><Picture size={16}/>{label}</button>)}
      </div>
      {page === 'ai' ? <AssistantSettings/> : page === 'cloud' ? <CloudSettings back={()=>modal(<SettingsDialog tab="cloud"/>)}/> : page === 'locations' ? <Locations/> : page === 'backup' ? <Backups/> : <General/>}
    </div>
  </Dialog>
}
