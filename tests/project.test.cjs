const assert = require('node:assert/strict')
const { test, before } = require('node:test')
const { createHash } = require('node:crypto')
const { serializeBook, readBook } = require('../src/main/project.cjs')
let history
before(async () => { history = await import('../src/ui/timeline.mjs') })

function sample() {
  const chapter = {
    id: 'c1', title: '第一章', text: '　　屋里还亮着一盏灯。\n', stage: '修订中',
    summary: '发现异样', history: [], cursor: 13,
    variants: [{ id: 'vri', title: '另一种写法', origin: '灯。', from: 9, text: '煤油灯。', time: 1 }]
  }
  const book = {
    id: 'b', title: '长夜', author: '笔名', updated: 42, active: 'c1',
    volumes: [{ id: 'v1', title: '卷一', chapters: [chapter] }, { id: 'v2', title: '卷二', chapters: [] }],
    outline: '寻找一个人', daily: { '2024-02-29': -10, '2026-12-20': 2800 },
    notes: [
      { id: 'n1', title: '阿青', kind: '人物', text: '在邮局上班', aliases: ['青姐'] },
      { id: 'n2', title: '挂灯', kind: '伏笔', text: '窗前有人', plantId: 'c1', dueId: 'missing', payoffId: '' }
    ],
    events: [{ id: 'e', title: '送信', time: '第二天', place: '邮局', people: ['阿青'], chapterId: 'c1', text: '', thread: '灯火' }],
    marks: [{ id: 'm', kind: '回头改', text: '这里加一点声响', time: 30, chapterId: 'c1', quote: '亮着', at: 5, done: false }],
    pin: { section: '设定', id: 'n1' }, styleGuide: '动作简短',
    watchWords: ['下意识', '微微一笑'], proofIgnored: [JSON.stringify(['typo', 'c1', 1, 3, '的的', null, null])],
    relations: [{ id: 'r', title: '阿青 → 张三', from: '阿青', to: '张三', text: '同事' }],
    sessions: [{ at: 1, end: 2, goal: 500, minutes: 25, net: -4, completed: false }]
  }
  history.record(chapter, { text: chapter.text + '里面有人。', title: '第一章 灯', summary: '目击' })
  history.checkpoint(chapter, '保存初稿', true)
  history.record(chapter, { text: '🪔另一篇稿子', title: '另一版' })
  history.moveTo(chapter, 1)
  history.withOutline(book, o => {
    history.record(o, { text: '新的大纲。' })
    history.checkpoint(o, '初稿', true)
  })
  return book
}

// Regenerate the checksum to exercise validation independently of damaged-file checks.
function pack(input) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(JSON.stringify(input))
  const checksum = createHash('sha256').update(bytes).digest('hex')
  return Buffer.concat([Buffer.from('ZHEYE-BOOK/1\n' + checksum + '\n'), bytes])
}

test('整书往返保留设定、事件、批注、关系、快照和双向改动历史', () => {
  const source = sample()
  const bytes = serializeBook(source)
  assert.ok(Buffer.isBuffer(bytes))
  const restored = readBook(bytes)
  assert.deepEqual(restored, source)
  const chapter = restored.volumes[0].chapters[0]
  history.moveTo(chapter, 2)
  assert.equal(chapter.text, '🪔另一篇稿子')
  history.moveTo(chapter, 0)
  assert.equal(chapter.text, '　　屋里还亮着一盏灯。\n')
  assert.equal(chapter.summary, '发现异样')
  history.withOutline(restored, o => history.moveTo(o, 0))
  assert.equal(restored.outline, '寻找一个人')
  assert.deepEqual(source, readBook(bytes))
})

test('只迁移单书，不包含密钥、偏好、其他书稿、回收站或计时状态', () => {
  const book = sample()
  const source = {
    ...book, apiKey: 'FAKE_PRIVATE_VALUE', prefs: { key: 'FAKE_PRIVATE_VALUE' },
    trash: [{ text: '已删作品' }], books: [{ text: '另外一部作品' }], sprint: { goal: 99 }
  }
  const bytes = serializeBook(source)
  assert.deepEqual(readBook(bytes), book)
  assert.doesNotMatch(bytes.toString(), /FAKE_PRIVATE_VALUE|已删作品|另外一部作品|sprint/)
  assert.throws(() => serializeBook({ books: [book] }))
  book.notes[0].apiKey = 'FAKE_PRIVATE_VALUE'
  assert.throws(() => serializeBook(book), /设定/)
})

test('不接收普通 JSON、截断文件、错误编码、旧头部和损坏的内容', () => {
  const bytes = serializeBook(sample())
  const corrupted = Buffer.from(bytes)
  corrupted[corrupted.length - 4] ^= 1
  for (const bad of [null, '', {}, Buffer.from(JSON.stringify(sample())), Buffer.from('ZHEYE-BOOK/0\n'),
    bytes.subarray(0, bytes.length - 1), corrupted, pack(Buffer.from([255])), pack(Buffer.from('{'))]) {
    assert.throws(() => readBook(bad), /折页行舟|整书|文件/)
  }
})

test('即使校验和正确也拒绝无效引用、未知字段、重复编号和类型错误', () => {
  for (const breakBook of [
    b => { b.active = 'not-found' }, b => { b.volumes = [] }, b => { b.volumes[0].chapters[0].text = 123 },
    b => { b.prefs = {} }, b => { b.notes[0].kind = '陌生类型' }, b => { b.notes[1].id = 'n1' },
    b => { b.events[0].people = '不是数组' }, b => { b.events[0].chapterId = [] },
    b => { b.watchWords = [''] }, b => { b.proofIgnored = ['broken'] }, b => { b.pin.id = null },
    b => { b.marks[0].at = -1 }, b => { b.relations[0].from = b.relations[0].to },
    b => { b.sessions[0].completed = 1 }, b => { b.volumes[0].chapters[0].stage = 'invalid' },
    b => { b.daily['2023-02-29'] = 99 }, b => { b.outlineHistory[0].text = 1 },
    b => { b.volumes[0].chapters[0].variants[0].from = -1 },
    b => { b.notes[0] = { ...b.notes[0], ...JSON.parse('{"__proto__":{"bad":true}}') } }
  ]) {
    const book = sample()
    breakBook(book)
    assert.throws(() => readBook(pack(book)), /折页行舟作品/)
  }
})

test('导入前验证撤销和重做，不让损坏补丁进入当前书架', () => {
  for (const breakTrack of [
    t => { t.index = 3 }, t => { t.steps[0].changes[0].next = '损坏' },
    t => { t.steps[1].changes[0].old = '损坏' }, t => { t.steps[1].changes[0].at = 999 },
    t => { t.steps[0].changes[0].field = '__proto__' }
  ]) {
    const book = sample()
    breakTrack(book.volumes[0].chapters[0].track)
    assert.throws(() => readBook(pack(book)), /历史/)
  }
})
