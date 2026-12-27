'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { createStore, writeAtomic, valid, BACKUP_NAME } = require('./store.cjs')

const labels = { library: '折页行舟书架', backups: '折页行舟备份', cache: '折页行舟缓存' }
const keys = Object.keys(labels)
const stat = p => fs.lstatSync(p, { throwIfNoEntry: false })
const absolute = s => typeof s === 'string' && !s.includes('\0') && path.isAbsolute(s)
const same = (a,b) => path.relative(a,b) === ''
const within = (base,p) => {
  const rel = path.relative(base,p)
  return rel !== '..' && !rel.startsWith('..'+path.sep) && !path.isAbsolute(rel)
}
const overlap = (a,b) => within(a,b) || within(b,a)
const marker = dir => path.join(dir,'.zheye-directory')
const stamp = (id,kind) => 'zheye/1/'+id+'/'+kind
const primary = dir => path.join(dir,'library.json')

// Canonicalize the longest existing prefix, including parents reached via NTFS
// junctions. Unmounted disks have no existing prefix but remain comparable.
function canonical(p) {
  if (!absolute(p)) throw Error('请指定完整的文件夹路径。')
  let root = path.resolve(p)
  while (!stat(root)) {
    if (path.dirname(root) === root) return path.resolve(p)
    root = path.dirname(root)
  }
  return path.join(fs.realpathSync.native(root), path.relative(root,p))
}
// A disconnected backup/cache volume can raise EIO or EACCES instead of
// ENOENT. Its marker is checked again before use. Never let such a volume
// prevent an unrelated local library from opening.
function existingLocation(p) {
  try { return canonical(p) }
  catch (error) {
    if (!error.code || !absolute(p)) throw error
    return path.resolve(p)
  }
}
function checkMarker(dir, id, kind) {
  const file = marker(dir)
  if (!stat(dir)?.isDirectory() || !stat(file)?.isFile() ||
      fs.readFileSync(file,'utf8') !== stamp(id,kind)) throw Error('目录未连接或标识不匹配。')
}
function ensureWritable(dir) {
  const file = path.join(dir,'.zheye-check-'+randomUUID())
  fs.writeFileSync(file,'',{flag:'wx',mode:0o600})
  fs.unlinkSync(file)
}
function readValid(file) {
  if (!stat(file)?.isFile()) throw Error('没有找到书架文件 library.json。')
  const bytes = fs.readFileSync(file)
  try {
    if (valid(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)))) return bytes
  } catch {}
  throw Error('书架文件损坏，请选择另一份完整书架。')
}

