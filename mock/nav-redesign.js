const {chromium}=require('playwright');const fs=require('fs');
const P='html body #homeView .g-nav';
const base=`@media (max-width:899.98px){
${P}{grid-template-columns:repeat(5,minmax(0,1fr));overflow:visible}
${P} a[data-tab=tasks]{order:1}${P} a[data-tab=talk]{order:2}${P} a[data-tab=home]{order:3}${P} a[data-tab=cal]{order:4}${P} a[data-tab=news]{order:5}
${P} .g-add{position:absolute;z-index:2;left:50%;right:auto;bottom:auto;transform:translateX(-50%);margin:0;padding:0;min-height:0;border-radius:50%;display:grid;place-items:center;background:linear-gradient(160deg,#C8417A,#A82C5E);color:#fff;box-shadow:0 2px 4px rgba(184,51,106,.28),0 8px 18px rgba(184,51,106,.30)}
${P} .g-add svg{width:24px;height:24px;padding:0;margin:0;background:none;box-shadow:none;color:#fff;stroke:#fff;stroke-width:2.2}
${P} .g-add span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
}`;
const hump=encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="132" height="43" viewBox="0 0 132 43"><path d="M0 41.5C24 41.5 30 1 66 1s42 40.5 66 40.5V43H0z" fill="#fff"/><path d="M0 41.5C24 41.5 30 1 66 1s42 40.5 66 40.5" fill="none" stroke="rgba(17,24,39,.10)"/></svg>`);
const V={
 cup:{t:'① ＋をのせる「受け皿」がホーム',s:'ホームが＋を下から支える形。色の付いた皿ごと押せる',css:`@media (max-width:899.98px){
${P} .g-add{top:-24px;width:50px;height:50px;box-shadow:0 0 0 3px var(--surface,#fff),0 2px 4px rgba(184,51,106,.28),0 8px 18px rgba(184,51,106,.30)}
${P} a[data-tab=home]{flex-direction:row;align-items:flex-end;justify-content:center;gap:2px;padding:0 0 4px;align-self:stretch}
${P} a[data-tab=home]::before{content:"";position:absolute;z-index:-1;left:50%;top:-4px;width:min(84px,100%);height:62px;transform:translateX(-50%);border-radius:18px 18px 42px 42px;background:var(--fill,#EEF0F3);transition:background-color .2s}
${P} a[data-tab=home] svg{width:17px;height:17px;padding:0;margin:0 0 0;background:none}
${P} a[data-tab=home] span{font-size:11px;line-height:17px}
${P} a[data-tab=home][aria-current=page] svg{background:none}
${P} a[data-tab=home][aria-current=page]::before{background:var(--accent-soft)}
}`},
 dock:{t:'② まん中を一段高い「台」にする',s:'＋とホームを白い台にまとめる。ホームはほかのタブと同じ形',css:`@media (max-width:899.98px){
${P} .g-add{top:-36px;width:48px;height:48px}
${P} a[data-tab=home] svg{height:24px;padding-top:1px;padding-bottom:1px;margin-top:6px}
${P} a[data-tab=home]::after{content:"";position:absolute;z-index:-1;pointer-events:none;left:50%;top:-47px;bottom:-12px;width:66px;transform:translateX(-50%);border-radius:33px 33px 0 0;background:var(--surface,#fff);box-shadow:0 -1px 0 rgba(17,24,39,.08),0 -8px 16px rgba(17,24,39,.06)}
}`},
 hump:{t:'③ バーをまん中だけ山にする',s:'バーのふちがなめらかに盛り上がり、＋をのせる。ホームはほかと同じ形',css:`@media (max-width:899.98px){
${P} .g-add{top:-36px;width:48px;height:48px}
${P} a[data-tab=home] svg{height:24px;padding-top:1px;padding-bottom:1px;margin-top:6px}
${P} a[data-tab=home]::after{content:"";position:absolute;z-index:-1;pointer-events:none;left:50%;top:-47px;width:132px;height:43px;transform:translateX(-50%);background:url("data:image/svg+xml,${hump}") no-repeat;filter:drop-shadow(0 -3px 6px rgba(17,24,39,.05))}
}`},
};
(async()=>{const b=await chromium.launch();
for(const [k,v] of Object.entries(V)) for(const tab of ['tasks','home']) for(const W of (tab=='tasks'?[390,320]:[390])){
 const p=await b.newPage({viewport:{width:W,height:760},deviceScaleFactor:2});const errs=[];p.on('pageerror',e=>errs.push(e.message));
 await p.route(/^https?:/,r=>r.abort());await p.goto('file://'+process.cwd()+'/index.html#tasks');await p.waitForTimeout(2000);
 await p.evaluate(([css,tab])=>{const s=document.createElement('style');s.textContent=css;document.head.appendChild(s);
  const n=document.querySelector('.g-nav .tab-n[data-badge=tasks]');if(n)n.textContent='5';
  document.querySelectorAll('.g-nav [data-tab]').forEach(a=>a.removeAttribute('aria-current'));document.querySelector('.g-nav a[data-tab='+tab+']').setAttribute('aria-current','page');},[base+v.css,tab]);
 await p.waitForTimeout(300);
 const m=await p.evaluate(()=>{const nav=document.querySelector('.g-nav').getBoundingClientRect();const ad=document.querySelector('.g-add').getBoundingClientRect();const h=document.querySelector('.g-nav a[data-tab=home]');const sp=h.querySelector('span').getBoundingClientRect();const o=document.querySelector('.g-nav a[data-tab=cal] span').getBoundingClientRect();
  const cx=ad.left+ad.width/2;const hit=(x,y)=>{const e=document.elementFromPoint(x,y);return e?(e.closest('.g-add')?'+':e.closest('a[data-tab]')?e.closest('a[data-tab]').dataset.tab[0]:'.'):'x'};
  let col='';for(let y=-50;y<=64;y+=4)col+=hit(cx,nav.top+y);let row='';for(let x=-40;x<=40;x+=4)row+=hit(cx+x,nav.top+20);
  return {add:[Math.round(ad.top-nav.top),Math.round(ad.bottom-nav.top)],homeLbl:Math.round(sp.top-nav.top),calLbl:Math.round(o.top-nav.top),navH:Math.round(nav.height),col,row}});
 console.log(k,tab,W,JSON.stringify(m),errs.join('|'));
 await p.screenshot({path:`d2_${k}_${tab}_${W}.png`});await p.close();}
await b.close();})();
