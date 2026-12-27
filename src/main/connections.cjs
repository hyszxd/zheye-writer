'use strict'

const fs = require('node:fs')
const path = require('node:path')
const {randomUUID} = require('node:crypto')
const deepseek = require('./deepseek.cjs')

const builtin = 'deepseek'
const local = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)$/
function endpoint(input) {
  const value = typeof input === 'string' ? input.trim() : ''
  if (!/^https?:\/\/[^/]/i.test(value) || value.length > 2048 || /[\s\\?#]/.test(value)) {
    throw Error('请填写 API 基础地址，如 https://example.com/v1。不要附加密钥、查询参数或片段。')
  }
  let url
  try { url = new URL(value) } catch { throw Error('API 地址有误，请检查协议、域名和端口。') }
  if (url.username || url.password || !url.hostname) throw Error('请将凭据放在密钥栏，不能写在 API 地址中。')
  if (url.protocol !== 'https:' && !local.test(url.hostname)) {
    throw Error('公网接口请使用 HTTPS。HTTP 仅支持本机和局域网 IP 地址。')
  }
  return url.origin + url.pathname.replace(/\/+$/, '').replace(/\/(?:chat\/completions|models)$/i, '').replace(/\/+$/, '')
}
function scalar(input, label, lo, hi, integer = false) {
  if (input == null || (typeof input === 'string' && !input.trim())) return undefined
  const n = Number(input)
  if (!Number.isFinite(n) || n < lo || n > hi || (integer && !Number.isInteger(n))) {
    throw Error(label + '须在 ' + lo + ' 到 ' + hi + ' 之间' + (integer ? '，并使用整数。' : '。'))
  }
  return n
}
function validModel(s) {
  return typeof s === 'string' && !!s.trim() && s.length <= 256 && !/[\u0000-\u001f\u007f]/.test(s)
}
function cleanModels(values, key) {
  if (!Array.isArray(values)) return []
  return [...new Set(values.filter(validModel).map(v => v.trim()).filter(v => !key || !v.includes(key)))].slice(0, 2048)
}
function parseProfile(raw, existing, operation) {
  const base = endpoint(raw?.base)
  const name = typeof raw.name === 'string' ? raw.name.trim() : ''
  if (operation === 'save' && (!name || name.length > 52)) throw Error('请填写连接名称，最多 52 个字。')
  if (raw.id && !existing) throw Error('连接已删除，请重新打开设置。')
  const same = existing?.base === base
  // A retained credential is scoped to a normalized API path, not just a hostname.
  if (existing?.key && !same && !raw.clearKey && !raw.key?.trim()) {
    throw Error('连接地址已变化，请重新填写密钥或明确选择免密。')
  }
  const key = raw.clearKey ? '' : (raw.key?.trim() || (same ? existing.key : ''))
  if (key && !/^[!-~]{1,4096}$/.test(key)) throw Error('密钥格式异常，请去掉空格和换行。')
  if (key.length>=8 && base.includes(key)) throw Error('API 地址中请勿包含密钥。')
  const model = typeof raw.model === 'string' ? raw.model.trim() : ''
  if (operation !== 'models' && !validModel(model)) throw Error('请先填写或选择模型 ID。')
  if (key && (model.includes(key) || name.includes(key))) throw Error('名称或模型 ID 不能包含密钥。')
  const models = cleanModels([model, ...(Array.isArray(raw.models) ? raw.models : same ? existing.models : [])], key)
  return {
    id: existing?.id || randomUUID(), name, base, key, model, models, stream: raw.stream !== false,
    temperature: scalar(raw.temperature, '温度', 0, 2),
    topP: scalar(raw.topP, 'Top P', 0, 1),
    maxTokens: scalar(raw.maxTokens, '输出上限', 1, 1048576, true),
    tokenField: raw.tokenField === 'max_completion_tokens' ? 'max_completion_tokens' : 'max_tokens',
  }
}
function createConnections({dir, safeStorage, handle}) {
  const deepFile = path.join(dir, 'deepseek.bin')
  const profilesFile = path.join(dir, 'connections.bin')
  let db = {active:builtin, profiles:[]}
  let issue = ''
  if (fs.existsSync(profilesFile)) {
    try {
      const data = JSON.parse(safeStorage.decryptString(fs.readFileSync(profilesFile)))
      if (data?.version !== 1 || !Array.isArray(data.profiles) || data.profiles.some(c=>
        !c?.id || c.id===builtin || !validModel(c.model) || !Array.isArray(c.models) ||
        !c.models.includes(c.model) || endpoint(c.base)!==c.base)) throw Error()
      db = {profiles:data.profiles, active:data.profiles.some(p=>p.id===data.active)?data.active:builtin}
    } catch {
      // A corrupt API profile must never prevent the writer opening their local shelf.
      issue = '原有自定义连接无法解密，已切回内置服务。另存新连接时会保留原配置文件供恢复。'
    }
  }
  function encryptedWrite(file, text, preserveOld = false) {
    if (!safeStorage.isEncryptionAvailable()) throw Error('当前没有可用的 Windows 加密服务，未保存连接。')
    const tmp = file + '.' + randomUUID() + '.tmp'
    try {
      fs.writeFileSync(tmp, safeStorage.encryptString(text), {flag:'wx',flush:true})
      if (preserveOld) fs.copyFileSync(file,file+'.'+Date.now()+'.bak',fs.constants.COPYFILE_EXCL)
      fs.renameSync(tmp,file)
    } catch {
      try { fs.unlinkSync(tmp) } catch {}
      throw Error('本机加密保存失败，请检查磁盘空间或写入权限。')
    }
  }
  function persist(active,profiles) {
    encryptedWrite(profilesFile, JSON.stringify({version:1,active,profiles}), !!issue)
    db={active,profiles}
    issue=''
    return boot()
  }
  function readDeep() {
    if(!fs.existsSync(deepFile))return ''
    try{return safeStorage.decryptString(fs.readFileSync(deepFile))}
    catch{throw Error('无法解密本地密钥，请重新保存 API Key。')}
  }
  function boot(){
    const item=db.profiles.find(p=>p.id===db.active)
    const built={id:builtin,name:'DeepSeek',base:'https://api.deepseek.com',hasKey:fs.existsSync(deepFile),models:deepseek.MODELS,warning:issue}
    const connections=[built,...db.profiles.map(({key,...profile})=>({...profile,hasKey:!!key}))]
    return {connections,activeConnection:db.active,hasKey:item?true:built.hasKey,models:item?item.models:built.models}
  }
  function draft(raw,operation){
    return parseProfile(raw,db.profiles.find(p=>p.id===raw?.id),operation)
  }
  handle('aiStatus',boot)
  handle('key',key=>{
    if(key===null){fs.rmSync(deepFile,{force:true});return false}
    if(typeof key!=='string'||!/^[!-~]{8,512}$/.test(key.trim()))throw Error('请粘贴完整的 DeepSeek API Key。')
    encryptedWrite(deepFile,key.trim())
    return true
  })
  handle('testKey',key=>deepseek.checkKey({key:key?.trim()||readDeep()}))
  handle('aiSave',raw=>{
    const profile=draft(raw,'save')
    if(db.profiles.some(c=>c.id!==profile.id&&c.name===profile.name)||profile.name==='DeepSeek') throw Error('此名称已存在，请换个更容易区分的连接名称。')
    const profiles=db.profiles.some(c=>c.id===profile.id)?db.profiles.map(c=>c.id===profile.id?profile:c):[...db.profiles,profile]
    return persist(profile.id,profiles)
  })
  handle('aiSelect',(id,model)=>{
    if(id===builtin) return db.active===builtin?boot():persist(builtin,db.profiles)
    const profile=db.profiles.find(p=>p.id===id)
    if(!profile)throw Error('找不到此连接，请重新打开设置。')
    if(model!==undefined&&!profile.models.includes(model))throw Error('请在连接设置中填写或选择模型。')
    return persist(id,db.profiles.map(p=>p.id===id&&model?{...p,model}:p))
  })
  handle('aiRemove',id=>{
    if(!db.profiles.some(p=>p.id===id))throw Error('找不到此自定义连接。')
    return persist(id===db.active?builtin:db.active,db.profiles.filter(c=>c.id!==id))
  })
  handle('aiModels',async raw=>{
    const profile=draft(raw,'models')
    const ids=cleanModels(await deepseek.compatibleModels(profile),profile.key)
    if(!ids.length)throw Error('未返回可用模型，请手动填写模型 ID。')
    return ids
  })
  handle('aiCheck',async raw=>{
    // Always use an innocuous, locally constructed probe. No prompt or manuscript from UI.
    const profile=draft(raw,'check')
    await deepseek.compatibleGenerate({profile,probe:true,messages:[{role:'user',content:'请只回复 OK。'}]})
    return true
  })
  async function generate({connectionId,model,messages,thinking,signal,onDelta}) {
    if(connectionId!==undefined && connectionId!==db.active)throw Error('连接已切换，请核对当前服务后重试。')
    if(db.active===builtin)return deepseek.generate({key:readDeep(),model,messages,thinking,signal,onDelta})
    const profile=db.profiles.find(p=>p.id===db.active)
    if(!profile||profile.model!==model||profile.id!==connectionId)throw Error('模型或连接已切换，请核对发送目标。')
    return deepseek.compatibleGenerate({profile,messages,signal,onDelta})
  }
  return {boot,generate}
}
module.exports={createConnections,endpoint}
