'use strict'

// Run after building the UI. Optional first argument is the packaged executable.
const { _electron } = require('playwright-core')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { createStore } = require('../src/main/store.cjs')

const project = path.resolve(__dirname, '..')
const output = path.join(project, '.check')
const exe = process.argv[2] && path.resolve(process.argv[2])
const repeated = '最后一班渡轮离开以后，江上的雾就漫过了候船亭的屋顶。'
const chapter = (id, title, text) => ({ id, title, text, history: [], summary: '' })
const chapters = [
  chapter('c1', '第一章　渡口', [
    '江砚从落满灰尘的信箱里抽出一张船票。上头的日期是明天。',
    repeated,
    '“小砚，这东西你从哪儿来的？”许姨问。'
  ].join('\n\n')),
  chapter('c2', '第二章　旧钟楼', [
    '许知夏锁上钟楼的铁门。楼顶的风把一页旧报纸吹到了河心。',
    '在第十二下钟响之前，登记簿上就多出了一个人的名字。'
  ].join('\n\n')),
  chapter('c3', '第三章　回声', [
    '江砚绕过售票亭，在潮湿的石阶上看见一行脚印。',
    repeated,
    '他下意识地摸了摸口袋，旧船票还在。',
    '“小砚，你又来晚了。”许知夏站在舷梯上，朝他微微一笑。'
  ].join('\n\n')),
  chapter('c4', '第四章　无名旅客', [
    '小砚把票根对着灯照了照。票根背面，藏着一行被海水泡淡的字。',
    '江砚慢慢地推开了门，又慢慢地推开了门。'
  ].join('\n\n'))
]
const fixture = { version: 1, active: 'sample', prefs: {}, books: [{
  id: 'sample', title: '江雾来信', author: '', active: 'c3', daily: {}, updated: Date.now(),
  outline: '一张来自明天的船票，牵出十年前发生在渡口的失踪案。',
  volumes: [{ id: 'v', title: '第一卷　雾起', chapters }],
  notes: [
    { id: 'n1', title: '许知夏', kind: '人物', aliases: ['许姨'], text: '末班船的检票员。她认得十年前的每一位乘客，唯独否认见过自己的弟弟。' },
    { id: 'n2', title: '白鹭渡口', kind: '地点', text: '候船亭背对旧城。退潮时，第二级石阶上能看见半截生锈的缆桩。' },
    { id: 'n3', title: '渡船的规矩', kind: '世界观', text: '每张票只能使用一次。有人在午夜登船，登记簿就会添上一行字。' },
    { id: 'n4', title: '消失的第十二声', kind: '伏笔', plantId: 'c2', dueId: 'c4', text: '钟声录音在最后一下戛然而止，钟楼下的录音机却没有停。' },
    { id: 'n5', title: '结尾的一盏灯', kind: '灵感', text: '船靠岸时，江对面早已拆除的售票亭里，有人打开了灯。' }
  ]
}] }

const errors = []
let app, page
const button = name => page.getByRole('button', { name, exact: true }).click()
const fill = (selector, value) => page.locator(selector).fill(value)
const choose = (selector, value) => page.locator(selector).selectOption(value)
const nav = name => page.locator('.rail').getByRole('button', { name, exact: true }).click()
async function screenshot(name) {
  await page.locator('.notice').waitFor({ state: 'hidden', timeout: 5500 })
  await page.locator('.saveState').filter({ hasText: '已自动保存' }).waitFor()
  await page.mouse.move(4, 4)
  await page.screenshot({ path: path.join(output, name + '.png'), scale: 'css', animations: 'disabled' })
}
async function verifyChapter(index, selected) {
  const expected = chapters[index]
  await page.waitForFunction(title => document.querySelector('.chapterTitle')?.value === title, expected.title)
  assert.equal(await page.locator('.chap.active span').first().innerText(), expected.title)
  if (selected) {
    await page.waitForFunction(text => window.getSelection()?.toString() === text, selected)
  }
}
async function save() {
  await page.keyboard.press('Control+s')
  await page.locator('.saveState').filter({ hasText: '已自动保存' }).waitFor()
}

