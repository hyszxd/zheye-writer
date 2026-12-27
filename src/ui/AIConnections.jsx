import React,{useEffect,useRef,useState} from 'react'
import {Cable,Check,ChevronDown,CircleAlert,LoaderCircle,Plus,ShieldCheck,Trash2} from 'lucide-react'
import {useApp,Select} from './shared'
import './ai-connections.css'

const api=window.zheye
const draftId='new-connection'
const defaultValues={name:'',base:'',key:'',clearKey:false,model:'',models:[],temperature:'',topP:'',maxTokens:'',tokenField:'max_tokens',stream:true}
function SendStatus({message,error}){
  return message?<div role="status" className={'mj-pref-status'+(error?' mj-pref-error':'')}>
    {error?<CircleAlert size={15}/>:<Check size={15}/>}{message}
  </div>:null
}

export function Connections({builtin}){
  const {connections,activeConnection,refreshAI,toast}=useApp()
  const [selected,select]=useState(activeConnection)
  const [switching,setSwitching]=useState(false)
  const current=connections.find(c=>c.id===selected)
  const active=connections.find(c=>c.id===activeConnection)
  const custom=selected!=='deepseek'
  async function activate(){
    setSwitching(true)
    try{
      await api.aiSelect(selected)
      await refreshAI()
      toast('当前连接 · '+current.name)
    }catch(e){toast(e.message)}
    finally{setSwitching(false)}
  }
  return <div className="ai-connections">
    <div className="ai-select-row">
      <Cable size={17}/><span>连接配置</span>
      <Select aria-label="连接配置" disabled={switching} value={selected} onChange={select}
        options={[...connections.map(c=>[c.id,c.name+(c.id===activeConnection?' · 使用中':'')]),...(selected===draftId?[[draftId,'新建 OpenAI 兼容接口']]:[])]}/>
      {current&&selected!==activeConnection&&<button type="button" className="btn primary" onClick={activate} disabled={switching}>切换使用</button>}
      <button type="button" className="btn" disabled={selected===draftId||switching} onClick={()=>select(draftId)}><Plus size={15}/>新建连接</button>
    </div>
    {connections[0]?.warning&&<SendStatus error message={connections[0].warning}/>}
    {selected!==activeConnection&&<div className="ai-selection-hint">当前仍使用 {active?.name}。切换后，下一次写作请求将交给新连接。</div>}
    {custom?<ConnectionForm key={selected} profile={current} select={select}/>:builtin}
  </div>
}

