import React from 'react'

// Paper folds and distant ridgelines, kept as vectors for high-DPI displays.
export function Crane(){
  return <svg className="crane" aria-hidden="true" viewBox="0 0 308 166" fill="none">
    <defs>
      <radialGradient id="wash"><stop stopColor="#74bba2" stopOpacity=".19"/><stop offset="1" stopColor="#afd8bc" stopOpacity="0"/></radialGradient>
      <linearGradient id="wing" x1=".4" y1="1" x2=".62" y2=".2"><stop stopColor="#629f8e"/><stop offset="1" stopColor="#addbcb"/></linearGradient>
      <linearGradient id="wing2" x1=".3" y1=".1" x2=".8" y2=".85"><stop stopColor="#70bbac"/><stop offset="1" stopColor="#258170"/></linearGradient>
      <linearGradient id="sun" x2=".2" y2="1"><stop stopColor="#f7b373"/><stop offset="1" stopColor="#f7d5a4" stopOpacity=".32"/></linearGradient>
    </defs>
    <ellipse cx="158" cy="89" rx="154" ry="85" fill="url(#wash)"/>
    <circle cx="198" cy="66" r="32" fill="url(#sun)"/>
    <g stroke="var(--bg)" strokeWidth="2" strokeLinecap="round" opacity=".85"><path d="M221 58h26M214 62h30M219 66h14M171 48h15M151 51h32"/></g>
    <path d="M35 116c8 14 62 3 65-15 2-15-31-.5-14 12 21 16 42 3 59-4" stroke="#7ead9e" strokeWidth="1" strokeDasharray="3 4" strokeLinecap="round"/>
    <path d="m53 50 79 38 39 12-30 7Z" fill="#75b8a7"/>
    <path d="m53 50 88 57-23-6Z" fill="#2f796b"/>
    <path d="m93 22 86 69-24 9-28-10Z" fill="url(#wing)"/>
    <path d="m94 23 55 71-22-4Z" fill="#8bc4b1"/>
    <path d="m155 98 53-27 20 8-19-2-39 36Z" fill="#3c9384"/>
    <path d="m173 96 35-25 2 6-40 36Z" fill="#6eb9a6"/>
    <path d="m208 71 20 8-18-2Z" fill="#266959"/>
    <path d="m116 93 39-12 19 14-3 18-33 1Z" fill="#327e6b"/>
    <path d="m116 93 55 20-33 1Z" fill="#205f56"/>
    <path d="M115 93 183 56l-27 40-3 26Z" fill="url(#wing2)"/>
    <path d="M115 93 183 56l-36 44Z" fill="#a7d9c8"/>
    <path d="m153 122-6-22 36-44Z" fill="#509f8f"/>
    <path d="M86 137h47m-33 4h67m9-4h38m-60-4h45" stroke="#8cb7aa" strokeLinecap="round" opacity=".5"/>
    <path d="M243 100q8-4 12-1 3-6 10-6M248 109q5-3 8-1 1-4 6-4M70 81q5 0 8 4 3-2 7-1" stroke="#609a8c" strokeWidth="1.2" strokeLinecap="round"/>
    <path d="m75 37 1.3 5L81 43l-4.7 1.4L75 49l-1.5-4.6L69 43l4.5-1ZM235 31l1.5 6L242 39l-5.5 1.7L235 47l-1.7-6.3L228 39l5.3-2Z" fill="#e8b573"/>
  </svg>
}
function hill(seq,seed){
  let d='M-2 80 '
  const random=()=>{seed=(seed*16807)%2147483647;return seed/2147483647}
  for(let x=-2;x<=252;x++){
    const t=(x+2)*(seq.length-1)/255,i=Math.floor(t),f=t-i
    const y=seq[i]*(1-f)+seq[i+1]*f+Math.sin(x*.35)*1.1+Math.sin(x*.08)*2.1+random()*2
    d+='L'+x+' '+y.toFixed(1)+' '
  }
  return d+'V80Z'
}
const layers=[[31,39,37,53,46,54,41,36,22,31,14,23,17],[41,32,43,42,57,49,45,31,33,40,36,25,32],[29,34,39,52,48,51,60,55,51,43,43,27,16],[48,44,53,58,54,61,66,60,52,50,40,43,28],[52,57,67,70,73,70,64,63,60,55,42,37,35]].map((p,i)=>hill(p,134+i))
export function Landscape(){
  return <svg className="landscape" viewBox="0 0 250 77" preserveAspectRatio="none" aria-hidden="true">
    <defs>{layers.map((d,i)=><linearGradient id={'ridge'+i} key={i} x2=".09" y2="1">
      <stop stopColor={['#bbd7c7','#b1cec0','#7fb4a5','#548c7f','#2e7267'][i]}/>
      <stop offset="1" stopColor={['#f0f2df','#dce8db','#c6e1d6','#95c5b6','#699d91'][i]}/>
    </linearGradient>)}</defs>
    <circle cx="173" cy="29" r="13" fill="#f3bd85" opacity=".85"/>
    {layers.map((d,i)=><path d={d} key={d} fill={'url(#ridge'+i+')'} opacity=".9"/>)}
    <g fill="none" stroke="#427569" strokeLinecap="round"><path d="M52 23q6 0 9 4 3-6 9-6m6 8q4 0 6 3 2-4 6-4m-22-11q4-1 6 1 2-4 6-4"/></g>
    <path d="M40 61h54m-26 3h48m8-4h16M80 68h61M166 53h34M148 56h30" stroke="#f4faf2" opacity=".55" strokeLinecap="round"/>
  </svg>
}
