'use strict'

const path = require('node:path')
const fs = require('node:fs/promises')
const { constants } = require('node:fs')
const { randomUUID } = require('node:crypto')

const FILE = /^mj-[a-z0-9-]{1,180}\.mjsave$/
const MAX = 142 * 1024 * 1024
const LIST_LIMIT = 12 * 1024 * 1024
const PROPFIND = '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>'

class TransportError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

function fail(code, message) { throw new TransportError(code, message) }
function validateName(name) {
  if (typeof name !== 'string' || !FILE.test(name)) fail('INVALID', '云存档文件名无效。')
}
function checkSize(size, max = MAX) {
  if (size > max) fail('SIZE', max === MAX ? '单个云存档不能超过 142 MB。' : '云端文件列表过大，请换用新的存档子目录。')
}
function canceled(signal) {
  if (signal?.aborted) fail('ABORTED', '已取消云存档操作。')
}
function exists() { fail('EXISTS', '这个云端版本已存在，未覆盖。') }

function validateTransport(config) {
  const space = config?.space === undefined || config.space === '' ? 'Zheye' : config.space
  if (typeof space !== 'string' || !space.trim() || space !== space.trim() || space.endsWith('.') ||
      /[<>:"/\\|?*\x00-\x1f]/.test(space) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(space) ||
      !space.isWellFormed() || Buffer.byteLength(space) > 240) {
    fail('INVALID', '存档子目录请填写一个有效的文件夹名，不能包含路径分隔符。')
  }
  if (config?.mode === 'folder') {
    if (typeof config.folder !== 'string' || !path.isAbsolute(config.folder) || config.folder.includes('\0')) {
      fail('INVALID', '请先选择本机的网盘同步文件夹。')
    }
    return { mode:'folder', folder:path.resolve(config.folder), space }
  }
  if (config?.mode !== 'webdav') fail('INVALID', '请选择同步文件夹或 WebDAV。')
  const raw = typeof config.url === 'string' ? config.url.trim() : ''
  let base
  try {
    base = new URL(raw)
    if (!/^https?:\/\/[^/]/i.test(raw) || /[\\?#\x00-\x1f]/.test(raw) || base.username || base.password ||
        raw.split('/').slice(3).some(part => {
          const decoded = decodeURIComponent(part)
          return decoded === '.' || decoded === '..' || /[/\\\x00-\x1f]/.test(decoded)
        })) throw Error()
  } catch { fail('INVALID', '请输入 WebDAV 目录的完整网址，地址中不要包含账号、密码、查询参数或跳转路径。') }
  if (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(base.hostname))) {
    fail('INVALID', 'WebDAV 需要 HTTPS 地址。只有本机回环地址可用 HTTP。')
  }
  const { user, password } = config
  if (typeof user !== 'string' || !user.trim() || /[:\x00-\x1f]/.test(user) || user.length>1024 ||
      typeof password !== 'string' || !password || /[\x00-\x1f]/.test(password) || password.length>4096) {
    fail('INVALID', '请填写 WebDAV 账号和应用密码。')
  }
  base.pathname = base.pathname.replace(/\/+$/, '') + '/'
  return { mode:'webdav', url:base.href, user:user.trim(), password, space }
}

// Write the full payload privately in the same directory, then publish its immutable
// final name with link(2). Unlike rename, this cannot replace an existing file.
function local({ folder, space }, signal) {
  let root
  async function directory(create) {
    const parent = await fs.realpath(folder)
    if (!root) root = parent
    if (root !== parent) fail('INVALID', '同步目录已变更，请重新选择文件夹。')
    const dir = path.join(root, space)
    if (create) {
      try { await fs.mkdir(dir, { mode:0o700 }) }
      catch (e) { if (e.code !== 'EEXIST') throw e }
    }
    if (!(await fs.lstat(dir)).isDirectory() || path.relative(dir, await fs.realpath(dir))) {
      fail('INVALID', '存档子目录必须是普通文件夹，不能是链接。')
    }
    return dir
  }
  async function invoke(fn) {
    canceled(signal)
    try { return await fn() }
    catch (e) {
      canceled(signal)
      if (e instanceof TransportError) throw e
      if (e.code === 'EEXIST') exists()
      if (e.code === 'ENOENT') fail('NOT_FOUND', '同步文件夹或存档不存在，请检查网盘和磁盘连接。')
      if (e.code === 'ENOSPC') fail('SPACE', '同步文件夹所在磁盘空间不足。')
      if (['EACCES','EPERM','EBUSY'].includes(e.code)) fail('ACCESS', '无法读写同步目录，请检查权限和文件占用。')
      fail('IO', '无法访问同步目录，请检查网盘客户端并确认文件已下载。')
    }
  }
  return {
    init: () => invoke(async () => { await directory(true) }),
    list: () => invoke(async () => {
      const names = []
      for await (const file of await fs.opendir(await directory(false))) {
        canceled(signal)
        if (file.isFile() && FILE.test(file.name)) names.push(file.name)
      }
      return names
    }),
    read: name => invoke(async () => {
      const file = path.join(await directory(false), name)
      const stat = await fs.lstat(file, { bigint:true })
      if (!stat.isFile()) fail('INVALID', '云存档不是普通文件，无法读取。')
      checkSize(stat.size)
      const fd = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0))
      try {
        // Windows may return zero for the volume from lstat but not fstat.
        const info = await fd.stat({ bigint:true })
        if (!info.isFile() || info.ino !== stat.ino || (stat.dev && info.dev && info.dev !== stat.dev)) fail('INVALID', '同步文件已变化，请重试。')
        checkSize(info.size)
        return await collect(fd.createReadStream({ autoClose:false, signal }))
      } finally { await fd.close() }
    }),
    put: (name, data) => invoke(async () => {
      const dir = await directory(false)
      const temp = path.join(dir, '.zheye-' + randomUUID() + '.part')
      const fd = await fs.open(temp, 'wx', 0o600)
      try {
        try {
          await fd.writeFile(data, { signal })
          await fd.sync()
        } finally { await fd.close() }
        await directory(false)
        canceled(signal)
        try { await fs.link(temp, path.join(dir, name)) }
        catch (e) {
          if (['ENOTSUP','EOPNOTSUPP','ENOSYS','EXDEV','EPERM','EINVAL','UNKNOWN'].includes(e.code)) {
            fail('IO', '同步文件夹无法创建硬链接，请检查权限、选择 NTFS 目录或使用 WebDAV。')
          }
          throw e
        }
      } finally { await fs.unlink(temp).catch(() => {}) }
    })
  }
}

