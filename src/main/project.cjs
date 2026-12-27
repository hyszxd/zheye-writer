'use strict'

const { createHash } = require('node:crypto')
const HEADER = 'ZHEYE-BOOK/1\n'
const LIMIT = 128 * 1024 * 1024
const MAX_ITEMS = 100000
const FIELDS = ['text', 'title', 'summary']
const BOOK = ['id', 'title', 'author', 'outline', 'notes', 'volumes', 'active', 'updated', 'daily']
const EXTRA = [
  'marks', 'events', 'pin', 'outlineTrack', 'outlineHistory', 'styleGuide',
  'watchWords', 'proofIgnored', 'relations', 'sessions'
]
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

function check(ok, group = '数据') {
  if (!ok) throw Error('这份折页行舟作品的' + group + '不完整或格式有误。')
}
const plain = obj => obj !== null && typeof obj === 'object' && Object.getPrototypeOf(obj) === Object.prototype
const str = value => typeof value === 'string'
const integer = value => Number.isSafeInteger(value) && value >= 0
const timestamp = value => integer(value) && value <= 8640000000000000
const identifier = value => str(value) && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(value)
const link = value => value === '' || identifier(value)
const array = (value, max = MAX_ITEMS) => Array.isArray(value) && value.length <= max
const own = (obj, field) => Object.hasOwn(obj, field)
const maybe = (obj, field, rule) => !own(obj, field) || rule(obj[field])
function shape(obj, required, optional = []) {
  return plain(obj) && required.every(k => own(obj, k)) &&
    Object.keys(obj).every(k => required.includes(k) || optional.includes(k))
}
function unique(obj, ids) {
  check(identifier(obj.id) && !ids.has(obj.id), '编号')
  ids.add(obj.id)
}

function validateDocument(doc, history, track) {
  if (history !== undefined) {
    check(array(history, 25), '快照列表')
    for (const snap of history) {
      check(shape(snap, ['time', 'label', 'title', 'text'], ['summary']) &&
        timestamp(snap.time) && str(snap.label) && str(snap.title) && str(snap.text) &&
        maybe(snap, 'summary', str), '快照')
    }
  }
  if (track === undefined) return
  check(shape(track, ['index', 'steps'], ['sealed']) && integer(track.index) &&
    array(track.steps, 120) && track.index <= track.steps.length &&
    maybe(track, 'sealed', value => typeof value === 'boolean'), '历史记录')
  for (const step of track.steps) {
    check(shape(step, ['time', 'start', 'session', 'group', 'name', 'detail', 'batch', 'changes']) &&
      timestamp(step.time) && timestamp(step.start) && identifier(step.session) &&
      str(step.name) && str(step.group) && str(step.detail) && link(step.batch) &&
      array(step.changes, 3) && step.changes.length > 0, '改动历史')
    const seen = new Set()
    for (const delta of step.changes) {
      check(shape(delta, ['field', 'at', 'line', 'old', 'next']) && FIELDS.includes(delta.field) &&
        !seen.has(delta.field) && integer(delta.at) && integer(delta.line) && delta.line >= 1 &&
        str(delta.old) && str(delta.next), '历史差异')
      seen.add(delta.field)
    }
  }
  // A valid JSON shape alone cannot tell whether undo/redo will work. Replay
  // both directions from the saved position without changing the source book.
  for (const direction of [-1, 1]) {
    const values = { text: doc.text, title: doc.title, summary: doc.summary || '' }
    for (let i = track.index + (direction < 0 ? -1 : 0); i >= 0 && i < track.steps.length; i += direction) {
      for (const { field, at, old, next } of track.steps[i].changes) {
        const s = values[field], remove = direction < 0 ? next : old, add = direction < 0 ? old : next
        check(at <= s.length && s.startsWith(remove, at), '历史与当前稿的关联')
        values[field] = s.slice(0, at) + add + s.slice(at + remove.length)
      }
    }
  }
}

function validIgnored(key) {
  if (!str(key) || key.length > 1024) return false
  let tuple
  try { tuple = JSON.parse(key) } catch { return false }
  if (!Array.isArray(tuple) || tuple.length !== 7) return false
  const [kind, id, from, to, excerpt, other, start] = tuple
  return ['paragraph', 'phrase', 'pairs', 'typo', 'watch'].includes(kind) && identifier(id) &&
    integer(from) && integer(to) && from < to && str(excerpt) && excerpt.length <= 32 &&
    ((other === null && start === null) || (identifier(other) && integer(start)))
}

