const {chromium}=require('playwright');const fs=require('fs');
const P='html body #homeView nav.g-nav';
const hump=(fill,stroke)=>`url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='136' height='46' viewBox='0 0 136 46'%3E%3Cpath d='M0 45.5C26 45.5 31 1 68 1s42 44.5 68 44.5V46H0z' fill='${fill.replace('#','%23')}'/%3E${stroke?`%3Cpath d='M0 45.5C26 45.5 31 1 68 1s42 44.5 68 44.5' fill='none' stroke='${stroke.c.replace('#','%23')}' stroke-width='${stroke.w}'/%3E`:''}%3C/svg%3E")`;
const mk=o=>`@media (max-width:899.98px){
${P}::before{background:${o.bg};border:${o.border};box-shadow:${o.shadow}}
${P}::after{background:${hump(o.bg.startsWith('#')?o.bg:o.hf,o.hs)} no-repeat;filter:${o.hfilter||'none'}}
${P} a{color:${o.link}}${P} a[aria-current="page"]{color:${o.act}}
${P} a[aria-current="page"] svg{background:${o.actBg};color:${o.actIcon}}
${P} .tab-n{box-shadow:0 0 0 2px ${o.ring}}${P} .tab-dot{background:${o.dot};box-shadow:0 0 0 2px ${o.ring}}
${P} .g-add{box-shadow:0 0 0 3px ${o.ring},0 6px 16px rgba(184,51,106,.40)}${o.extra||''}}`;
const V={
 blue:{t:'① アプリの青',s:'帯を、仕事ホームの色の青にする。今いる所は白い丸に青い絵',css:mk({bg:'#2156D9',border:'0',shadow:'0 12px 28px rgba(33,86,217,.35),0 3px 8px rgba(33,86,217,.18)',link:'rgba(255,255,255,.78)',act:'#fff',actBg:'#fff',actIcon:'#2156D9',ring:'#2156D9',dot:'#fff'})},
 deep:{t:'② こい青（紺）',s:'①より落ち着いた紺色。黒ほど重くなく、引きしまって見える',css:mk({bg:'#1F3C88',border:'0',shadow:'0 12px 28px rgba(31,60,136,.32),0 3px 8px rgba(31,60,136,.16)',link:'rgba(255,255,255,.74)',act:'#fff',actBg:'#fff',actIcon:'#1F3C88',ring:'#1F3C88',dot:'#9DB8FF'})},
 rose:{t:'③ ＋と同じローズ色',s:'帯を＋ボタンと同じ色にそろえる。＋は白い丸に変わる',css:mk({bg:'#A82C5E',border:'0',shadow:'0 12px 28px rgba(168,44,94,.32),0 3px 8px rgba(168,44,94,.16)',link:'rgba(255,255,255,.78)',act:'#fff',actBg:'#fff',actIcon:'#A82C5E',ring:'#A82C5E',dot:'#fff',extra:`${P} .g-add{background:#fff!important;box-shadow:0 0 0 3px #A82C5E,0 6px 16px rgba(168,44,94,.35)}${P} .g-add svg{color:#A82C5E!important;stroke:#A82C5E!important}`})},
 pale:{t:'④ うすい青',s:'明るい水色の帯に、青いふち。重さが出ず、白いカードとも分かれる',css:mk({bg:'#E4ECFD',border:'1.5px solid rgba(33,86,217,.28)',shadow:'0 10px 26px rgba(33,86,217,.20),0 2px 6px rgba(33,86,217,.10)',hs:{c:'rgba(33,86,217,.28)',w:1.5},link:'#3A4560',act:'#2156D9',actBg:'#2156D9',actIcon:'#fff',ring:'#E4ECFD',dot:'#2156D9',extra:`${P} a[aria-current="page"]{font-weight:800}`})},
 edge:{t:'⑤ 白＋青いふち',s:'白い帯のまわりを青い線で囲み、影を強めにする。いちばん明るい',css:mk({bg:'#FFFFFF',border:'2px solid #2156D9',shadow:'0 12px 30px rgba(33,86,217,.25),0 2px 6px rgba(17,24,39,.08)',hs:{c:'#2156D9',w:2},link:'#4A5163',act:'#2156D9',actBg:'#2156D9',actIcon:'#fff',ring:'#fff',dot:'#2156D9',extra:`${P} a[aria-current="page"]{font-weight:800}`})},
 grad:{t:'⑥ 青から紫のグラデーション',s:'青から紫へ色が変わる帯。華やかで、ほかの画面と一番ちがって見える',css:mk({bg:'linear-gradient(100deg,#2156D9,#6A3FD1)',hf:'#4549D5',border:'0',shadow:'0 12px 28px rgba(69,73,213,.35),0 3px 8px rgba(69,73,213,.18)',link:'rgba(255,255,255,.8)',act:'#fff',actBg:'#fff',actIcon:'#3F4FD6',ring:'#4549D5',dot:'#fff'})},
};
const FILL=`<div style="position:fixed;left:0;right:0;bottom:0;height:330px;z-index:1;padding:0 16px;display:flex;flex-direction:column;gap:10px;justify-content:flex-end;pointer-events:none">${['見積の送付：山本邸','現場の写真を確認','請求書の発行','協力会社に連絡'].map((t,i)=>`<div style="background:#fff;border-radius:12px;box-shadow:0 1px 3px rgba(0,0,0,.08);padding:14px 16px;font:600 15px/1.4 sans-serif;color:#15171C;display:flex;justify-content:space-between"><span>${t}</span><span style="color:#2156D9">${['今日','明日','12/8','12/9'][i]}</span></div>`).join('')}<div style="height:30px"></div></div>`;
(async()=>{const b=await chromium.launch();
for(const [k,v] of Object.entries(V)) for(const tab of ['tasks','home']){
 const p=await b.newPage({viewport:{width:390,height:760},deviceScaleFactor:2});const errs=[];p.on('pageerror',e=>errs.push(e.message));
 await p.route(/^https?:/,r=>r.abort());await p.goto('file://'+process.cwd()+'/index_s.html#tasks');await p.waitForTimeout(1800);
 await p.evaluate(([css,tab,fill])=>{const s=document.createElement('style');s.textContent=css;document.body.appendChild(s);const n=document.querySelector('.g-nav .tab-n[data-badge=tasks]');if(n)n.textContent='5';
  document.body.insertAdjacentHTML('beforeend',fill);
  document.querySelectorAll('.g-nav [data-tab]').forEach(a=>a.removeAttribute('aria-current'));document.querySelector('.g-nav a[data-tab='+tab+']').setAttribute('aria-current','page');},[v.css,tab,FILL]);
 await p.waitForTimeout(300);
 const m=await p.evaluate(()=>{const nav=document.querySelector('.g-nav').getBoundingClientRect();const ad=document.querySelector('.g-add').getBoundingClientRect();const cx=ad.left+ad.width/2;const hit=(x,y)=>{const e=document.elementFromPoint(x,y);return e?(e.closest('.g-add')?'+':e.closest('a[data-tab]')?e.closest('a[data-tab]').dataset.tab[0]:'.'):'x'};let col='';for(let y=-46;y<=72;y+=4)col+=hit(cx,nav.top+y);return {col,h:Math.round(nav.height)}});
 if(tab=='tasks')console.log(k,JSON.stringify(m),errs.join('|'));
 await p.screenshot({path:`v6_${k}_${tab}.png`,clip:{x:0,y:520,width:390,height:240}});await p.close();}
await b.close();
const img=f=>'data:image/png;base64,'+fs.readFileSync(f).toString('base64');
const html=`<html><body style="margin:0;background:#E9EBF0;padding:28px;width:1240px;font-family:sans-serif">
<div style="font:800 30px/1.3 sans-serif;color:#15171C">下のメニューの色　黒をやめる 6つの案</div>
<div style="font:500 17px/1.6 sans-serif;color:#555B6B;margin:6px 0 20px">左＝タスクを見ているとき　右＝ホームを見ているとき　／　大きさは今のまま</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:20px">${Object.entries(V).map(([k,v])=>`<div style="background:#fff;border-radius:18px;padding:16px;${k=='blue'?'outline:4px solid #2156D9;':''}">
<div style="display:flex;align-items:center;gap:10px"><span style="font:800 21px/1.3 sans-serif;color:#15171C">${v.t}</span>${k=='blue'?'<span style="margin-left:auto;background:#E4ECFD;color:#2156D9;font:800 15px/1 sans-serif;padding:7px 10px;border-radius:99px">おすすめ</span>':''}</div>
<div style="font:500 15px/1.55 sans-serif;color:#555B6B;margin:8px 0 10px;min-height:46px">${v.s}</div>
<div style="display:flex;gap:8px"><img src="${img(`v6_${k}_tasks.png`)}" style="width:50%;border-radius:10px"><img src="${img(`v6_${k}_home.png`)}" style="width:50%;border-radius:10px"></div></div>`).join('')}</div></body></html>`;
const b2=await chromium.launch();const p=await b2.newPage({viewport:{width:1296,height:800}});await p.setContent(html);await p.waitForTimeout(300);
await p.screenshot({path:'/home/user/ai-yatoou-lp/mock/nav-color-ideas.png',fullPage:true});await b2.close();
fs.writeFileSync('v6.json',JSON.stringify(Object.fromEntries(Object.entries(V).map(([k,v])=>[k,v.css]))));})();
