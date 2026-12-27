'use strict'

const { createHash } = require('node:crypto')
const HEADER = 'ZHEYE-BOOK/1\n'
const LIMIT = 128 * 1024 * 1024
const {validate,BOOK,EXTRA,check,plain,own}=require('../shared/book-schema.cjs')
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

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
