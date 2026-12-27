const {contextBridge,ipcRenderer:ipc}=require('electron')
const methods = [
  'lanAdapters','lanStart','lanStatus','lanApprove','lanTake','lanStop',
  'manuscriptCheck',
  'aiStatus','aiSave','aiSelect','aiRemove','aiModels','aiCheck',
  'locationStatus','locationPick','locationApply','locationOpen','locationClearCache','locationRecover',
  'cloudStatus','cloudPick','cloudTest','cloudEnable','cloudSync','cloudCancel','cloudPause','cloudForget','cloudPreview',
  'boot','save','backups','restore','openData','importText','exportBook','exportNotes','importNotes','saveProject','readProject','key','testKey','ask','cancel','platform','windowOp']
const api = Object.fromEntries(methods.map(name=>[name, async (...args)=>{
  const result=await ipc.invoke(name,...args)
  if(!result.ok) throw new Error(result.error)
  return result.data
}]))
api.flush = (data)=>ipc.sendSync('flush',data)
for(const evt of ['delta','maximize','cloudUpdate','lanUpdate']){
  api[evt]=handler=>{
    const fn=(_,value)=>handler(value)
    ipc.on(evt,fn)
    return ()=>ipc.removeListener(evt,fn)
  }
}
contextBridge.exposeInMainWorld('zheye',api)