function validate(book) {
  check(shape(book, BOOK, EXTRA) && str(book.title) && str(book.author) && str(book.outline) &&
    maybe(book, 'styleGuide', str) && timestamp(book.updated) && plain(book.daily), '作品信息')
  check(array(book.volumes) && array(book.notes) && maybe(book, 'events', a => array(a)) &&
    maybe(book, 'marks', a => array(a)) && maybe(book, 'relations', a => array(a)) &&
    maybe(book, 'sessions', a => array(a, 60)), '作品目录')
  for (const [date, count] of Object.entries(book.daily)) {
    check(/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
      new Date(date).toISOString().slice(0, 10) === date && Number.isSafeInteger(count), '写作统计')
  }
  const ids = new Set()
  unique(book, ids)
  let chapters = 0, active = false
  for (const volume of book.volumes) {
    check(shape(volume, ['id', 'title', 'chapters']) && str(volume.title) && array(volume.chapters), '分卷')
    unique(volume, ids)
    for (const chapter of volume.chapters) {
      check(++chapters <= MAX_ITEMS && shape(chapter, ['id', 'title', 'text'], ['summary', 'history', 'track', 'cursor', 'stage', 'variants']) &&
        str(chapter.title) && str(chapter.text) && maybe(chapter, 'summary', str) &&
        maybe(chapter, 'stage', s => ['草稿', '修订中', '定稿'].includes(s)) && maybe(chapter, 'variants', a => array(a)) &&
        maybe(chapter, 'cursor', integer), '章节')
      unique(chapter, ids)
      for (const variant of chapter.variants || []) {
        check(shape(variant, ['id', 'title', 'origin', 'from', 'text', 'time']) && str(variant.title) &&
          str(variant.origin) && integer(variant.from) && str(variant.text) && timestamp(variant.time), '试写稿')
        unique(variant, ids)
      }
      if (chapter.id === book.active) active = true
      validateDocument(chapter, chapter.history, chapter.track)
    }
  }
  check(active, '当前章节')
  validateDocument({ title: '全书大纲', text: book.outline }, book.outlineHistory, book.outlineTrack)
  // Source chapters can be in the recycle bin, which belongs to the library.
  // Recovery remaps live links and clears references to absent chapters.
  for (const note of book.notes) {
    check(shape(note, ['id', 'kind', 'title', 'text'], ['aliases', 'plantId', 'dueId', 'payoffId']) &&
      ['人物', '地点', '世界观', '伏笔', '灵感'].includes(note.kind) && str(note.title) && str(note.text) &&
      maybe(note, 'aliases', values => array(values) && values.every(str)) &&
      ['plantId', 'dueId', 'payoffId'].every(key => maybe(note, key, link)), '设定')
    unique(note, ids)
  }
  for (const event of book.events || []) {
    check(shape(event, ['id', 'title', 'time', 'text', 'chapterId', 'people', 'place'], ['thread']) &&
      str(event.title) && str(event.time) && str(event.text) && link(event.chapterId) && str(event.place) &&
      maybe(event, 'thread', str) && array(event.people) && event.people.every(str), '事件')
    unique(event, ids)
  }
  for (const mark of book.marks || []) {
    check(shape(mark, ['id', 'kind', 'text', 'time', 'chapterId', 'quote', 'at', 'done']) &&
      ['回头改', '下次接着写', '书签'].includes(mark.kind) && str(mark.text) && timestamp(mark.time) && link(mark.chapterId) &&
      str(mark.quote) && integer(mark.at) && typeof mark.done === 'boolean', '批注')
    unique(mark, ids)
  }
  for (const relation of book.relations || []) {
    check(shape(relation, ['id', 'from', 'to', 'text'], ['title']) && maybe(relation, 'title', str) &&
      str(relation.from) && relation.from.trim() && str(relation.to) && relation.to.trim() &&
      relation.from !== relation.to && str(relation.text), '人物关系')
    unique(relation, ids)
  }
  for (const session of book.sessions || []) {
    check(shape(session, ['at', 'end', 'minutes', 'goal', 'net', 'completed']) &&
      timestamp(session.at) && timestamp(session.end) && integer(session.minutes) &&
      session.minutes >= 1 && session.minutes <= 180 && integer(session.goal) &&
      session.goal >= 1 && session.goal <= 100000 && Number.isSafeInteger(session.net) &&
      typeof session.completed === 'boolean', '冲刺记录')
  }
  if (book.pin != null) check(shape(book.pin, ['id', 'section']) && identifier(book.pin.id) &&
    ['章节', '大纲', '设定', '伏笔', '时序'].includes(book.pin.section), '固定参考')
  check(maybe(book, 'watchWords', words => array(words, 80) &&
    words.every(word => str(word) && word.trim() && word.length <= 48)) &&
    maybe(book, 'proofIgnored', keys => array(keys, 2000) && keys.every(validIgnored)), '校对设置')
  return book
}

function checkSize(size) {
  if (size > LIMIT) throw Error('整书文件超过 128 MB，无法迁移。')
}

function projectData(book) {
  check(plain(book))
  // Scope exports to this book. Application settings, API credentials and the
  // library-wide recycle bin are never serialized, including for accidental callers.
  return Object.fromEntries([...BOOK, ...EXTRA].filter(k => own(book, k)).map(k => [k, book[k]]))
}

function serializeBook(book) {
  const data = projectData(book)
  const body = Buffer.from(JSON.stringify(data), 'utf8')
  checkSize(HEADER.length + 65 + body.length)
  validate(JSON.parse(body))
  return Buffer.concat([Buffer.from(HEADER + digest(body) + '\n'), body])
}

function readBook(buffer) {
  if (!Buffer.isBuffer(buffer)) throw Error('请选择折页行舟导出的 .zheye 整书文件。')
  checkSize(buffer.length)
  const offset = HEADER.length + 65
  if (buffer.length <= offset || !buffer.subarray(0, HEADER.length).equals(Buffer.from(HEADER))) {
    throw Error('这不是支持的折页行舟整书文件，请选择折页行舟导出的 .zheye 文件。')
  }
  const body = buffer.subarray(offset)
  if (buffer.subarray(HEADER.length, offset).toString('utf8') !== digest(body) + '\n') {
    throw Error('文件内容不完整或已被改动，无法导入。')
  }
  let book
  try { book = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)) }
  catch { throw Error('无法读取整书文件，请重新导出后再试。') }
  return validate(book)
}

module.exports = { serializeBook, readBook, projectData }
