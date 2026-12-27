const {test}=require('node:test')
const assert=require('node:assert/strict')
const {transportBook,transferDiff,receiveBook}=require('../src/ui/local-book.mjs')
const {serializeBook,readBook}=require('../src/main/project.cjs')
function book(){return {id:'a',title:'校样',author:'',active:'one',volumes:[{id:'vol',title:'正文',chapters:[{id:'one',title:'一',text:'原文'},{id:'two',title:'二',text:'电脑稿'}]}],outline:'',notes:[],updated:10,daily:{}}}
test('同名异书保持两份，接收方不根据时间覆盖',()=>{
  const b=book(),x=book();x.id='other';const s={books:[b]}
  receiveBook(s,x,'new');assert.equal(s.books.length,2)
  assert.throws(()=>receiveBook(s,b,'new'))
  receiveBook(s,b,'copy');assert.equal(new Set(s.books.map(b=>b.id)).size,3)
})
test('跨端按章和批注合并，不删除本机章节，原稿另存',()=>{
  const b=book(),x=book(),s={books:[b]}
  x.volumes[0].chapters[0].text='手机修订'
  x.volumes[0].chapters.pop()
  x.marks=[{id:'mark',time:5,kind:'书签',text:'提醒',at:0,quote:'手机',chapterId:'one',done:false}]
  x.notes=[{id:'note',title:'线索',text:'未必',kind:'伏笔'}]
  const before=JSON.stringify(s),rows=transferDiff(b,x)
  assert.equal(JSON.stringify(s),before)
  assert.equal(rows.find(r=>r.key==='c:two').available,false)
  const out=receiveBook(s,x,'merge',new Set(['c:one','marks:mark']))
  assert.equal(s.books.length,2)
  assert.equal(s.books[1].volumes[0].chapters[0].text,'原文')
  assert.equal(out.marks[0].chapterId,'one')
  assert.equal(out.notes.length,0)
  assert.deepEqual(readBook(serializeBook(out)).volumes[0].chapters.map(c=>c.text),['手机修订','电脑稿'])
})
test('只取单书字段，排除设备设置、API 凭据和回收站',()=>{
 const b=book()
 assert.deepEqual(transportBook({...b,password:'private',prefs:{key:'local'},trash:[{}]}),b)
 assert.throws(()=>transportBook({...b,volumes:[]}))
})