async function checkNotes() {
  await nav('设定')
  await button('新建设定')
  await fill('#mx-note-form input[data-start]', '江砚')
  await page.getByLabel('别名', { exact: true }).fill('小砚、阿砚，江砚、小砚')
  await fill('#mx-content', '在旧城长大的修表师。他知道钟楼的暗门在哪里，却还不知道谁改了末班船的时刻表。')
  await button('保存设定')
  await button('新建设定')
  await page.locator('.mx-kinds').getByRole('button', { name: '伏笔' }).click()
  await fill('#mx-note-form input[data-start]', '明天的船票')
  await fill('#mx-content', '信箱里的船票印着次日的日期。第三章要交代售票员为何认得这张票。')
  await page.getByLabel('埋设章', { exact: true }).selectOption('c1')
  await page.getByLabel('预计回收章', { exact: true }).selectOption('c3')
  await button('保存设定')
  const thread = page.locator('.mx-card').filter({ hasText: '明天的船票' })
  assert.equal(await thread.locator('.mx-stage').innerText(), '已到回收章')
  await screenshot('notes')

  await page.locator('.mx-filters button').filter({ hasText: '伏笔' }).click()
  await page.locator('.mx-stages button').filter({ hasText: '已到回收章' }).click()
  assert.equal(await page.locator('.mx-card').count(), 1)
  await button('编辑设定 明天的船票')
  await page.getByLabel('实际回收章', { exact: true }).selectOption('c3')
  await button('保存设定')
  assert.equal(await thread.locator('.mx-stage').innerText(), '已回收')
  await thread.locator('.mx-clues button').first().click()
  await verifyChapter(0)

  await nav('设定')
  await button('人物提及')
  await fill('.mx-search input', '小砚')
  assert.deepEqual(await page.locator('.mx-matrix tbody td').allInnerTexts(), ['2', '–', '2', '2'])
  await page.locator('.mx-matrix tbody tr').nth(2).locator('td button').click()
  await page.locator('.mx-ref-list button').nth(1).click()
  await verifyChapter(2, '小砚')
  console.log('PASS note aliases, mention matching and text selection, clue state/filter/payoff and chapter jumps')
}

async function addEvent(title, time, chapterId, place, description) {
  await button('新建事件')
  await fill('#stx-event input[data-start]', title)
  await fill('#stx-event input[list="stx-threads"]', '失踪案')
  await page.locator('#stx-event').getByLabel('故事时间').fill(time)
  await choose('#stx-event select', chapterId)
  await button('江砚')
  await fill('#stx-event input[list="stx-places"]', place)
  await fill('#stx-event textarea', description)
  await button('保存事件')
}
async function checkTimeline() {
  await nav('时序')
  await addEvent('在票根上发现留言', '第二天 05:50', 'c4', '候船亭', '对着灯才能读出纸上的名字。')
  await addEvent('收到寄自明天的船票', '第一天 19:20', 'c1', '南街老宅', '信箱没有撬过的痕迹。寄件人一栏，写的是江砚自己的名字。')
  await addEvent('钟楼监控拍到人影', '第一天 23:50', 'c2', '旧钟楼', '监控里的人穿着江砚的外套，手里拿着一只怀表。')
  await addEvent('检票口留下签名', '第一天 23:50', 'c3', '白鹭渡口', '许知夏坚持说，江砚当晚一直在渡口。')
  await button('按时间排序')
  const first = page.locator('.stx-title').first()
  assert.equal(await first.innerText(), '收到寄自明天的船票')
  assert.equal(await page.locator('.stx-alert').count(), 2)
  await button('撤销排序')
  assert.equal(await first.innerText(), '在票根上发现留言')
  await button('按时间排序')
  await screenshot('timeline')
  await page.locator('.stx-review').click()
  assert.equal(await page.locator('.stx-card').count(), 2)
  await button('清除筛选')
  await button('章节顺序')
  await page.locator('.stx-link').nth(1).click()
  await verifyChapter(1)
  console.log('PASS event creation, chronological sort, undo, simultaneous-location warning and chapter jump')
}

