const {chromium}=require('playwright');const fs=require('fs');
const P='html body #homeView nav.g-nav';
const H=(fill,extra='')=>`url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='136' height='46' viewBox='0 0 136 46'%3E${extra}%3Cpath d='M0 45.5C26 45.5 31 1 68 1s42 44.5 68 44.5V46H0z' fill='${fill}'/%3E%3C/svg%3E")`;
const base=(o)=>`@media (max-width:899.98px){
${P}::before{background:${o.bg};border:${o.border||'1px solid rgba(255,255,255,.06)'};box-shadow:${o.shadow||'0 12px 30px rgba(17,24,39,.28),0 3px 8px rgba(17,24,39,.14)'};${o.extra||''}}
${P}::after{background:${o.hump} no-repeat;filter:${o.hf||'drop-shadow(0 -3px 6px rgba(17,24,39,.10))'};${o.hextra||''}}
${P} a{color:${o.ink}}
${P} a[aria-current=page]{color:${o.act}}
${P} a[aria-current=page] svg{background:${o.actBg}}
${P} .tab-n{box-shadow:0 0 0 2px ${o.ring}}
${P} .g-add{box-shadow:0 0 0 3px ${o.ring},0 6px 16px rgba(184,51,106,.45);${o.add||''}}
${o.more||''}
}`;
const V={
 navy:{t:'① 濃紺のグラデーション',s:'今の濃い帯に、上から光が当たったような立体感',css:base({bg:'linear-gradient(180deg,#2A3350 0%,#151B2E 100%)',hump:H('%232A3350'),ink:'rgba(255,255,255,.66)',act:'#fff',actBg:'#2156D9',ring:'#232B45',
   extra:'box-shadow:inset 0 1px 0 rgba(255,255,255,.10),0 12px 30px rgba(17,24,39,.30),0 3px 8px rgba(17,24,39,.14)'})},
 glass:{t:'② 暗いすりガラス',s:'後ろの画面がうっすら透ける。iPhoneらしい見え方',css:base({bg:'rgba(22,24,32,.72)',hump:H('rgba(22,24,32,.72)'),ink:'rgba(255,255,255,.72)',act:'#fff',actBg:'rgba(255,255,255,.20)',ring:'#2A2C35',
   extra:'-webkit-backdrop-filter:saturate(180%) blur(22px);backdrop-filter:saturate(180%) blur(22px)'})},
 edge:{t:'③ 白の帯＋会社の色のふち',s:'白のまま、青から赤へ変わるふちで囲む',css:base({bg:'linear-gradient(#fff,#fff) padding-box,linear-gradient(90deg,#2156D9,#B8336A) border-box',border:'2px solid transparent',hump:H('%23fff'),ink:'#555B6B',act:'#2156D9',actBg:'#E9EFFD',ring:'#fff',
   shadow:'0 12px 28px rgba(33,86,217,.18),0 3px 8px rgba(17,24,39,.08)',hf:'drop-shadow(0 -2px 0 rgba(150,70,160,.55)) drop-shadow(0 -4px 6px rgba(17,24,39,.06))'})},
 gray:{t:'④ 濃いめの灰色の帯',s:'Eightのような落ち着いた灰色。今いる所は白で目立つ',css:base({bg:'#DADDE5',border:'1px solid rgba(17,24,39,.08)',hump:H('%23DADDE5'),ink:'#3D4250',act:'#15171C',actBg:'#fff',ring:'#DADDE5',
   shadow:'0 10px 24px rgba(17,24,39,.16)',more:`${P} a[aria-current=page] svg{box-shadow:0 1px 3px rgba(17,24,39,.15)}`})},
 invert:{t:'⑤ 濃い帯＋今いる所を白でくるむ',s:'今いるタブを、絵と字ごと白い丸い帯で包む',css:base({bg:'#1D2029',hump:H('%231D2029'),ink:'rgba(255,255,255,.66)',act:'#15171C',actBg:'transparent',ring:'#1D2029',
   more:`${P} a{position:relative;z-index:0}${P} a[aria-current=page]::before{content:"";position:absolute;z-index:-1;inset:6px 2px;border-radius:24px;background:#fff}${P} a[aria-current=page] svg{background:none}${P} a[data-tab=home][aria-current=page]::before{inset:10px 2px 6px}`})},
 wine:{t:'⑥ ワイン色の帯＋白い＋',s:'＋の色を帯に使い、＋は白い丸で反対にする',css:base({bg:'linear-gradient(180deg,#8E2453,#6E1A40)',hump:H('%238E2453'),ink:'rgba(255,255,255,.70)',act:'#fff',actBg:'rgba(255,255,255,.20)',ring:'#8A2350',
   add:'background:#fff!important;color:#B8336A!important',more:`${P} .g-add svg{color:#B8336A;stroke:#B8336A}`})},
};
const FILL=`<div id=fakefill style="position:fixed;left:0;right:0;bottom:0;height:300px;z-index:1;padding:0 16px;display:flex;flex-direction:column;gap:10px;justify-content:flex-end;pointer-events:none">${['見積の送付：山本邸','現場の写真を確認','請求書の発行'].map((t,i)=>`<div style="background:#fff;border-radius:12px;box-shadow:0 1px 3px rgba(0,0,0,.08);padding:14px 16px;font:600 15px/1.4 sans-serif;color:#15171C;display:flex;justify-content:space-between"><span>${t}</span><span style="color:#2156D9">${['今日','明日','12/8'][i]}</span></div>`).join('')}<div style="height:40px"></div></div>`;
(async()=>{const b=await chromium.launch();
for(const [k,v] of Object.entries(V)) for(const tab of ['tasks','home']){
 const p=await b.newPage({viewport:{width:390,height:760},deviceScaleFactor:2});const errs=[];p.on('pageerror',e=>errs.push(e.message));
 await p.route(/^https?:/,r=>r.abort());await p.goto('file://'+process.cwd()+'/index_h.html#tasks');await p.waitForTimeout(1800);
 await p.evaluate(([css,tab,fill])=>{const s=document.createElement('style');s.textContent=css;document.head.appendChild(s);const n=document.querySelector('.g-nav .tab-n[data-badge=tasks]');if(n)n.textContent='5';
  document.body.insertAdjacentHTML('beforeend',fill);
  document.querySelectorAll('.g-nav [data-tab]').forEach(a=>a.removeAttribute('aria-current'));document.querySelector('.g-nav a[data-tab='+tab+']').setAttribute('aria-current','page');},[v.css,tab,FILL]);
 await p.waitForTimeout(300);await p.screenshot({path:`v4_${k}_${tab}.png`,clip:{x:0,y:520,width:390,height:240}});if(errs.length)console.log(k,errs);await p.close();}
await b.close();
fs.writeFileSync('v4.json',JSON.stringify(V));
})();
