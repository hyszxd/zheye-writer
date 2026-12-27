import React, { useMemo, useRef, useState } from 'react'
import {
  ArrowLeftRight, BookOpen, CalendarDays, ChevronLeft, ChevronRight, Globe2, Layers3,
  Lightbulb, MapPin, Pencil, Plus, Search, Sprout, Table2, Target, Trash2, UserRound, X
} from 'lucide-react'
import { all, count, day, Dialog, Icon, id, num, useApp, discard } from './shared.jsx'
import './extras.css'

const kinds = {
  人物: [UserRound, '人物姓名或称呼', '他最想得到什么？谁能一眼认出他在撒谎？'],
  地点: [MapPin, '地点名称', '这里有什么声音、气味？谁常来这里？'],
  世界观: [Globe2, '规则、组织或时代背景', '写下这条规则的来历、例外和违反它的代价。'],
  伏笔: [Sprout, '线索名称', '在哪一章埋下？谁注意到了？准备何时揭晓？'],
  灵感: [Lightbulb, '一句话概括', '记下刚想到的对白、情节或画面。']
}
const defaults = {
  人物: ['身份与动机', '说话习惯', '与谁有牵连', '已知信息与知情时间', '尚不知情的事', '转变的契机'],
  地点: ['位置与往来路线', '标志性细节', '常来的人', '在此发生的事'],
  世界观: ['基本规则', '例外与限制', '违反规则的代价', '对人物的影响'],
  伏笔: ['读者看见的线索', '谁注意到了', '暂时的误解', '真相与揭晓方式'],
  灵感: ['画面或对白', '适合的情节', '还想追问的事']
}
const categories = Object.keys(kinds)
const ALL = '全部'
const MATRIX = '人物提及'
const stages = ['未回收', '已到回收章', '已回收']
const links = [['plantId', '埋设章'], ['dueId', '预计回收章'], ['payoffId', '实际回收章']]
const aliasesOf = note => Array.isArray(note.aliases) ? note.aliases : []
const chapterName = c => c.title || '未命名章节'

export function threadStatus(note, chapters, currentId) {
  if (note.payoffId && chapters.some(c => c.id === note.payoffId)) return stages[2]
  const due = chapters.findIndex(c => c.id === note.dueId)
  return due >= 0 && chapters.findIndex(c => c.id === currentId) >= due ? stages[1] : stages[0]
}

function Templates({ kind, text, insert }) {
  const { prefs, setting, toast } = useApp()
  const custom = prefs.noteTemplates || []
  const byKind = custom.filter(t => t.kind === kind)
  const [selected, select] = useState('')
  const [mode, setMode] = useState('')
  const [name, setName] = useState('')
  const item = byKind.find(t => t.id === selected)
  const value = item?.text ?? defaults[kind].map(label => '【' + label + '】').join('\n')
  const same = byKind.find(t => t.name === name.trim())
  const save = () => {
    if (!name.trim() || !text.trim()) return
    const next = { kind, name: name.trim(), id: same?.id || id(), text }
    setting({ noteTemplates: same ? custom.map(t => t.id === same.id ? next : t) : custom.concat(next) })
    select(next.id)
    setMode('')
    toast(same ? '模板已更新' : '模板已保存，可在其他作品中使用')
  }
  const remove = () => {
    setting({ noteTemplates: custom.filter(t => t.id !== item.id) })
    select('')
    setMode('')
    toast('模板已删除')
  }
  return <div className="mx-templates">
    <div>
      <label htmlFor="mx-content">内容</label>
      <select aria-label="选择模板" value={selected} onChange={e => { select(e.target.value); setMode('') }}>
        <option value="">{kind}模板</option>
        {byKind.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      <button type="button" title="在内容末尾追加，不覆盖现有文字" onClick={() => { setMode(''); insert(value) }}>插入</button>
      <button type="button" disabled={!text.trim()} title="保存当前内容，输入同名可更新模板"
        onClick={() => { setName(item?.name || ''); setMode('save') }}>存为模板</button>
      {item && <Icon label="删除所选模板" size={14} icon={Trash2} onClick={() => setMode('remove')}/>}
      <small>{num(count(text))} 字</small>
    </div>
    {mode === 'save' && <div className="mx-tpl-line">
      <input autoFocus className="field" aria-label="模板名称" maxLength={40} placeholder="模板名称，全部作品共用"
        value={name} onChange={e => setName(e.target.value)} onKeyDown={e => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); save() }
          if (e.key === 'Escape') { e.preventDefault(); setMode('') }
        }}/>
      <button type="button" disabled={!name.trim() || !text.trim()} onClick={save}>{same ? '更新同名模板' : '保存模板'}</button>
      <button type="button" onClick={() => setMode('')}>取消</button>
    </div>}
    {mode === 'remove' && item && <div className="mx-tpl-line">
      <span>从全部作品中删除模板「{item.name}」？</span>
      <button type="button" className="danger" onClick={remove}>删除模板</button>
      <button type="button" onClick={() => setMode('')}>取消</button>
    </div>}
  </div>
}