async function collect(stream) {
  let length = 0
  const chunks = []
  for await (const chunk of stream) {
    length += chunk.byteLength
    checkSize(length)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, length)
}

function httpError(status, method) {
  if (status >= 300 && status < 400) fail('REDIRECT', 'WebDAV 返回重定向，请填写最终目录网址。')
  if (status === 401 || status === 403) fail('AUTH', 'WebDAV 拒绝访问，请检查账号、应用密码与目录权限。')
  if (status === 404) fail('NOT_FOUND', '找不到 WebDAV 目录或存档，请确认服务器地址。')
  if (status === 412 || (method === 'PUT' && status === 409)) exists()
  if (status === 405 || status === 501) fail('UNSUPPORTED', '服务器不支持所需的 WebDAV 操作，请检查目录网址。')
  if (status === 409) fail('NOT_FOUND', 'WebDAV 父目录不存在，请先在网盘上创建。')
  if (status === 413) fail('SIZE', '单个存档超出了网盘上传大小限制。')
  if (status === 423) fail('LOCKED', '云端文件正被占用，请稍后重试。')
  if (status === 429) fail('RATE_LIMIT', 'WebDAV 请求过于频繁，请稍后重试或调长同步间隔。')
  if (status === 507) fail('SPACE', 'WebDAV 云端空间不足。')
  fail('HTTP', 'WebDAV 请求失败（HTTP ' + status + '）。请检查服务端设置。')
}

// Only use direct children of this collection. Never issue a request to an href
// from a server response. Rebuild all GET and PUT URLs from the original endpoint.
function childName(href, base) {
  try {
    const child = new URL(href, base)
    if (child.origin !== base.origin || child.username || child.password || child.search || child.hash) return
    const root = decodeURIComponent(base.pathname)
    const target = decodeURIComponent(child.pathname)
    if (!target.startsWith(root)) return
    const name = target.slice(root.length)
    if (FILE.test(name)) return name
  } catch {}
}

