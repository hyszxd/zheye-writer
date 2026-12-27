'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')

const BACKUP_NAME = /^(?:previous|daily-\d{4}-\d{2}-\d{2}|interval-\d{13})\.json$/
const INTERVAL = 30 * 60 * 1000
const KEEP = { daily: 14, interval: 12 }

function valid(state) {
  if (state?.version !== 1 || !Array.isArray(state.books)) return false
  function item(entry, ids) {
    if (typeof entry?.id !== 'string' || !entry.id.trim() || ids.has(entry.id)
        || typeof entry.title !== 'string') return false
    ids.add(entry.id)
    return true
  }
  const books = new Set()
  for (const book of state.books) {
    if (!item(book, books) || !Array.isArray(book.volumes)) return false
    const volumes = new Set()
    const chapters = new Set()
    for (const volume of book.volumes) {
      if (!item(volume, volumes) || !Array.isArray(volume.chapters)) return false
      for (const chapter of volume.chapters) {
        if (!item(chapter, chapters) || typeof chapter.text !== 'string') return false
      }
    }
    if (!chapters.size) return false
  }
  return true
}

// Keep the temporary file beside the destination so the final rename is atomic.
function writeAtomic(file, bytes) {
  const temp = file + '.' + randomUUID() + '.tmp'
  const fd = fs.openSync(temp, 'wx', 0o600)
  try {
    try {
      fs.writeFileSync(fd, bytes)
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
    fs.renameSync(temp, file)
  } catch (error) {
    try { fs.unlinkSync(temp) } catch {}
    throw error
  }
}

function localDay(now) {
  const date = new Date(now)
  const pad = n => String(n).padStart(2, '0')
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-')
}

function createStore(dir, options = {}) {
  const primary = path.join(dir, 'library.json')
  const folder = options.folder || path.join(dir, 'backups')
  const stat = file => fs.lstatSync(file, { throwIfNoEntry: false })

  function backups() {
    options.beforeBackup?.()
    const base = stat(folder)
    if (!base) return []
    if (!base.isDirectory()) throw new Error('备份路径不是普通文件夹，已停止访问。')
    const list = []
    for (const name of fs.readdirSync(folder)) {
      if (!BACKUP_NAME.test(name)) continue
      const info = stat(path.join(folder, name))
      if (info?.isFile()) list.push({ name, time: info.mtimeMs, size: info.size })
    }
    return list.sort((a, b) => b.time - a.time || a.name.localeCompare(b.name))
  }

  // Only malformed data is recoverable. An I/O error must never look like a
  // clean first run, or let a stale backup silently overwrite a locked file.
  function read(file) {
    const bytes = fs.readFileSync(file)
    let state
    try {
      state = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch { return null }
    return valid(state) ? { state, bytes } : null
  }

  function current() {
    options.beforePrimary?.()
    const info = stat(primary)
    if (info) {
      if (!info.isFile()) throw new Error('书架路径不是普通文件，已停止访问。')
      const saved = read(primary)
      if (saved) return { ...saved, primary: true }
    }
    const list = backups()
    if (!info && !list.length) return null
    for (const { name } of list) {
      const copy = read(path.join(folder, name))
      if (copy) return copy
    }
    throw new Error('书架损坏，未找到可用备份。已停止保存并保留原文件，请检查数据目录。')
  }

  function load() {
    return current()?.state ?? null
  }

  function restore(name) {
    if (typeof name !== 'string' || !BACKUP_NAME.test(name)
        || !backups().some(entry => entry.name === name)) {
      throw new Error('备份不存在或文件名无效。')
    }
    const copy = read(path.join(folder, name))
    if (!copy) throw new Error('这份备份已损坏或格式不兼容，请选择其他版本。')
    return copy.state
  }

  function snapshot(bytes) {
    const now = Date.now()
    const daily = 'daily-' + localDay(now) + '.json'
    const list = backups()
    const latest = list.find(entry => entry.name !== 'previous.json')
    if (!list.some(entry => entry.name === daily)) {
      writeAtomic(path.join(folder, daily), bytes)
    } else if (now - latest.time >= INTERVAL) {
      writeAtomic(path.join(folder, 'interval-' + now + '.json'), bytes)
    } else return

    const updated = backups()
    for (const [kind, count] of Object.entries(KEEP)) {
      const copies = updated.filter(entry => entry.name.startsWith(kind + '-'))
      for (const old of copies.slice(count)) fs.unlinkSync(path.join(folder, old.name))
    }
  }

  function save(state) {
    let bytes
    try {
      bytes = Buffer.from(JSON.stringify(state), 'utf8')
      if (!valid(JSON.parse(bytes))) throw new Error()
    } catch {
      throw new Error('书架数据格式不正确，已取消保存。请检查作品、分卷和章节。')
    }
    const old = current()
    const changed = !old?.primary || !bytes.equals(old.bytes)
    // A removable backup drive must never prevent a local save. Primary disk
    // errors still propagate so the renderer can veto closing the window.
    let warning = ''
    const warn = () => { warning = '书稿已保存，但本地备份未完成，请检查备份目录和剩余空间。' }
    try {
      options.beforeBackup?.()
      fs.mkdirSync(folder, { recursive: true, mode: 0o700 })
      if (!stat(folder)?.isDirectory()) throw new Error('备份目录不可用。')
      if (changed && old) writeAtomic(path.join(folder, 'previous.json'), old.bytes)
    } catch { warn() }
    if (changed) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
      writeAtomic(primary, bytes)
    }
    if (!warning) {
      try { snapshot(bytes) } catch { warn() }
    }
    return { warning }
  }

  return { load, save, backups, restore }
}

module.exports = { createStore, writeAtomic, valid, BACKUP_NAME }