export function NoteDialog({ note, initialKind = '人物', seed = {}, onSaved }) {
  const { book, edit, modal, toast } = useApp()
  const source = note || seed
  const firstKind = source.kind || initialKind
  const original = aliasesOf(source).join('、')
  const [kind, setKind] = useState(firstKind)
  const [title, setTitle] = useState(source.title || '')
  const [text, setText] = useState(source.text || '')
  const [aliases, setAliases] = useState(original)
  const [targets, link] = useState(() => Object.fromEntries(links.map(([key]) => [key, source[key] || ''])))
  const [discarding, setDiscard] = useState(false)
  const content = useRef(null)
  const close = () => {
    const changed = kind !== firstKind || title !== (source.title || '') || text !== (source.text || '') ||
      aliases !== original || links.some(([key]) => targets[key] !== (source[key] || ''))
    if (changed) setDiscard(true)
    else modal(null)
  }
  const save = e => {
    e.preventDefault()
    if (!title.trim()) return
    const names = aliases.split(/[,，、;；\n]+/u).map(s => s.trim()).filter(s => s && s !== title.trim())
    const item = { ...note, id: note?.id || id(), kind, title: title.trim(), text,
      aliases: kind === '人物' ? Array.from(new Set(names)) : [] }
    for (const [key] of links) item[key] = kind === '伏笔' ? targets[key] : ''
    edit(b => {
      if (note) b.notes = b.notes.map(n => n.id === item.id ? item : n)
      else b.notes.unshift(item)
    })
    onSaved?.(item)
    modal(null)
    toast(note ? '设定已更新' : '已添加设定')
  }
  const insert = value => {
    const start = text + (text && !text.endsWith('\n') ? '\n' : '')
    setText(start + value)
    setDiscard(false)
    requestAnimationFrame(() => {
      const el = content.current
      if (!el) return
      el.focus()
      const at = start.length + value.split('\n')[0].length
      el.setSelectionRange(at, at)
      el.scrollTop = el.scrollHeight
    })
  }
  return <Dialog title={note ? '编辑设定' : '新建设定'} width={600} close={close}
    footer={discarding ? <>
      <span className="mx-discard">放弃未保存的更改？</span>
      <button className="btn" onClick={() => setDiscard(false)}>继续编辑</button>
      <button className="btn mx-drop" onClick={() => modal(null)}>放弃更改</button>
    </> : <>
      <button className="btn" onClick={close}>取消</button>
      <button className="btn primary" disabled={!title.trim()} type="submit" form="mx-note-form">保存设定</button>
    </>}>
    <form id="mx-note-form" onSubmit={save} onChange={() => setDiscard(false)}
      onKeyDown={e => {
        if (e.key === 'Enter' && e.ctrlKey && !e.nativeEvent.isComposing) {
          e.preventDefault()
          e.currentTarget.requestSubmit()
        }
      }}>
      <div className="mx-kinds" role="group" aria-label="设定分类">
        {categories.map(k => {
          const Glyph = kinds[k][0]
          return <button type="button" key={k} aria-pressed={k === kind}
            onClick={() => { setKind(k); setDiscard(false) }}><Glyph size={15}/>{k}</button>
        })}
      </div>
      <div className={kind === '人物' ? 'mx-ident' : ''}>
        <label>名称
          <input className="field" data-start required maxLength={120} placeholder={kinds[kind][1]}
            value={title} onChange={e => setTitle(e.target.value)}/>
        </label>
        {kind === '人物' && <label>别名
          <input className="field" placeholder="小名、化名等，用逗号或顿号分隔" value={aliases}
            onChange={e => setAliases(e.target.value)}/>
        </label>}
      </div>
      {kind === '伏笔' && <div className="mx-targets">{links.map(([key, title]) =>
        <label key={key}>{title}
          <select aria-label={title} className="field" value={targets[key]}
            onChange={e => link({ ...targets, [key]: e.target.value })}>
            <option value="">未指定</option>
            {targets[key] && !all(book).some(c => c.id === targets[key]) &&
              <option value={targets[key]}>原章节已删除</option>}
            {book.volumes.map(v => <optgroup key={v.id} label={v.title || '未命名分卷'}>
              {v.chapters.map(c => <option value={c.id} key={c.id}>{chapterName(c)}</option>)}
            </optgroup>)}
          </select>
        </label>)}</div>}
      <div className="mx-editor">
        <Templates key={kind} kind={kind} text={text} insert={insert}/>
        <textarea className="field" id="mx-content" ref={content} placeholder={kinds[kind][2]} spellCheck={false}
          value={text} onChange={e => setText(e.target.value)}/>
      </div>
    </form>
  </Dialog>
}

