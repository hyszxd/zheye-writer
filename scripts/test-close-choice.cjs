'use strict'
// node scripts/test-close-choice.cjs [path/to/折页行舟.exe]
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { _electron } = require('playwright-core')
const { createStore } = require('../src/main/store.cjs')

const root = path.resolve(__dirname, '..')
const check = path.join(root, '.check')
const executable = process.argv[2] && path.resolve(process.argv[2])
const original = '小轮船已经离开码头。'
const draft = '潮水退去以后，石阶上只剩一只蓝色的手套。'
const ending = '她把它装进了口袋。'
const fixture = {
  version: 1, active: 'story', prefs: {}, books: [{
    id: 'story', title: '雨后码头', author: '', active: 'first', outline: '', updated: Date.now(),
    daily: {}, notes: [], volumes: [{ id: 'vol', title: '正文', chapters: [
      { id: 'first', title: '第一章　归航', text: original, summary: '', history: [] }
    ] }]
  }]
}

async function main() {
  fs.mkdirSync(check, {recursive: true})
  assert.equal(fs.realpathSync(check), check)
  const profile = fs.mkdtempSync(path.join(check, 'close-choice-'))
  const store = createStore(path.join(profile, 'library'))
  const readDraft = () => store.load().books[0].volumes[0].chapters[0].text
  const errors = []
  let app, page

  async function launch() {
    app = await _electron.launch({
      executablePath: executable || require('electron'), cwd: root, timeout: 18000,
      args: [...(executable ? [] : ['.']), '--user-data-dir=' + profile, '--disable-gpu',
        '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost']
    })
    assert.equal(await app.evaluate(({app}) => app.getPath('userData')), profile)
    await app.context().route(/^https?:/i, route => {
      errors.push('Unexpected external request')
      return route.abort()
    })
    page = await app.firstWindow()
    page.setDefaultTimeout(4500)
    page.on('pageerror', error => errors.push(error.message))
    await page.locator('.cm-content').waitFor()
    assert.equal(await page.locator('.bookName strong').textContent(), fixture.books[0].title)
    await app.evaluate(({BrowserWindow}) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.setSize(1270, 900)
      // Capture the actual native objects at launch, before the first minimize.
      const {icon, menu} = win.zheyeTray
      globalThis.__zheyeTrayTest = {
        win, icon, menu,
        same: () => {
          const windows = BrowserWindow.getAllWindows()
          return windows.length === 1 && windows[0] === win && !win.isDestroyed() &&
            !icon.isDestroyed() && win.zheyeTray?.icon === icon && win.zheyeTray.menu === menu
        }
      }
    })
    await checkRestored()
    const labels = await app.evaluate(() => globalThis.__zheyeTrayTest.menu.items
      .filter(item => item.enabled && item.visible).map(item => item.label))
    assert.ok(labels.includes('打开折页行舟') && labels.includes('退出折页行舟'), 'Missing tray menu actions at startup')
  }
  const closeButton = () => page.locator('.windowBtns button').last()
  const choice = () => page.locator('select[aria-label="点击关闭按钮时"]')
  async function settings(expected, value) {
    await page.getByRole('button', {name: '设置', exact: true}).click()
    assert.equal(await choice().inputValue(), expected)
    assert.equal(await choice().locator('option[value="minimize"]').innerText(), '最小化到系统托盘')
    if (value) await choice().selectOption(value)
    assert.equal(await choice().inputValue(), value || expected)
    if (value === 'minimize') {
      await page.locator('.saveState').filter({hasText: '已自动保存'}).waitFor()
      await page.screenshot({path: path.join(check, 'close-choice.png'), scale: 'css'})
    }
    await page.keyboard.press('Escape')
    await page.locator('dialog').waitFor({state: 'detached'})
  }
  async function expectExit(action) {
    await Promise.all([
      app.waitForEvent('close', {timeout: 7000}),
      action().catch(error => { if (!page.isClosed()) throw error })
    ])
    app = null
  }
  async function waitUntil(checkCondition, message) {
    const timeout = Date.now() + 6500
    while (Date.now() < timeout) {
      if (await checkCondition()) return
      await delay(50)
    }
    throw Error(message)
  }
  async function checkRestored() {
    await waitUntil(() => app.evaluate(() => {
      const {win, same} = globalThis.__zheyeTrayTest
      return same() && !win.isMinimized() && win.isVisible()
    }), 'Expected the original visible window and the same persistent tray icon')
    assert.equal(page.isClosed(), false)
  }
  async function taskbarAndRestore() {
    await page.locator('.windowBtns button').first().click()
    await waitUntil(() => app.evaluate(() => {
      const {win, same} = globalThis.__zheyeTrayTest
      return same() && win.isMinimized()
    }), 'The minus button should minimize to the taskbar and retain the same tray icon')
    await app.evaluate(() => {
      const {win} = globalThis.__zheyeTrayTest
      win.restore()
      win.focus()
    })
    await checkRestored()
  }
  async function hideToTray(expectedText) {
    await closeButton().click()
    await waitUntil(() => app.evaluate(() => {
      const {win, same} = globalThis.__zheyeTrayTest
      return same() && !win.isVisible() && !win.isMinimized()
    }), 'The close button did not hide the original window with its startup tray icon')
    assert.equal(page.isClosed(), false)
    await waitUntil(() => readDraft() === expectedText, 'Draft was not saved while hidden in the tray')
  }
  async function clickTray(label = 'click') {
    await app.evaluate(({BrowserWindow}, label) => {
      const {icon, menu, win, same} = globalThis.__zheyeTrayTest
      if (label === 'click' || label === 'double-click') {
        const events = label === 'click' ? ['click'] : ['click', 'click', 'double-click']
        for (const type of events) {
          icon.emit(type, {}, icon.getBounds(), {x: 0, y: 0})
          if (!same()) throw Error('A click destroyed or replaced the tray icon or the original window')
        }
        return
      }
      const item = menu.items.find(i => i.label === label)
      item.click(item, BrowserWindow.fromId(win.id), {})
    }, label)
  }

  try {
    store.save(fixture)
    await launch()
    await settings('exit')
    await clickTray('double-click')
    await checkRestored()
    await expectExit(() => closeButton().click())
    console.log('PASS persistent icon at startup, rapid clicks while visible, default close exits')

    await launch()
    await settings('exit', 'minimize')
    await taskbarAndRestore()
    console.log('PASS minus minimizes to taskbar and preserves the icon')
    await page.locator('.cm-content').click()
    await page.keyboard.press('Control+a')
    await page.keyboard.insertText(draft)
    await hideToTray(draft)
    await clickTray()
    await checkRestored()
    await clickTray()
    await checkRestored()
    await hideToTray(draft)
    await clickTray('double-click')
    await checkRestored()
    await hideToTray(draft)
    await app.evaluate(({app}) => app.emit('second-instance', {}, [], process.cwd(), {}))
    await checkRestored()
    assert.equal(await page.locator('.cm-content').textContent(), draft)
    console.log('PASS single click, repeated click, double click and second launch reuse one icon and window')
    await hideToTray(draft)
    await clickTray('打开折页行舟')
    await checkRestored()
    assert.equal(await page.locator('.cm-content').textContent(), draft)
    await hideToTray(draft)
    await expectExit(() => clickTray('退出折页行舟'))
    assert.equal(readDraft(), draft)
    console.log('PASS close hides to tray, click and menu restore, tray exit saves and quits')

    await launch()
    await settings('minimize')
    assert.equal(await page.locator('.cm-content').textContent(), draft)
    await page.locator('.cm-content').click()
    await page.keyboard.press('Control+End')
    await page.keyboard.insertText(ending)
    await expectExit(() => page.keyboard.press('Control+q'))
    assert.equal(readDraft(), draft + ending)
    console.log('PASS tray preference persists, Ctrl+Q saves and quits')

    await launch()
    assert.equal(await page.locator('.cm-content').textContent(), draft + ending)
    await settings('minimize', 'exit')
    await expectExit(() => closeButton().click())
    await launch()
    await settings('exit')
    await expectExit(() => closeButton().click())
    assert.equal(readDraft(), draft + ending)
    assert.deepEqual(errors, [])
    console.log('PASS switch back and reopen in exit mode')
  } finally {
    if (app) await app.close()
    assert.equal(fs.realpathSync(profile), profile)
    assert.equal(path.dirname(profile), check)
    assert.match(path.basename(profile), /^close-choice-\w+$/)
    fs.rmSync(profile, {recursive: true, maxRetries: 8, retryDelay: 250})
  }
}

main().catch(error => {console.error(error); process.exitCode = 1})
