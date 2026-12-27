'use strict'
const { randomBytes,createHash,createCipheriv,createDecipheriv,scrypt }=require('node:crypto')
const { promisify }=require('node:util')
const { gzip,gunzip }=require('node:zlib')
const {serializeBook,readBook,projectData}=require('./project.cjs')
const pack=promisify(gzip),unpack=promisify(gunzip),derive=promisify(scrypt)
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const bookKey=book=>sha('zheye-book/'+book.id).slice(0,24)
const id=()=>randomBytes(16).toString('hex')
const MAGIC=Buffer.from('ZHEYE-CLOUD/1\n')
const namePattern=/^mj-([a-f0-9]{24})-([0-9]{13})-([a-f0-9]{32})-(0|[a-f0-9]{32})-(0|[a-f0-9]{32})-([ep])\.mjsave$/
function describe(name){
  const m=namePattern.exec(name)
  if(!m)return null
  return {name,key:m[1],time:Number(m[2]),id:m[3],parents:m.slice(4,6).filter(x=>x!=='0'),encrypted:m[6]==='e'}
}
function versionName(key,parents,encrypted){
  return ['mj',key,Date.now(),id(),parents[0]||0,parents[1]||0,encrypted?'e':'p'].join('-')+'.mjsave'
}
// Focus, cursor position, clock updates and a running timer are device-local.
function fingerprint(book){
  const {active,updated,pin,volumes,...rest}=projectData(book)
  const value={...rest,volumes:volumes.map(v=>({...v,chapters:v.chapters.map(({cursor,...chapter})=>chapter)}))}
  return sha(JSON.stringify(value,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)
    ?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x))
}
function groupVersions(names){
  const groups=new Map()
  for(const name of new Set(names)){
    const v=describe(name)
    if(!v)continue
    if(!groups.has(v.key))groups.set(v.key,[])
    groups.get(v.key).push(v)
  }
  const output=new Map()
  for(const [key,items] of groups){
    items.sort((a,b)=>b.time-a.time||b.id.localeCompare(a.id))
    const parents=new Set(items.flatMap(x=>x.parents))
    const heads=items.filter(x=>!parents.has(x.id))
    if(!heads.length)throw Error('云端历史异常，停止自动同步。')
    output.set(key,{items,heads})
  }
  return output
}
const makeKey=(secret,salt)=>derive(secret,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024})
async function encode(book,name,secret){
  const v=describe(name)
  if(!v||v.key!==bookKey(book)||v.encrypted!==!!secret)throw Error('云存档标识错误。')
  const payload=await pack(serializeBook(book))
  if(!secret)return Buffer.concat([MAGIC,payload])
  const salt=randomBytes(16),iv=randomBytes(12)
  const key=await makeKey(secret,salt)
  try{
    const cipher=createCipheriv('aes-256-gcm',key,iv)
    cipher.setAAD(Buffer.from(name))
    const data=Buffer.concat([cipher.update(payload),cipher.final()])
    return Buffer.concat([MAGIC,salt,iv,cipher.getAuthTag(),data])
  }finally{key.fill(0)}
}
async function decode(bytes,name,secret){
  const v=describe(name)
  if(!v||!Buffer.isBuffer(bytes)||!bytes.subarray(0,MAGIC.length).equals(MAGIC))throw Error('无法识别此云存档。')
  if(v.encrypted!==!!secret)throw Error('云目录的加密设置不一致。请匹配原设置，或使用新的子目录。')
  let data=bytes.subarray(MAGIC.length)
  if(v.encrypted){
    if(data.length<45)throw Error('云存档内容不完整。')
    const key=await makeKey(secret,data.subarray(0,16))
    try{
      const cipher=createDecipheriv('aes-256-gcm',key,data.subarray(16,28))
      cipher.setAAD(Buffer.from(name));cipher.setAuthTag(data.subarray(28,44))
      data=Buffer.concat([cipher.update(data.subarray(44)),cipher.final()])
    }catch{throw Error('无法解密云存档。请检查同步口令是否一致，或尝试其他历史版本。')}
    finally{key.fill(0)}
  }
  let raw
  try{raw=await unpack(data,{maxOutputLength:128*1024*1024})}
  catch{throw Error('云存档不完整或过大，无法读取。')}
  const book=readBook(raw)
  if(bookKey(book)!==v.key)throw Error('云端作品编号不符，已停止。')
  return book
}
module.exports={bookKey,fingerprint,describe,versionName,groupVersions,encode,decode}