async function listing(stream, base) {
  const { SaxesParser } = require('saxes')
  const parser = new SaxesParser({ xmlns:true })
  const names = new Set(), stack = []
  let item, length = 0, count = 0, found = false
  const invalid = () => fail('XML', 'WebDAV 返回的目录格式异常，请检查网址是否为 WebDAV 接口。')
  parser.on('error', invalid)
  parser.on('doctype', invalid)
  parser.on('opentag', tag => {
    const key = tag.uri && tag.uri !== 'DAV:' ? '' : tag.local
    if (stack.length > 40) invalid()
    stack.push(key)
    if (stack.length === 1) {
      if (key !== 'multistatus') invalid()
      found = true
    }
    if (stack.length === 2 && key === 'response') item = { href:'', status:'', folder:false }
    if (item && stack.at(-2) === 'resourcetype' && key === 'collection') item.folder = true
  })
  const append = str => {
    if (!item || stack.length !== 3) return
    const field = stack.at(-1)
    if (field === 'href' || field === 'status') item[field] += str
  }
  parser.on('text', append)
  parser.on('cdata', append)
  parser.on('closetag', () => {
    if (stack.length === 2 && item) {
      count++
      const status = Number(/^HTTP\/\S+\s+(\d+)/i.exec(item.status.trim())?.[1])
      if (status >= 400) httpError(status, 'PROPFIND')
      const name = childName(item.href.trim(), base)
      if (name && !item.folder) names.add(name)
      item = null
    }
    stack.pop()
  })
  const decoder = new TextDecoder('utf-8', { fatal:true })
  for await (const bytes of stream) {
    length += bytes.byteLength
    checkSize(length, LIST_LIMIT)
    parser.write(decoder.decode(bytes, { stream:true }))
  }
  parser.write(decoder.decode()).close()
  if (!found) invalid()
  // https://help.jianguoyun.com/?p=2064 documents truncation at 750 entries.
  // Never use a truncated history as evidence that an old writer is up to date.
  if (base.hostname === 'dav.jianguoyun.com' && count >= 750) {
    fail('PARTIAL', '坚果云目录已接近单次列举的上限，可能遗漏版本。请改用新的存档子目录或本机同步文件夹。')
  }
  return [...names]
}

function webdav({ url, user, password, space }, signal) {
  const base = new URL(encodeURIComponent(space) + '/', url)
  const credentials = 'Basic ' + Buffer.from(user + ':' + password, 'utf8').toString('base64')
  async function request(method, name = '', data, depth = 1) {
    const headers = { Authorization:credentials, 'Cache-Control':'no-cache' }
    if (method === 'PROPFIND') {
      headers.Depth = String(depth)
      headers['Content-Type'] = 'application/xml; charset=utf-8'
      data = PROPFIND
    }
    if (method === 'PUT') {
      headers['Content-Type'] = 'application/octet-stream'
      headers['If-None-Match'] = '*'
    }
    const timeout = AbortSignal.timeout(method === 'PUT' || method === 'GET' ? 180000 : 30000)
    const active = signal ? AbortSignal.any([timeout, signal]) : timeout
    let res
    try {
      canceled(signal)
      res = await fetch(new URL(name, base), { method, headers, body:data, redirect:'manual', signal:active })
      const accepted = method === 'PROPFIND' ? [207,200] : method === 'GET' ? [200] : [201,204,200]
      if (!accepted.includes(res.status)) httpError(res.status, method)
      if (method === 'PUT' || method === 'MKCOL') {
        if (res.status === 200 && /text\/html/i.test(res.headers.get('content-type'))) {
          fail('UNSUPPORTED', '服务器返回网页而非 WebDAV 确认，请检查服务器地址。')
        }
        return
      }
      if (method === 'PROPFIND' && /\brel\s*=\s*"?next\b/i.test(res.headers.get('link') || '')) {
        fail('PARTIAL', '服务器仅返回一部分存档。为防止版本遗漏，请使用新的存档子目录或本机同步文件夹。')
      }
      if (!res.body) fail('EMPTY', 'WebDAV 返回空响应，请检查服务端。')
      checkSize(Number(res.headers.get('content-length')), method === 'PROPFIND' ? LIST_LIMIT : MAX)
      return await (method === 'PROPFIND' ? listing(res.body, base) : collect(res.body))
    } catch (e) {
      canceled(signal)
      if (timeout.aborted) fail('TIMEOUT', 'WebDAV 请求超时，请稍后重试。')
      if (e instanceof TransportError) throw e
      fail('NETWORK', '无法连接 WebDAV，或连接已中断。请检查网络、证书和服务器地址。')
    } finally { if (res?.body && !res.bodyUsed) await res.body.cancel().catch(() => {}) }
  }
  return {
    async init() {
      try { await request('PROPFIND', '', undefined, 0); return }
      catch (e) { if (e.code !== 'NOT_FOUND') throw e }
      try { await request('MKCOL') }
      catch (e) {
        // Another writer may have created this directory between the two requests.
        if (e.code !== 'UNSUPPORTED') throw e
        await request('PROPFIND', '', undefined, 0)
      }
    },
    list: () => request('PROPFIND'),
    read: name => request('GET', name),
    put: (name, bytes) => request('PUT', name, bytes)
  }
}

function createTransport(config, signal) {
  const cfg = validateTransport(config)
  const backend = cfg.mode === 'folder' ? local(cfg, signal) : webdav(cfg, signal)
  return {
    init: backend.init,
    list: backend.list,
    async read(name) {
      validateName(name)
      return backend.read(name)
    },
    async put(name, bytes) {
      validateName(name)
      if (!(bytes instanceof Uint8Array)) fail('INVALID', '云存档内容格式无效。')
      checkSize(bytes.byteLength)
      return backend.put(name, bytes)
    }
  }
}

module.exports = { createTransport, validateTransport }