function matches(note, query) {
  return !query || [note.title, note.text, ...aliasesOf(note)].some(s => s.toLowerCase().includes(query))
}

// Match literal names, longest first. A nickname embedded in the full name
// counts once for that person. Different people can still share a nickname.
function namePattern(person) {
  const words = Array.from(new Set([person.title, ...aliasesOf(person)].map(s => s.trim()).filter(Boolean)))
  return words.length ? new RegExp(words.sort((a, b) => b.length - a.length)
    .map(s => s.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&')).join('|'), 'gu') : null
}

function MentionDialog({ person, chapter }) {
  const { go, modal } = useApp()
  const [limit, setLimit] = useState(50)
  const hits = useMemo(() => Array.from(chapter.text.matchAll(namePattern(person)), m =>
    ({ from: m.index, to: m.index + m[0].length })), [person, chapter])
  const text = chapter.text
  return <Dialog title="提及原句" width={610} footer={<button className="btn" onClick={() => modal(null)}>关闭</button>}>
    <div className="mx-ref-head"><strong>{person.title}</strong><span>{chapterName(chapter)}</span>
      <small>共 {num(hits.length)} 处</small>
    </div>
    <div className="mx-ref-list">
      {hits.slice(0, limit).map(({ from, to }, index) => {
        let start = from, end = to
        while (start > 0 && from - start < 72 && !/[。！？!?\n]/.test(text[start - 1])) start--
        while (end < text.length && end - to < 80 && !/[。！？!?\n]/.test(text[end])) end++
        if (end < text.length && /[。！？!?]/.test(text[end])) end++
        if (/[”’」』]/.test(text[end])) end++
        return <button key={from} title="跳到正文中的这处提及" onClick={() => go(chapter.id, from, to)}>
          <small>{index + 1}</small>
          <span>{from - start === 72 && '…'}{text.slice(start, from)}<mark>{text.slice(from, to)}</mark>
            {text.slice(to, end)}{end - to >= 80 && '…'}</span>
          <ChevronRight size={15}/>
        </button>
      })}
    </div>
    {hits.length > limit && <button className="txt" onClick={() => setLimit(limit + 50)}>查看更多</button>}
  </Dialog>
}

const PAGE = 50
function Mentions({ people, chapters, open }) {
  const { modal, go } = useApp()
  const [page, setPage] = useState(0)
  const start = page * PAGE
  const visible = useMemo(() => chapters.slice(start, start + PAGE).map(chapter => ({
    chapter,
    counts: people.map(({ pattern }) => pattern ? chapter.text.match(pattern)?.length || 0 : 0)
  })), [chapters, people, start])
  return <>
    <div className="mx-matrix-head">
      <span>按姓名和别名在本机匹配正文。提及不代表出场，点击次数查看原句。</span>
      {chapters.length > PAGE && <div>
        <Icon icon={ChevronLeft} label="上一页章节" disabled={!page} onClick={() => setPage(page - 1)}/>
        {start + 1} – {start + visible.length} / {chapters.length}
        <Icon icon={ChevronRight} label="下一页章节" disabled={start + PAGE >= chapters.length} onClick={() => setPage(page + 1)}/>
      </div>}
    </div>
    <div className="mx-matrix" key={page}>
      <table>
        <thead><tr><th scope="col">章节 / 人物</th>{people.map(({ person }) =>
          <th key={person.id} scope="col"><button title={[person.title, ...aliasesOf(person)].join('、')}
            onClick={() => open(person)}>{person.title}</button></th>)}</tr></thead>
        <tbody>{visible.map(({ chapter: c, counts }) => <tr key={c.id}>
          <th scope="row"><button title={'跳到 ' + chapterName(c)} onClick={() => go(c.id)}>{chapterName(c)}</button></th>
          {people.map(({ person }, i) => {
            const n = counts[i]
            return <td key={person.id}>{n
              ? <button title={person.title + ' · ' + chapterName(c) + ' · ' + n + ' 处提及'}
                  aria-label={person.title + '在' + chapterName(c) + '提及' + n + '次'}
                  style={{ '--mx-amount': Math.min(32, 8 + Math.round(Math.log2(n) * 6)) + '%' }}
                  onClick={() => modal(<MentionDialog person={person} chapter={c}/>)}>{num(n)}</button>
              : <span>–</span>}</td>
          })}
        </tr>)}</tbody>
      </table>
    </div>
  </>
}

function NoteCard({ note, query, open, remove, chapters, status }) {
  const { go } = useApp()
  const Glyph = kinds[note.kind][0]
  const index = query && !note.title.toLowerCase().includes(query) ? note.text.toLowerCase().indexOf(query) : 0
  const excerpt = index > 30 ? '…' + note.text.slice(index - 20) : note.text
  const aliases = aliasesOf(note).join('、')
  return <article className="mx-card">
    <button className="mx-edit" onClick={() => open(note)} aria-label={'编辑设定 ' + note.title}>
      <span className="mx-cardline">
        <span className="mx-tag"><Glyph size={15}/>{note.kind}</span>
        {status && <span className={'mx-stage mx-stage-' + stages.indexOf(status)}>{status}</span>}
      </span>
      <strong title={note.title}>{note.title}</strong>
      {note.kind === '人物' && aliases && <span className="mx-alias" title={aliases}>别名 · {aliases}</span>}
      <span className="mx-excerpt">{excerpt.trim().slice(0, 360) || '点击补充内容'}</span>
    </button>
    {status && links.some(([key]) => note[key]) && <div className="mx-clues">
      {links.filter(([key]) => note[key]).map(([key, label]) => {
        const c = chapters.find(c => c.id === note[key])
        return <button key={key} disabled={!c} title={c ? '跳到 ' + chapterName(c) : '原章节已删除，可编辑设定重新指定'}
          onClick={() => go(c.id)}><small>{label}</small><span>{c ? chapterName(c) : '原章节已删除'}</span>
          {c && <ChevronRight size={13}/>}</button>
      })}
    </div>}
    <div className="mx-actions">
      <Pencil size={14} aria-hidden="true"/>
      <Icon label={'删除设定 ' + note.title} icon={Trash2} size={15} onClick={() => remove(note)}/>
    </div>
  </article>
}

export function Notes() {
  const { book, edit, modal, toast, confirm, openExchange } = useApp()
  const [kind, setKind] = useState(ALL)
  const [stage, filter] = useState(ALL)
  const [search, setSearch] = useState('')
  const query = search.trim().toLowerCase()
  const results = useMemo(() => book.notes.filter(n => matches(n, query)), [book.notes, query])
  const table = kind === MATRIX
  const category = table ? '人物' : kind
  const chapters = useMemo(() => all(book), [book.volumes])
  const people = useMemo(() => table
    ? results.filter(n => n.kind === '人物').map(person => ({ person, pattern: namePattern(person) }))
    : [], [table, results])
  const matching = category === ALL ? results : results.filter(n => n.kind === category)
  const status = n => n.kind === '伏笔' ? threadStatus(n, chapters, book.active) : ''
  const shown = stage === ALL || kind !== '伏笔' ? matching : matching.filter(n => status(n) === stage)
  const open = note => modal(<NoteDialog note={note} initialKind={note?.kind || (category === ALL ? categories[0] : category)}
    onSaved={item => {
      if (kind !== ALL && !(table && item.kind === '人物')) setKind(item.kind)
      if (stage !== ALL && status(item) !== stage) filter(ALL)
      if (!matches(item, query)) setSearch('')
    }}/>)
  const remove = note => confirm('删除设定', '确定删除「' + note.title + '」吗？可在书架回收站中恢复。', () => {
    edit((b,c,d) => { discard(d,{kind:'设定',value:note,bookId:b.id,bookName:b.title}); b.notes = b.notes.filter(n => n.id !== note.id) })
    toast('设定已删除')
  })
  const filtered = !!query || stage !== ALL
  return <section className="mx-page" aria-label="设定库">
    <div className="mx-wrap">
      <header className="mx-head">
        <h1>设定库</h1><span className="mx-book" title={book.title}>{book.title}</span>
        <div className="mx-search">
          <Search size={16}/>
          <input aria-label="搜索设定" placeholder="搜索名称、别名或内容" value={search} onChange={e => setSearch(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape') setSearch('') }}/>
          {search && <Icon label="清空搜索" size={14} icon={X} onClick={() => setSearch('')}/>}
        </div>
        {openExchange && <button className="btn" onClick={() => openExchange()}><ArrowLeftRight size={15}/>跨书 / 导入导出</button>}
        <button className="btn primary" onClick={() => open()}><Plus size={16}/>新建设定</button>
      </header>
      <div className="mx-filters" role="group" aria-label="筛选分类">
        {[ALL, ...categories].map(k =>
          <button key={k} aria-pressed={k === kind} onClick={() => { setKind(k); filter(ALL) }}>
            {k}<span>{k === ALL ? results.length : results.filter(n => n.kind === k).length}</span>
          </button>)}
        <button className="mx-open-table" aria-pressed={table}
          onClick={() => { setKind(MATRIX); filter(ALL) }}><Table2 size={16}/>{MATRIX}</button>
      </div>
      {kind === '伏笔' && <div className="mx-stages" role="group" aria-label="伏笔状态">
        {[ALL, ...stages].map(s => <button key={s} aria-pressed={s === stage} onClick={() => filter(s)}>{s}
          <span>{s === ALL ? matching.length : matching.filter(n => status(n) === s).length}</span></button>)}
        <small title="当前章节已到或超过预计回收章时提醒">按当前章判断 · {chapters.find(c => c.id === book.active)?.title}</small>
      </div>}
      {!shown.length ? <div className="mx-blank">
        <div className="mx-blank-art" aria-hidden="true">
          <i><MapPin/></i><i><Lightbulb/></i><i>{filtered ? <Search/> : <UserRound/>}</i>
        </div>
        <h2>{filtered ? '没有找到相关设定' : category === ALL ? '写下第一张设定卡' : '还没有' + category + '设定'}</h2>
        <p>{filtered ? '试试简短的关键词，或切换筛选条件。' : table ? '添加人物后，这里会按姓名和别名列出各章提及次数。'
          : category === ALL ? '从一个人物、一处地点，或一句突然想到的对白开始。' : kinds[category][2]}</p>
        {filtered ? <button className="btn" onClick={() => { setSearch(''); filter(ALL); setKind(ALL) }}>查看全部设定</button>
          : <button className="btn" onClick={() => open()}><Plus size={16}/>{category === ALL ? '添加第一张卡片' : '添加' + category}</button>}
      </div> : table
        ? <Mentions key={book.id} people={people} chapters={chapters} open={open}/>
        : <div className="mx-grid">{shown.map(note =>
          <NoteCard key={note.id} note={note} query={query} open={open} remove={remove} chapters={chapters} status={status(note)}/>)}
        </div>}
    </div>
  </section>
}

function WeekChart({ daily, today }) {
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(today + 'T12:00:00')
    date.setDate(date.getDate() + i - 6)
    const key = day(date)
    return { key, label: i === 6 ? '今天' : `${date.getMonth() + 1}/${date.getDate()}`, value: daily[key] || 0 }
  })
  const values = week.map(d => d.value)
  const high = Math.max(0, ...values)
  const low = Math.min(0, ...values)
  const span = high - low || 1
  const base = -low / span * 100
  return <section className="mx-panel">
    <div className="mx-panel-heading">
      <h2>近七日净增</h2>
      <span>共 <b>{num(values.reduce((s, n) => s + n, 0))}</b> 字</span>
    </div>
    <div className="mx-plot" style={{ '--zero': base + '%' }}>
      {week.map(({ key, label, value }) => {
        const height = Math.abs(value) / span * 100
        return <div className="mx-col" key={key} title={`${key} 净增 ${num(value)} 字`}>
          <div className={'mx-bar' + (value < 0 ? ' mx-negative' : '')}
            style={{ bottom: (value < 0 ? base - height : base) + '%', height: height + '%' }}>
            <span>{num(value)}</span>
          </div>
          <time dateTime={key}>{label}</time>
        </div>
      })}
    </div>
    <p className="mx-caption">净增字数按正文增删计算，包含标点，忽略空格和换行。</p>
  </section>
}

function SessionStats({ book, today }){
  const dates=Object.keys(book.daily).filter(k=>book.daily[k]>0)
  const days=new Set(dates)
  const d=new Date(today+'T12:00:00')
  let streak=0
  if(!days.has(today))d.setDate(d.getDate()-1)
  while(days.has(day(d))){streak++;d.setDate(d.getDate()-1)}
  const sessions=book.sessions||[]
  return <section className="mx-panel" style={{marginTop:22}}>
    <div className="mx-panel-heading"><h2>写作记录</h2><span>连续净增 {streak} 天　·　累计净增 {days.size} 天</span></div>
    <p className="mx-caption">{sessions.length?'最近的写作冲刺':'按 Ctrl+K 选择「写作冲刺」，设置时长和目标字数。'}</p>
    {sessions.slice(0,8).map(s=><div key={s.at} className="session-result">
      <span>{new Date(s.at).toLocaleString('zh-CN',{hour12:false})}</span>
      <span>{s.minutes} 分钟 · {s.completed?'已计时完成':'提前结束'}</span>
      <strong>净增 {num(s.net)} / {num(s.goal)} 字</strong>
    </div>)}
  </section>
}
export function Stats() {
  const { book, prefs, today, go } = useApp()
  const volumes = book.volumes.map(v => ({
    ...v, chapters: v.chapters.map(c => ({ id: c.id, title: c.title, size: count(c.text) }))
  }))
  const rows = volumes.flatMap(v => v.chapters)
  const total = rows.reduce((s, c) => s + c.size, 0)
  const largest = rows.reduce((max, c) => Math.max(max, c.size), 1)
  const gain = book.daily[today] || 0
  const goal = Number(prefs.goal)
  const progress = goal > 0 ? Math.max(0, Math.min(gain / goal, 1)) : 0

  return <section className="mx-page" aria-label="写作统计">
    <div className="mx-wrap">
      <header className="mx-head">
        <h1>写作统计</h1><span className="mx-book" title={book.title}>{book.title}</span>
        <time className="mx-date" dateTime={today}><CalendarDays size={16}/>{today.replaceAll('-', ' / ')}</time>
      </header>
      <div className="mx-metrics">
        <div className="mx-today">
          <span><Target size={16}/>今日净增</span>
          <strong>{num(gain)}<small>字</small></strong>
          <span>{goal > 0 ? `目标 ${num(goal)} 字` : '未设置每日目标'}</span>
          {goal > 0 && <div className="mx-ring" style={{ '--progress': progress * 100 + '%' }}>
            <b>{Math.floor(progress * 100)}%</b>
          </div>}
        </div>
        <div><span><BookOpen size={16}/>全书字数</span>
          <strong>{num(total)}<small>字</small></strong><span>共 {num(volumes.length)} 卷 · {num(rows.length)} 章</span>
        </div>
        <div><span><Layers3 size={16}/>平均章长</span>
          <strong>{num(rows.length ? Math.round(total / rows.length) : 0)}<small>字</small></strong>
          <span>最长章节 {num(total ? largest : 0)} 字</span>
        </div>
      </div>
      <div className="mx-views">
        <WeekChart daily={book.daily} today={today}/>
        <section className="mx-panel mx-chapters">
          <div className="mx-panel-heading"><h2>章节字数</h2><span>{num(rows.length)} 章</span></div>
          <div className="mx-volumes">
            {volumes.map(v => <details key={v.id} open>
              <summary><ChevronRight size={14}/><span title={v.title}>{v.title || '未命名分卷'}</span>
                <b>{num(v.chapters.reduce((s, c) => s + c.size, 0))} 字</b>
              </summary>
              {v.chapters.map(c => <button className="mx-row" key={c.id}
                title={'前往 ' + (c.title || '未命名章节')} onClick={() => go(c.id)}>
                <span>{c.title || '未命名章节'}</span>
                <span className="mx-track"><i style={{ width: c.size / largest * 100 + '%' }}/></span>
                <b>{num(c.size)}</b>
              </button>)}
            </details>)}
          </div>
        </section>
      </div>
      <SessionStats book={book} today={today}/>
    </div>
  </section>
}