function createLocations({app,dialog,shell,session,handle,window:win,cloudFolder=()=>''}) {
  const profile = path.resolve(app.getPath('userData'))
  const defaults = {
    library: path.join(profile,'library'),
    backups: path.join(profile,'library','backups'),
    cache: profile
  }
  const configFile = path.join(profile,'locations.json')
  const selected = new Map()
  let id = randomUUID(), paths = {...defaults}, configError = '', cacheWarning = ''
  let cache = defaults.cache

  function validate(next,opening=false) {
    const resolveKey=key=>opening||same(next[key],paths[key])
      ?existingLocation(next[key]):canonical(next[key])
    for (const key of keys) {
      if (!absolute(next[key])) throw Error('存储路径无效，请重新选择目录。')
      if (same(next[key], defaults[key])) continue
      if (overlap(resolveKey(key), canonical(profile))) throw Error('请在折页行舟的应用数据目录之外选择独立的存储目录。')
    }
    for (let i=0;i<keys.length;i++) for (const other of keys.slice(i+1)) {
      const key = keys[i]
      if (same(next[key],defaults[key]) && same(next[other],defaults[other])) continue
      if (overlap(resolveKey(key),resolveKey(other))) throw Error('书架、备份和缓存需要独立的文件夹，不能相同或相互包含。')
    }
  }
  function checkCloudFolder(folder,next=paths) {
    if (!folder) return
    const cloud = existingLocation(folder)
    for (const p of [profile,cache,...keys.map(k=>next[k])]) {
      if (overlap(cloud,existingLocation(p))) throw Error('云同步目录与本地书架、备份、缓存或应用配置重叠，请选择独立的同级目录。')
    }
  }
  try {
    if (stat(configFile)) {
      if (!stat(configFile).isFile()) throw Error('配置文件异常。')
      const config = JSON.parse(fs.readFileSync(configFile,'utf8'))
      if (config.version!==1 || !/^[a-f0-9-]{36}$/i.test(config.id)) throw Error('配置版本有误。')
      validate(config.paths,true)
      paths = {...config.paths}
      id = config.id
    }
  } catch {
    configError = '存储位置配置不可用，已停止读写。请重新连接存有 library.json 的书架目录。'
  }
  // Electron must receive sessionData before app.whenReady(). Never repurpose
  // an unmarked directory if a removable cache disk was replaced.
  if (!same(paths.cache,defaults.cache)) {
    try {
      checkMarker(paths.cache,id,'cache')
      ensureWritable(paths.cache)
      app.setPath('sessionData',paths.cache)
      cache = paths.cache
    } catch {
      cacheWarning = '自定义缓存暂不可用，本次使用默认位置。重新连接缓存盘后重启即可。'
    }
  }

  function beforePrimary() {
    if (configError) throw Error(configError)
    if (same(paths.library,defaults.library)) return
    try {
      checkMarker(paths.library,id,'library')
      if (!stat(primary(paths.library))?.isFile()) throw Error()
    } catch {
      throw Error('找不到原书架，已停止读写。请接回原磁盘，或重新连接书架。原位置为 '+paths.library)
    }
  }
  function beforeBackup() {
    if (same(paths.backups,defaults.backups)) return
    try { checkMarker(paths.backups,id,'backups') }
    catch { throw Error('备份盘不可用，书稿仍保存在书架目录。请接回磁盘或更改备份位置。') }
  }
  function makeStore() {
    return createStore(paths.library,{folder:paths.backups,beforePrimary,beforeBackup})
  }
  let active = makeStore()
  function commit(next,profileId=id) {
    fs.mkdirSync(profile,{recursive:true,mode:0o700})
    writeAtomic(configFile,Buffer.from(JSON.stringify({version:1,id:profileId,paths:next})))
    id = profileId
    paths = {...next}
    configError = ''
    active = makeStore()
    selected.clear()
    if (same(cache,paths.cache)) cacheWarning = ''
  }
  function backupStats() {
    try {
      const list = active.backups()
      return {list,warning:''}
    } catch { return {list:[],warning:'原备份目录暂不可读。更换备份位置会从当前书稿开始备份，原盘的备份保留在原处。'} }
  }
  async function status() {
    let size = null
    try { size = await session.defaultSession.getCacheSize() } catch {}
    const {list,warning} = backupStats()
    return {
      defaults, paths:{...paths}, activeCache:cache,
      cacheSize:size, cacheWarning, backupWarning:warning,
      pendingRestart:!same(cache,paths.cache),
      librarySize:stat(primary(paths.library))?.size || 0,
      backupSize:list.reduce((n,f)=>n+f.size,0),backupCount:list.length
    }
  }
  function prepare(key,dir) {
    const original = stat(dir)
    const isDefault = same(dir,defaults[key])
    if (!original) fs.mkdirSync(dir,{recursive:true,mode:0o700})
    if (!stat(dir)?.isDirectory()) throw Error('目标不是普通文件夹。')
    if (!isDefault) {
      if (stat(marker(dir))) {
        try { checkMarker(dir,id,key) }
        catch { throw Error('目标属于其他书架或配置，请另选一个空目录。') }
      } else {
        if (fs.readdirSync(dir).length) throw Error('目标目录已有其他内容，请另选一个空目录。')
        fs.writeFileSync(marker(dir),stamp(id,key),{flag:'wx',flush:true,mode:0o600})
      }
    }
    ensureWritable(dir)
  }
  function migrate(draft) {
    beforePrimary()
    const next = {}
    for (const k of keys) {
      const value = draft?.[k]
      if (!absolute(value) || !(same(value,defaults[k]) || same(value,paths[k]) || value===selected.get(k))) {
        throw Error('请使用「更改」选择存储目录。')
      }
      next[k] = path.resolve(value)
    }
    validate(next)
    checkCloudFolder(cloudFolder(),next)
    const changes = keys.filter(k=>!same(paths[k],next[k]))
    if (!changes.length) return
    for (const key of changes) {
      const dest = canonical(next[key])
      for (const old of [paths.library,paths.backups,cache,paths.cache]) {
        if (same(old,profile) || same(next[key],defaults[key])) continue
        if (key==='cache' && same(next.cache,cache)) continue
        if (overlap(dest,existingLocation(old))) throw Error('目标目录与当前使用中的位置重叠，请另选一个文件夹。')
      }
    }
    // No active path is changed until all copies have been checked. The
    // original tree is never removed, even after the switch succeeds.
    const source = readValid(primary(paths.library))
    if (!stat(configFile)) {
      // Allocate a stable owner before copying anything. A failed first
      // migration can then safely resume into its own folder after relaunch.
      writeAtomic(configFile,Buffer.from(JSON.stringify({version:1,id,paths})))
    }
    const rollback = []
    const archiveId = '迁移前留存-'+Date.now()+'-'+randomUUID().slice(0,8)
    function copy(dir,name,bytes,time) {
      const file = path.join(dir,name), previous = stat(file)
      if (previous) {
        if (!previous.isFile()) throw Error('目标包含同名特殊文件，已停止迁移。')
        const old = fs.readFileSync(file)
        if (bytes.equals(old)) return
        if (name==='library.json') readValid(file)
        // Returning to the old default location may find an earlier copy.
        // Retain it separately and make the change reversible until commit.
        const stash = path.join(dir,archiveId)
        fs.mkdirSync(stash,{recursive:true,mode:0o700})
        const retained = path.join(stash,name)
        fs.writeFileSync(retained,old,{flag:'wx',flush:true,mode:0o600})
        if (!fs.readFileSync(retained).equals(old)) throw Error('旧版本留存校验失败。')
        rollback.push(()=>writeAtomic(file,fs.readFileSync(retained)))
      }
      writeAtomic(file,bytes)
      if (!fs.readFileSync(file).equals(bytes)) throw Error('目标文件校验失败，未切换存储位置。')
      if (time) fs.utimesSync(file,time/1000,time/1000)
    }
    try {
      for (const key of changes) prepare(key,next[key])
      if (changes.includes('backups')) {
        const {list,warning} = backupStats()
        if (warning && !draft.allowMissingBackups) throw Error('原备份目录暂不可读。请连接原盘，或重新打开存储设置后确认从当前书架重新备份。')
        for (const {name,time} of list) {
          if (!BACKUP_NAME.test(name)) throw Error('无效的备份名称。')
          const file = path.join(paths.backups,name)
          if (!stat(file)?.isFile()) throw Error('原备份已变化，请重新迁移。')
          copy(next.backups,name,fs.readFileSync(file),time)
        }
        if (!list.length) copy(next.backups,'previous.json',source)
      }
      if (changes.includes('library')) copy(next.library,'library.json',source)
      const target = createStore(next.library,{folder:next.backups})
      if (!target.load() || !readValid(primary(next.library)).equals(source)) throw Error('新书架验证失败。')
      commit(next)
    } catch (e) {
      for (const undo of rollback.reverse()) { try { undo() } catch {} }
      throw Error('未切换存储位置，仍使用原书架。'+e.message)
    }
  }
  handle('locationStatus',status)
  handle('locationApply',async draft=>{migrate(draft);return status()})
  handle('locationPick',async kind=>{
    if (!keys.includes(kind)) throw Error('未知的存储类型。')
    const choice = await dialog.showOpenDialog(win(),{
      title:'选择父目录，折页行舟会使用其下的「'+labels[kind]+'」文件夹',
      properties:['openDirectory','createDirectory']
    })
    if (choice.canceled || !choice.filePaths.length) return null
    const base = choice.filePaths[0]
    const dest = path.basename(base)===labels[kind]?base:path.join(base,labels[kind])
    selected.set(kind,dest)
    return dest
  })
  handle('locationOpen',async kind=>{
    if (!keys.includes(kind)) throw Error('未知的存储类型。')
    const result = await shell.openPath(kind==='cache'?cache:paths[kind])
    if (result) throw Error('目录不可用，请确认磁盘已连接。')
  })
  handle('locationClearCache',async()=>{
    await session.defaultSession.clearCache()
    return status()
  })
  handle('locationRecover',async()=>{
    if (!configError) {
      // If the disk has simply been reattached, let the renderer reload now.
      try { if (active.load()) return true } catch {}
    }
    const result=await dialog.showOpenDialog(win(),{
      title:'选择存有 library.json 的原书架文件夹',
      properties:['openDirectory']
    })
    if (result.canceled||!result.filePaths.length) return false
    const dir = path.resolve(result.filePaths[0])
    readValid(primary(dir))
    const next = {...paths,library:dir}
    validate(next)
    checkCloudFolder(cloudFolder(),next)
    ensureWritable(dir)
    if (!same(dir,defaults.library)) {
      const file=marker(dir)
      if (stat(file)) {
        if (!stat(file).isFile()) throw Error('目录标识异常。')
        const token=fs.readFileSync(file,'utf8')
        if (!/^zheye\/1\/[a-f0-9-]{36}\/library$/i.test(token)) throw Error('该目录不属于折页行舟书架。')
        if (configError) id=token.split('/')[2]
        checkMarker(dir,id,'library')
      } else fs.writeFileSync(file,stamp(id,'library'),{flag:'wx',flush:true,mode:0o600})
    }
    commit(next)
    return true
  })
  return {store:()=>active,paths:()=>({...paths}),checkCloudFolder}
}

module.exports={createLocations}