async function checkProof() {
  await nav('校对')
  await button('全书')
  await page.locator('.mp-filters button').filter({ hasText: '重复段落' }).click()
  await page.locator('.mp-paragraph').waitFor()
  assert.equal(await page.locator('.mp-item').count(), 1)
  assert.deepEqual(await page.locator('.mp-passage mark').allInnerTexts(), [repeated, repeated])
  await page.locator('.mp-filters button').filter({ hasText: '全部提示' }).click()
  await screenshot('proof')
  await page.locator('.mp-filters button').filter({ hasText: '重复段落' }).click()
  await page.locator('.mp-passage').last().click()
  await verifyChapter(2, repeated)
  await button('下一章')
  await verifyChapter(3)
  await button('上一章')
  await verifyChapter(2)
  console.log('PASS cross-chapter duplicate detection, jump to exact paragraph and navigation')
}

async function checkPaper() {
  await nav('设置')
  const paper = page.locator('.mj-pref-row').filter({ hasText: '日间纸色' }).locator('select')
  const colors = new Set()
  for (const name of ['white', 'green', 'cream']) {
    await paper.selectOption(name)
    if (name !== 'white') await page.locator('.app.' + name).waitFor()
    colors.add(await page.locator('.app').evaluate(el => getComputedStyle(el).getPropertyValue('--bg').trim()))
  }
  assert.equal(colors.size, 3, 'Each daylight paper option should change the background')
  await page.keyboard.press('Escape')
  await save()
  console.log('PASS white, bamboo and cream paper settings')
}

async function run() {
  fs.mkdirSync(output, { recursive: true })
  const dir = fs.realpathSync(output)
  const profile = fs.mkdtempSync(path.join(dir, 'workspace-'))
  const store = createStore(path.join(profile, 'library'))
  try {
    store.save(fixture)
    app = await _electron.launch({
      cwd: project, executablePath: exe || require('electron'),
      args: [...(exe ? [] : ['.']), '--user-data-dir=' + profile, '--disable-gpu', '--disable-background-networking'],
      timeout: 20000
    })
    // Verify isolation before any interaction, even when testing a packaged executable.
    const actual = await app.evaluate(({ app }) => app.getPath('userData'))
    assert.equal(fs.realpathSync(actual), profile)
    page = await app.firstWindow()
    page.setDefaultTimeout(5000)
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1360, 920))
    await page.locator('.cm-content').waitFor()
    assert.equal(await page.locator('.bookName strong').innerText(), '江雾来信')
    await verifyChapter(2)
    await checkNotes()
    await checkTimeline()
    await checkProof()
    await checkPaper()
    const state = store.load()
    assert.equal(state.books.length, 1)
    const book = state.books[0]
    assert.equal(state.prefs.paper, 'cream')
    assert.deepEqual(book.notes.find(n => n.title === '江砚').aliases, ['小砚', '阿砚'])
    assert.equal(book.notes.find(n => n.title === '明天的船票').payoffId, 'c3')
    assert.equal(book.events.length, 4)
    assert.equal(book.events[0].chapterId, 'c1')
    assert.deepEqual(book.volumes[0].chapters.map(c => c.text), chapters.map(c => c.text))
    assert.deepEqual(errors, [])
    console.log('PASS isolated persistence with manuscript unchanged and no renderer errors')
  } finally {
    try { if (app) await app.close() } finally {
      if (fs.realpathSync(profile) === profile && path.dirname(profile) === dir && /^workspace-[a-zA-Z0-9]{6}$/.test(path.basename(profile))) {
        fs.rmSync(profile, { recursive: true, maxRetries: 5, retryDelay: 200 })
      }
    }
  }
}

run().catch(e => { console.error(e, errors); process.exitCode = 1 })

