'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { createStore } = require('../src/main/store.cjs')

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zheye-store-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const library = path.join(dir, '书架')
  return {
    dir: library, store: createStore(library),
    file: path.join(library, 'library.json'),
    backup: name => path.join(library, 'backups', name)
  }
}

function draft(text = '　　夜里停电了。\n「谁在那儿？」') {
  return { version: 1, books: [{
    id: 'b', title: '灯', outline: '梗概', notes: [], active: 'c',
    volumes: [
      { id: 'v', title: '正文', chapters: [{ id: 'c', title: '第一章', text, history: [] }] },
      { id: 'v2', title: '第二卷', chapters: [] }
    ]
  }], prefs: { dark: false } }
}

test('新书架、完整中文存档和清空后的书架均能重新打开', t => {
  const { dir, store, backup } = fixture(t)
  assert.equal(store.load(), null)
  assert.deepEqual(store.backups(), [])
  store.save(draft())
  assert.deepEqual(createStore(dir).load(), draft())
  const [first] = store.backups()
  assert.match(first.name, /^daily-/)
  assert.equal(first.size, fs.statSync(backup(first.name)).size)
  assert.ok(first.time > 0)
  assert.deepEqual(store.restore(first.name), draft())
  const empty = { version: 1, books: [] }
  store.save(empty)
  store.save(empty)
  assert.deepEqual(store.load(), empty)
  const preview = store.restore('previous.json')
  assert.deepEqual(preview, draft())
  preview.books[0].title = '临时编辑'
  assert.deepEqual(store.restore('previous.json'), draft())
  assert.deepEqual(store.load(), empty)
})

test('拒绝损坏的数据、重复 ID 和整书无章节，不触及旧稿', t => {
  const { store, file } = fixture(t)
  store.save(draft())
  const before = fs.readFileSync(file)
  const missing = draft()
  missing.books[0].volumes[0].chapters = []
  const duplicate = draft()
  duplicate.books[0].volumes[1].chapters = duplicate.books[0].volumes[0].chapters
  const circular = draft()
  circular.ref = circular
  for (const invalid of [null, [], { version: 2, books: [] }, { version: 1, books: [null] },
    missing, draft(42), duplicate, circular]) {
    assert.throws(() => store.save(invalid), /书架数据格式/)
    assert.deepEqual(fs.readFileSync(file), before)
  }
  assert.equal(store.backups().length, 1)
})

test('主文件损坏、缺失时按时间从新到旧挑选可读备份，不自动覆盖', t => {
  const { store, file, backup } = fixture(t)
  store.save(draft('最初'))
  const daily = backup(store.backups()[0].name)
  store.save(draft('中间'))
  store.save(draft('最新'))
  fs.utimesSync(daily, 1, 1)
  fs.writeFileSync(file, '{"version":')
  assert.deepEqual(store.load(), draft('中间'))
  assert.equal(fs.readFileSync(file, 'utf8'), '{"version":')
  fs.writeFileSync(backup('previous.json'), JSON.stringify(draft(false)))
  fs.unlinkSync(file)
  assert.deepEqual(store.load(), draft('最初'))
  store.save(draft('修复后'))
  assert.deepEqual(store.load(), draft('修复后'))
  assert.deepEqual(store.restore('previous.json'), draft('最初'))
})

test('全部损坏时停止读写，禁止自动初始化新书架', t => {
  const { store, file, backup } = fixture(t)
  store.save(draft())
  const name = store.backups()[0].name
  fs.writeFileSync(backup(name), '坏掉的备份')
  // Invalid UTF-8 inside a JSON string must not silently become U+FFFD.
  const bytes = Buffer.from(JSON.stringify(draft('X')))
  bytes[bytes.indexOf('X')] = 0xff
  fs.writeFileSync(file, bytes)
  assert.throws(() => store.load(), /未找到可用备份/)
  assert.throws(() => store.restore(name), /损坏/)
  assert.throws(() => store.save(draft()), /停止保存/)
  assert.deepEqual(fs.readFileSync(file), bytes)
  assert.equal(fs.readFileSync(backup(name), 'utf8'), '坏掉的备份')
  fs.unlinkSync(file)
  assert.throws(() => store.load(), /未找到可用备份/)
})

test('恢复仅允许本目录的受管文件，旧版本轮转也不碰其他文件', t => {
  const { store, file, backup } = fixture(t)
  store.save(draft())
  fs.copyFileSync(file, backup('copy.json'))
  for (const name of [null, {}, 7, 'copy.json', '../library.json', '..\\library.json',
    'previous.json', file, 'previous.json:stream', 'previous.json\0', 'sub/../previous.json']) {
    assert.throws(() => store.restore(name), /无效/)
  }
  assert.equal(store.backups().length, 1)
})

test('写入失败保留主文件，清理本次临时文件', t => {
  const { store, file, dir } = fixture(t)
  store.save(draft())
  const original = fs.renameSync
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === file) throw new Error('模拟重命名失败')
    original(from, to)
  })
  assert.throws(() => store.save(draft('新文本')), /模拟重命名失败/)
  assert.deepEqual(store.load(), draft())
  assert.ok(!fs.readdirSync(dir, { recursive: true }).some(entry => entry.endsWith('.tmp')))
})

test('每日、半小时备份分别轮转并按时间逆序列出，保留上一版', t => {
  const { store, backup } = fixture(t)
  const start = new Date(2025, 0, 1, 1).getTime()
  let now = start
  t.mock.method(Date, 'now', () => now)
  const rename = fs.renameSync
  t.mock.method(fs, 'renameSync', (from, to) => {
    rename(from, to)
    fs.utimesSync(to, now / 1000, now / 1000)
  })
  store.save(draft('首日'))
  fs.writeFileSync(backup('copy.json'), '保留')
  now += 29 * 60 * 1000
  store.save(draft('未到半小时'))
  assert.equal(store.backups().length, 2)
  for (let n = 1; n <= 15; n++) {
    now = start + n * 30 * 60 * 1000
    store.save(draft(String(n)))
  }
  for (let n = 1; n <= 16; n++) {
    now = start + n * 24 * 60 * 60 * 1000
    store.save(draft('第' + (n + 1) + '天'))
  }
  const list = store.backups()
  assert.equal(list.length, 27)
  assert.ok(list.every((entry, index) => !index || entry.time <= list[index - 1].time))
  const daily = list.filter(entry => entry.name.startsWith('daily-'))
  const interval = list.filter(entry => entry.name.startsWith('interval-'))
  assert.equal(daily.length, 14)
  assert.equal(interval.length, 12)
  assert.deepEqual(store.restore(daily.at(-1).name), draft('第4天'))
  assert.deepEqual(store.restore(interval.at(-1).name), draft('4'))
  assert.deepEqual(store.restore('previous.json'), draft('第16天'))
  assert.equal(fs.readFileSync(backup('copy.json'), 'utf8'), '保留')
})