function ConnectionForm({profile,select}){
  const {refreshAI,toast}=useApp()
  const [form,update]=useState(()=>({...defaultValues,...profile,key:'',clearKey:false}))
  const [busy,setBusy]=useState('')
  const [status,show]=useState(null)
  const [removing,remove]=useState(false)
  const mounted=useRef(true)
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[])
  const changed=!!profile&&form.base.trim()!==profile.base
  const canKeep=!!profile?.hasKey&&!changed
  const http=/^http:\/\//i.test(form.base.trim())
  const keep=canKeep&&!form.clearKey
  const wrongEndpoint=profile?.hasKey&&changed&&!form.key.trim()&&!form.clearKey
  function change(patch){
    remove(false)
    show(null)
    update(old=>({...old,...patch}))
  }
  const data=k=>({value:form[k]??'',onChange:e=>change({[k]:e.target.value})})
  const canLoad=!!form.base.trim()&&!wrongEndpoint
  const canTest=canLoad&&form.model.trim()
  async function action(name){
    if(busy)return
    setBusy(name);show(null)
    try{
      if(name==='models'){
        const list=await api.aiModels(form)
        if(!mounted.current)return
        update(old=>({...old,models:list,model:list.includes(old.model)?old.model:list[0]}))
        show({message:'已读取 '+list.length+' 个模型。可在列表中选择，也可手填模型 ID。'})
      }else if(name==='check'){
        await api.aiCheck(form)
        show({message:'测试成功，已收到模型回复。'})
      }else{
        const info=await (name==='remove'?api.aiRemove(profile.id):api.aiSave(form))
        await refreshAI()
        if(!mounted.current)return
        const message=name==='remove'?'已删除连接':'已在本机加密保存并切换到 '+form.name.trim()
        if(name==='save')update({...defaultValues,...info.connections.find(c=>c.id===info.activeConnection),key:'',clearKey:false})
        select(info.activeConnection)
        toast(message)
        show({message})
      }
    }catch(e){show({error:true,message:e.message})}
    finally{setBusy('')}
  }
  return <form className="ai-form" onSubmit={e=>{e.preventDefault();if(canTest&&form.name.trim()&&!removing)action('save')}}>
    <fieldset disabled={!!busy}>
      <div className="ai-form-grid">
        <label>连接名称<input className="field" {...data('name')} placeholder="例如 本机模型" maxLength={52} autoFocus={!profile}/></label>
        <label>API 地址 · OpenAI 兼容
          <input className="field" autoComplete="off" value={form.base} type="url" maxLength={2048}
            onChange={e=>change({base:e.target.value,key:'',clearKey:false,models:[],model:''})} placeholder="https://example.com/v1"/>
        </label>
      </div>
      <p className="ai-form-hint">可填基础地址或以 /chat/completions 结尾的完整地址。修改地址后需重新指定密钥和模型。</p>
      {http&&<p className="ai-form-warning">HTTP 没有传输加密，仅限可信的本机或局域网 IP 地址。</p>}
      <div className="ai-secret">
        <label htmlFor="ai-profile-key">API Key</label>
        <label><input type="checkbox" checked={form.clearKey} onChange={e=>change({clearKey:e.target.checked,key:''})}/>此接口免密</label>
      </div>
      <input className="field" id="ai-profile-key" type="password" autoComplete="off" spellCheck={false} maxLength={4096}
        disabled={form.clearKey} {...data('key')} placeholder={form.clearKey?'保存后不使用密钥':keep?'留空沿用此连接的密钥，粘贴新密钥可更换':wrongEndpoint?'地址已更改，请填写新密钥或勾选免密':'接口不要求密钥时可以留空'}/>
      <div className="ai-form-model">
        <label>模型 ID<input className="field" spellCheck={false} {...data('model')} maxLength={256} placeholder="手填模型 ID 或拉取列表"/></label>
        {form.models.length>0&&<Select aria-label="模型列表" options={[[form.model,form.model||'请选择模型'],...form.models.filter(m=>m!==form.model).map(m=>[m,m])]} value={form.model} onChange={model=>change({model})}/>}
        <button className="btn" type="button" disabled={!canLoad} onClick={()=>action('models')}>{busy==='models'?'读取中…':'拉取模型'}</button>
      </div>
      <div className="ai-controls">
        <label><input type="checkbox" checked={form.stream} onChange={e=>change({stream:e.target.checked})}/>流式回复</label>
        <details>
          <summary>生成参数 <ChevronDown size={14}/></summary>
          <div className="ai-params">
            <label>温度<input className="field" type="number" min={0} max={2} step="any" placeholder="0–2" {...data('temperature')}/></label>
            <label>Top P<input className="field" type="number" min={0} max={1} step="any" placeholder="0–1" {...data('topP')}/></label>
            <label>输出上限<input className="field" type="number" min={1} max={1048576} placeholder="Token" {...data('maxTokens')}/></label>
            <div><span>上限参数名</span><Select aria-label="上限参数名" value={form.tokenField} options={[['max_tokens','max_tokens'],['max_completion_tokens','max_completion_tokens']]} onChange={tokenField=>change({tokenField})}/></div>
          </div>
          <p className="ai-form-hint">参数留空时由提供方决定。若接口不接受某个参数，可清空后重试。</p>
        </details>
      </div>
      <div className="mj-pref-actions">
        {removing?<><span>删除「{profile.name}」和对应密钥？</span>
          <button className="btn" type="button" onClick={()=>remove(false)}>取消</button>
          <button className="btn danger" type="button" onClick={()=>action('remove')}>确认删除</button>
        </>:<>
          <button className="btn primary" type="submit" disabled={!canTest||!form.name.trim()}>保存并使用</button>
          <button className="btn" type="button" onClick={()=>action('check')} disabled={!canTest}>{busy==='check'?<><LoaderCircle size={14} className="spin"/>测试中…</>:'发送测试消息'}</button>
          {profile&&<button className="mj-pref-link mj-pref-remove" type="button" onClick={()=>remove(true)}><Trash2 size={14}/>删除连接</button>}
        </>}
      </div>
    </fieldset>
    {status&&<SendStatus {...status}/>}
    <div className="mj-pref-note">
      <ShieldCheck size={17}/><span>密钥仅交给你指定的接口。拉取模型只查询列表。测试会发送「请只回复 OK。」并可能计费，不含书稿。请确认地址可信再发送。</span>
    </div>
  </form>
}
