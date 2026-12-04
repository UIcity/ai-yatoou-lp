  /* ---- parts/36a-nav.js ---- */
  /* ================= 場所の表(2026-12-04 オーナーの決定「案A」:迷子にならない道案内) =================
     ・全部の場所を、ここ1つに書く。メニュー(左上)・パソコンの左の列・「いまの場所」は、みんなここから作る
     ・使えない場所(管理者画面・決まりで止めた画面)は出さない
     ・新しい画面(parseRoute の case)を足したら、ここにも足す。ops/work-home/menu/navcheck.js が、入口のない画面を見つけて止める */
  function NAV_G() {
    const ok = (h) => { try { return !(typeof aaRouteBlock === 'function' && aaRouteBlock(h)); } catch { return true; } };
    const P = (t, h, o) => ({ t, h, ...(o || {}) });
    const G = [
      ['毎日', [P('ホーム', '#home'), P('タスク', '#tasks'), P('トーク', '#talk'), P('カレンダー', '#cal'), P('ニュース', '#news'), P('ラクダAI', '#ai')]],
      ['お客さま', [P('お客さまと案件', '#kyaku'), P('お客さま一覧', '#kyaku/people'), P('目標', '#kyaku/goal'), hasBook('law') ? P('法務', '#law') : null]],
      ['お金', [hasBook('pay') || hasBook('nyukin') ? P('会社の財布', '#money') : null, canMgmt() ? P('経営の数字', '#mgmt') : null, P('勤怠', '', { fn: () => kmOpen('punch') })]],
      ['自分と会社', [P('マイページ', '#me'), P('メンバー', '#members'), P('設定', '#me/settings'), U.canEdit ? P('管理者画面', '#admin') : null, P('使い方', '', { fn: () => openHelp() })]],
    ];
    return G.map(([g, L]) => [g, L.filter((x) => x && (!x.h || ok(x.h)))]).filter(([, L]) => L.length);
  }
  /* いまの場所の名前(いちばん長く合う住所) */
  function navHere() {
    const c = RT.cur || location.hash || '#home'; let best = null;
    for (const [, L] of NAV_G()) for (const x of L) if (x.h && (c === x.h || c.startsWith(x.h + '/')) && (!best || x.h.length > best.h.length)) best = x;
    if (best) return best.t;
    return /^#(apps|app)(\/|$)/.test(c) ? 'アプリ' : '';
  }
  /* パソコンの左の列:毎日の5つの下に、お客さま・お金・会社の場所を出す(スマホでは出さない) */
  function renderPlaces() {
    const box = $('#gPlaces'); if (!box) return;
    let G = []; try { G = NAV_G(); } catch { G = []; }
    const here = (() => { try { return navHere(); } catch { return ''; } })();
    const kids = [];
    for (const [g, L] of G) {
      if (g === '毎日') continue;
      const xs = L.filter((x) => x.h && !['#kyaku/people', '#kyaku/goal', '#me/settings'].includes(x.h));
      if (!xs.length) continue;
      kids.push(el('div', { class: 'gp-h' }, g), ...xs.map((x) => el('a', { href: x.h, 'aria-current': here === x.t ? 'page' : null }, el('span', {}, x.t))));
    }
    box.replaceChildren(...kids);
  }
  /* はじめての人に1回だけ:「迷ったら、ここ」 */
  function navTipDone() { try { localStorage.setItem('home.menuTip', '1'); } catch { /* なし */ } const t = $('#mnTip'); if (t) t.remove(); }
  function navTip() {
    try { if (localStorage.getItem('home.menuTip')) return; } catch { return; }
    const b = $('#gApps'), top = b && b.closest('.g-top'); if (!b || !top || $('#mnTip') || document.getElementById('homeView').hidden) return;
    const tip = el('div', { class: 'mn-tip', id: 'mnTip', role: 'status' }, el('span', {}, '迷ったら、ここを押すと全部の場所が出ます'), el('button', { type: 'button', 'aria-label': '閉じる', onclick: () => navTipDone() }, '×'));
    tip.style.left = `${Math.max(8, b.offsetLeft)}px`;
    top.appendChild(tip);
    setTimeout(() => { if ($('#mnTip')) navTipDone(); }, 12000);
  }
  window.addEventListener('hashchange', () => setTimeout(renderPlaces, 0));
  window.addEventListener('shelf:apps', () => renderPlaces());
  setTimeout(renderPlaces, 0); setTimeout(renderPlaces, 3000); setTimeout(renderPlaces, 10000);
  setTimeout(navTip, 2500);

