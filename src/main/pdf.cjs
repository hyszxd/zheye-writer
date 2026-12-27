const path=require('node:path')
// Text-only rendering via DOM textContent. No HTML from the manuscript is interpreted.
async function makePdf(book){
  const {BrowserWindow}=require('electron')
  const print=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false,spellcheck:false}})
  print.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  try{
    await print.loadFile(path.join(__dirname,'../../assets/print.html'))
    function layout({title,author,volumes}){
      document.title=title
      const add=(p,tag,t='')=>{
        const node=document.createElement(tag)
        node.textContent=t
        p.append(node)
        return node
      }
      const header=add(document.body,'header')
      add(header,'h1',title)
      if(author)add(header,'div',author+' 著')
      for(const v of volumes)for(const c of v.chapters){
        const section=add(document.body,'section')
        if(volumes.length>1||v.title!=='正文')add(section,'h3',v.title)
        add(section,'h2',c.title)
        const article=add(section,'article')
        for(const s of c.text.split(/\r?\n/)){
          if(!s.trim())continue
          const p=add(article,'p',s)
          if(/^\s/.test(s))p.className='spaced'
        }
      }
      document.body.getBoundingClientRect()
      return document.fonts.ready.then(()=>true)
    }
    await print.webContents.executeJavaScript('('+layout.toString()+')('+JSON.stringify(book)+')')
    return await print.webContents.printToPDF({printBackground:true,pageSize:'A4',preferCSSPageSize:true,generateDocumentOutline:true})
  }finally{print.destroy()}
}
module.exports={makePdf}
