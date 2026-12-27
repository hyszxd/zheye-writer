const fs = require('node:fs')
const path = require('node:path')
const {Resvg}=require('@resvg/resvg-js')
const pngToIco=require('png-to-ico')
const packager=require('@electron/packager')
async function build(){
  const png = new Resvg(fs.readFileSync('assets/logo.svg')).render().asPng()
  fs.writeFileSync('assets/logo.png',png)
  fs.writeFileSync('assets/logo.ico',await pngToIco('assets/logo.png'))
  const result=await packager({
    dir:process.cwd(),name:'折页行舟', executableName:'折页行舟',icon:path.resolve('assets/logo.ico'),
    platform:'win32',arch:'x64',out:'out',overwrite:true,asar:true, prune:true,
    electronVersion:require('electron/package.json').version,
    ignore:[/^\/node_modules\/(?:qrcode\/node_modules\/)?pngjs\/(?:browser\.js|coverage)(?:\/|$)/,/^\/(?:android|src\/ui|scripts|tests|\.check|\.git|out|发行版|预览)(?:\/|$)/,/^\/(?:vite.config.mjs|index.html|package-lock.json|.*\.md|.*\.zip|.*\.txt)$/],
    win32metadata:{ProductName:'折页行舟',FileDescription:'折页行舟 · 小说创作',CompanyName:'Zheye'}
  })
  fs.copyFileSync('使用说明.txt',path.join(result[0],'使用说明.txt'))
  // LICENSE in the Windows distribution belongs to Electron.
  fs.copyFileSync('LICENSE',path.join(result[0],'COPYING.txt'))
  fs.copyFileSync('THIRD_PARTY_NOTICES.txt',path.join(result[0],'THIRD_PARTY_NOTICES.txt'))
  console.log(result)
}
build().catch(e=>{ console.error(e); process.exitCode=1 })
