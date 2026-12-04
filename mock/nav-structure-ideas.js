const {chromium}=require('playwright');const fs=require('fs');
const P='html body #homeView nav.g-nav';
const H=(fill,w=136)=>`url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='136' height='46' viewBox='0 0 136 46'%3E%3Cpath d='M0 45.5C26 45.5 31 1 68 1s42 44.5 68 44.5V46H0z' fill='${fill}'/%3E%3C/svg%3E")`;
const DK='#1D2029';
const darkItems=`${P} a{color:rgba(255,255,255,.66)}${P} a[aria-current=page]{color:#fff}${P} a[aria-current=page] svg{background:#2156D9}${P} .tab-n{box-shadow:0 0 0 2px ${DK}}${P} .g-add{box-shadow:0 0 0 3px ${DK},0 6px 16px rgba(184,51,106,.45)}`;
const darkBar=`${P}::before{background:${DK};border-color:rgba(255,255,255,.06);box-shadow:0 12px 30px rgba(17,24,39,.28),0 3px 8px rgba(17,24,39,.14)}${P}::after{background:${H('%231D2029')} no-repeat}`;
const tray=(bg,hump)=>`${P}{left:0;right:0;bottom:0;height:calc(74px + env(safe-area-inset-bottom,0px));padding:0 8px env(safe-area-inset-bottom,0px);border-radius:26px 26px 0 0}
${P}::before{border-radius:26px 26px 0 0;background:${bg};border:0;box-shadow:0 -10px 30px rgba(17,24,39,.18)}${P}::after{background:${hump} no-repeat;filter:none;top:-45px}`;
const tiles=(ink,lbl,actLbl,ring)=>{const C={tasks:'#2156D9',talk:'#10A37F',home:'#F08A24',cal:'#E5484D',news:'#7C5CFF'};
 return Object.entries(C).map(([k,c])=>`${P} a[data-tab=${k}] svg{background:${c}!important}`).join('')+
 `${P} a svg,${P} a[data-tab=home] svg{width:38px!important;height:38px!important;padding:8px!important;margin-top:0!important;border-radius:12px!important;color:#fff!important;box-shadow:0 2px 6px rgba(17,24,39,.18)}
 ${P} a{color:${lbl};gap:4px}${P} a[aria-current=page]{color:${actLbl};font-weight:800}${P} a[aria-current=page] svg{box-shadow:0 0 0 2px ${ring},0 0 0 4px currentColor!important}
 ${P} a:not([aria-current=page]) svg{opacity:.9}${P} .tab-n{box-shadow:0 0 0 2px ${ring};top:-2px}`;};
