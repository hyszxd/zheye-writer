const {test}=require('node:test')
const assert=require('node:assert/strict')
const {encodeNotes,parseNotes}=require('../src/main/exchange.cjs')
const notes=[{kind:'人物',title:'周先生',text:'“暗号”\n## 样本\n, "第二行"\n',aliases:['周一','老周'],plant:'',due:'',payoff:''},{kind:'伏笔',title:'车票',text:'=买过两张',aliases:[],plant:'第一章',due:'第三章',payoff:''}]
for(const format of ['csv','md'])test('notes roundtrip '+format,()=>{
 const raw=encodeNotes(notes,format).toString()
 if(format==='csv')assert.ok(raw.includes("'=买过"))
 assert.deepEqual(parseNotes(raw,format),notes)
})
test('custom csv columns',()=>{
 assert.equal(parseNotes('姓名,年龄,性格\n小周,18,温和','csv')[0].text,'年龄 · 18\n性格 · 温和')
})
