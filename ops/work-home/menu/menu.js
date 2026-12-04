    /* メニュー(2026-12-04 オーナーの決定「案A」):全部の場所を、5つの箱(毎日・お客さま・お金・アプリ・自分と会社)に並べる。
       場所の表は NAV_G() の1つだけ。パソコンの左の列(#gPlaces)も、ここから作る。新しい画面を足したら、ここにも足す(ops/work-home/menu/navcheck.js が確かめる) */
    const draw = () => {
      const vis = new Map(libVisible().map((a) => [a.id, a]));
      const pins = pinIds().map((id) => vis.get(id)).filter(Boolean).slice(0, 6);
      const here = navHere();
      const item = (a) => el('a', { class: 'ap-i', href: a.href, ...(a.ext ? { target: '_blank', rel: 'noopener' } : {}), title: a.note || a.name, onclick: (e) => { if (a.ext) { libTouch(a); close(); return; } e.preventDefault(); close(); libOpen(a); } },
        appTile(a, 'ap-tile big'), el('span', { class: 'ap-nm' }, a.name + (a.ext ? ' ↗' : '')));
      const row = (x) => (x.h ? el('a', { class: 'mn-i', href: x.h, 'aria-current': here === x.t ? 'page' : null, onclick: () => close() }, x.t)
        : el('button', { type: 'button', class: 'mn-i', onclick: () => { close(); x.fn(); } }, x.t));
      const box = (g, kids) => el('section', { class: 'mn-g', 'aria-label': g }, el('h3', { class: 'mn-gt' }, g), ...kids);
      const G = NAV_G();
      const fi = el('span', { class: 'mn-fi', 'aria-hidden': 'true' }); fi.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>';
      const apps = box('アプリ', [pins.length ? el('div', { class: 'ap-grid' }, ...pins.map(item)) : null,
        el('a', { class: 'ap-all', id: 'gAppsAll', href: '#apps', onclick: () => close() }, el('span', {}, 'すべてのアプリ'), el('span', { 'aria-hidden': 'true' }, '›'))].filter(Boolean));
      const out = [];
      G.forEach(([g, L], i) => { out.push(box(g, [el('div', { class: 'mn-l' }, ...L.map(row))])); if (i === Math.min(2, G.length - 2)) out.push(apps); });
      if (G.length < 2) out.push(apps);
      pop.replaceChildren(el('div', { class: 'mn-h' }, el('b', {}, 'メニュー'), here ? el('small', {}, `いまの場所:${here}`) : null),
        el('button', { type: 'button', class: 'mn-find', onclick: () => { close(); const f = $('#gFindBtn'); if (f) f.click(); } }, fi, el('span', {}, 'さがす(名前・電話・アプリ)')),
        ...out);
      navTipDone();
    };