const SCRIM=`<div id=scrim style="position:fixed;left:0;right:0;bottom:0;height:170px;z-index:20;pointer-events:none;background:linear-gradient(180deg,rgba(242,243,247,0) 0%,rgba(242,243,247,.86) 45%,rgba(242,243,247,.97) 100%);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);-webkit-mask-image:linear-gradient(180deg,transparent 0,#000 55%);mask-image:linear-gradient(180deg,transparent 0,#000 55%)"></div>`;
const V={
 tray:{t:'A 下に「台」を作る',s:'帯を画面の下にくっつけ、角の丸い濃い台にする。ここから下はメニュー、と区切りがはっきりする',css:`@media (max-width:899.98px){${tray(DK,H('%231D2029'))}${darkItems}}`},
 scrim:{t:'B 画面の中身を、帯の手前でぼかす',s:'帯の上で中身がふわっと消え、帯だけが浮く。iPhoneの新しいOSと同じ見せ方',css:`@media (max-width:899.98px){${darkBar}${darkItems}}`,scrim:true},
 tiles:{t:'C 絵を色付きの四角にする',s:'スマホのアプリのアイコンのように、タブごとに色を決める。中身のカードと見まちがえない',css:`@media (max-width:899.98px){${P}{height:74px}${P} .g-add{top:-40px}${tiles('#fff','#555B6B','#15171C','#fff')}}`},
 tiletray:{t:'D 濃い台＋色付きの四角（A＋C）',s:'区切りと色の両方で、メニューの場所をいちばん強く見せる',css:`@media (max-width:899.98px){${tray(DK,H('%231D2029'))}${P}{height:calc(80px + env(safe-area-inset-bottom,0px))}${P} .g-add{top:-40px;box-shadow:0 0 0 3px ${DK},0 6px 16px rgba(184,51,106,.45)}${tiles('#fff','rgba(255,255,255,.7)','#fff',DK)}${P} .tab-n{box-shadow:0 0 0 2px ${DK}}}`},
 big:{t:'E 大きく・太く',s:'帯を高くし、絵と字を大きく太くする。年配の人や外での見やすさを優先',css:`@media (max-width:899.98px){${darkBar}${darkItems}${P}{height:78px}${P} a svg{width:60px;height:34px;padding:4px 0}${P} a[data-tab=home] svg{height:28px;margin-top:6px}${P} a span{font-size:12.5px!important;font-weight:800}${P} .g-add{top:-40px;width:52px;height:52px}}`},
 glow:{t:'F 今いる所を光らせる',s:'濃い帯の上で、今いるタブの上に光る線と、色の付いた絵',css:`@media (max-width:899.98px){${darkBar}${darkItems}${P} a[aria-current=page] svg{background:none;color:#7FA6FF;filter:drop-shadow(0 0 6px rgba(127,166,255,.7))}${P} a[aria-current=page]{color:#fff}${P} a[aria-current=page]::before{content:"";position:absolute;top:0;left:50%;width:28px;height:3px;margin-left:-14px;border-radius:0 0 3px 3px;background:#7FA6FF;box-shadow:0 0 10px 2px rgba(127,166,255,.6)}${P} a{position:relative}${P} a[data-tab=home][aria-current=page]::before{top:auto;bottom:4px}}`},
};
const FILL=`<div id=fakefill style="position:fixed;left:0;right:0;bottom:0;height:330px;z-index:1;padding:0 16px;display:flex;flex-direction:column;gap:10px;justify-content:flex-end;pointer-events:none">${['見積の送付：山本邸','現場の写真を確認','請求書の発行','協力会社に連絡'].map((t,i)=>`<div style="background:#fff;border-radius:12px;box-shadow:0 1px 3px rgba(0,0,0,.08);padding:14px 16px;font:600 15px/1.4 sans-serif;color:#15171C;display:flex;justify-content:space-between"><span>${t}</span><span style="color:#2156D9">${['今日','明日','12/8','12/9'][i]}</span></div>`).join('')}<div style="height:30px"></div></div>`;
(async()=>{const b=await chromium.launch();
for(const [k,v] of Object.entries(V)) for(const tab of ['tasks','home']){
 const p=await b.newPage({viewport:{width:390,height:760},deviceScaleFactor:2});const errs=[];p.on('pageerror',e=>errs.push(e.message));
 await p.route(/^https?:/,r=>r.abort());await p.goto('file://'+process.cwd()+'/index_h.html#tasks');await p.waitForTimeout(1800);
 await p.evaluate(([css,tab,fill,scrim])=>{const s=document.createElement('style');s.textContent=css;document.head.appendChild(s);const n=document.querySelector('.g-nav .tab-n[data-badge=tasks]');if(n)n.textContent='5';
  document.body.insertAdjacentHTML('beforeend',fill+(scrim||''));
  document.querySelectorAll('.g-nav [data-tab]').forEach(a=>a.removeAttribute('aria-current'));document.querySelector('.g-nav a[data-tab='+tab+']').setAttribute('aria-current','page');},[v.css,tab,FILL,v.scrim?SCRIM:'']);
 await p.waitForTimeout(300);
 const m=await p.evaluate(()=>{const nav=document.querySelector('.g-nav').getBoundingClientRect();const ad=document.querySelector('.g-add').getBoundingClientRect();const cx=ad.left+ad.width/2;const hit=(x,y)=>{const e=document.elementFromPoint(x,y);return e?(e.closest('.g-add')?'+':e.closest('a[data-tab]')?e.closest('a[data-tab]').dataset.tab[0]:'.'):'x'};let col='';for(let y=-46;y<=72;y+=4)col+=hit(cx,nav.top+y);const ovf=[...document.querySelectorAll('.g-nav a span')].filter(s=>s.scrollWidth>s.clientWidth+1).length;return {col,ovf,h:Math.round(nav.height)}});
 if(tab=='tasks')console.log(k,JSON.stringify(m),errs.join('|'));
 await p.screenshot({path:`v5_${k}_${tab}.png`,clip:{x:0,y:440,width:390,height:320}});await p.close();}
await b.close();})();
