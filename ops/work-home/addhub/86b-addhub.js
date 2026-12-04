  /* ---- parts/86b-addhub.js ---- */
  /* ================= ＋の入口:どの仕事も、ここから足す(2026-12-04 オーナーの依頼) =================
     ＋を押すと、＋の所から、ぽんと開く。いちばん上は「AIにまかせる」1行と「明細・レシートを撮る」。下に、足せるものの札(よく使う順)。
     ・タスク・予定・メモ・営業の記録は、前と同じ「足す」の画面(parts/86-rec.js)を、中身を入れて開く
     ・顧客・入金・支払・残高・現金・小口は、それぞれの「足す」画面を、中身を入れて開く(最後に人が「足す」を押す)
     ・工事・発注・現場・求職者は、表の見出しから作る「足す」画面(genAdd)。計算の欄はさわらず、前の行の式を新しい行にも付ける
     ・会社の表を直せない人は、中身を「届け」として送る(team/<自分>/adds/<番号>)。管理する人の＋に「届いた登録」として出て、
       押すと中身の入った「足す」画面が開く。足し終わると appadmin/adddone に「済」を残す
     ・支払は、だれが足しても「社長非承認」から始まる(社長が承認するまで払わない)
     ・写真は、AIが読んで、種類と中身を決める。決めた中身は、かならず人が見てから「足す」を押す */
  const HUB = { el: null, inbox: [], done: {}, inAt: 0, busy: false, res: null, photo: null, url: '', stop: null };
  const HUB_IC = {
    todo: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>',
    cal: '<rect x="4" y="5.5" width="16" height="14" rx="3"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
    memo: '<path d="M6 4h9l3 3v13H6z"/><path d="M9 10h6M9 13.5h6M9 17h3.5"/>',
    num: '<path d="M5 19.5V13M10 19.5V9M15 19.5v-4M20 19.5V5"/>',
    kyaku: '<circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.8-3.7 3.6-5.6 7-5.6s6.2 1.9 7 5.6"/>',
    in: '<path d="M12 4v10M7.5 9.5L12 14l4.5-4.5"/><path d="M4.5 15.5v3a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-3"/>',
    pay: '<path d="M12 14V4M7.5 8.5L12 4l4.5 4.5"/><path d="M4.5 15.5v3a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-3"/>',
    cash: '<circle cx="12" cy="12" r="8"/><path d="M8.8 7.5L12 12l3.2-4.5M12 12v5M9.2 12.8h5.6M9.2 15.2h5.6"/>',
    petty: '<path d="M4.5 8h15v11h-15z"/><path d="M4.5 8l11-3.5V8M15 13.5h4.5"/>',
    bal: '<path d="M4 9.5L12 5l8 4.5"/><path d="M5.5 10v7M9.8 10v7M14.2 10v7M18.5 10v7M4 19.5h16"/>',
    genba: '<path d="M4 19.5h16M6 19.5v-6.5l6-4.5 6 4.5v6.5"/><path d="M10 19.5v-4h4v4"/>',
    kouji: '<path d="M14.5 5.5l4 4-2 2-4-4z"/><path d="M12.5 7.5l-8 8 2 2 8-8"/>',
    hachu: '<path d="M4.5 8l7.5-3.8L19.5 8v8.5L12 20.3 4.5 16.5z"/><path d="M4.5 8L12 11.8 19.5 8M12 11.8v8.5"/>',
    kyushoku: '<rect x="3.5" y="6" width="17" height="13" rx="2.5"/><circle cx="9" cy="11.5" r="2"/><path d="M6 16.5c.5-1.6 1.6-2.4 3-2.4s2.5.8 3 2.4M14.5 10.5h3.5M14.5 13.5h3.5"/>',
    cam: '<path d="M4 8.5h3l1.6-2.5h6.8L17 8.5h3v10.5H4z"/><circle cx="12" cy="13.5" r="3.4"/>',
    mic: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/>',
    send: '<path d="M4.5 12L19.5 5l-4 14.5-3.5-5.5z"/><path d="M12 14l7.5-9"/>',
    spark: '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1-5.1-1.9 5.1-1.9z"/><path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
    inbox: '<path d="M4 13.5l2.5-8h11l2.5 8v5.5H4z"/><path d="M4 13.5h4.5l1.3 2.5h4.4l1.3-2.5H20"/>',
  };
  const hubSvg = (k, c) => { const s = el('span', { class: c || 'ah-ic', 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${HUB_IC[k] || HUB_IC.memo}</svg>`; return s; };
  const hubTap = () => { try { if (typeof window.__homeTap === 'function') window.__homeTap(HUB.el); } catch { /* なし */ } };
  const hubUse = () => { try { return JSON.parse(localStorage.getItem('home.addUse') || '{}') || {}; } catch { return {}; } };
  const hubBump = (k) => { const u = hubUse(); u[k] = (Number(u[k]) || 0) + 1; try { localStorage.setItem('home.addUse', JSON.stringify(u)); } catch { /* なし */ } };
  const hubS = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
  /* 工事・発注・現場・求職者:表の名前と、見出しの中で「名前」にあたる列をさがす言葉 */
  const HUB_GEN = {
    genba: { book: 'genba', tab: '現場一覧', label: '現場' },
    kouji: { book: 'reform', tab: '案件一覧', label: '工事' },
    hachu: { book: 'hachu', tab: '発注一覧｜ここだけ操作', label: '発注' },
    kyushoku: { book: 'kyushoku', tab: '求職者管理（詳細）', label: '求職者' },
  };
  const hubMoneyOk = (k) => { try { return wCanK(k); } catch { return false; } };
  const hubSheetOk = (k, tb) => { try { return wCan(k, tb); } catch { return false; } };
  /* 札の決まり:k・名前・ひとこと・色・使えるか・届けで送るか・開く */
  function hubTiles() {
    const admin = !!U.canEdit, T = [];
    const add = (k, label, sub, hue, run, o) => T.push({ k, label, sub, hue, run, ...(o || {}) });
    add('todo', 'タスク', 'やること', '#2156D9', (p) => hubRec('todo', p), { quick: true });
    add('cal', '予定', '打ち合わせ・訪問', '#BF5A00', (p) => hubRec('cal', p), { quick: true });
    add('memo', 'メモ', '覚え書き', '#6A42DA', (p) => hubRec('memo', p), { quick: true });
    if (isSales()) add('num', '営業の記録', 'アポ・商談・成約', '#12894A', () => { openRec(); recMain('num'); }, { quick: true });
    if (hasBook('kyaku')) add('kyaku', '顧客', '新しいお客さま', '#0E7C86', (p, done) => hubKyaku(p, done));
    if (hasBook('nyukin')) add('in', '入金', '売上・入金の予定', '#12894A', (p, done, it) => (hubMoneyOk('in') ? inAddOpen({ pre: { who: hubS(p.who || p.title, 80), amount: Number(p.amount) || 0, date: p.date || '', memo: hubMemo(p, it) }, by: it ? `${it.name || '社員'}さんの届け` : '', done }) : hubAsk('in', p)), { ask: !hubMoneyOk('in') });
    if (hasBook('pay')) add('pay', '支払', '請求書・経費・振込', '#C2410C', (p, done, it) => (hubMoneyOk('pay') ? payAddOpen({ who: hubS(p.who, 80), amount: Number(p.amount) || 0, date: p.date || '', item: hubS(p.item, 60), what: hubS(p.title, 200), memo: hubMemo(p, it), by: it ? `${it.name || '社員'}さんの届け` : '', done }) : hubAsk('pay', p)), { ask: !hubMoneyOk('pay') });
    if (hasBook('cash')) add('cash', '現金', '現金の出し入れ', '#A16207', (p, done) => (hubSheetOk('cash', 'シート1') ? hubAw('sheet:cash/シート1', { 日付: p.date || today(), 勘定科目: hubS(p.item, 40), 摘要: hubS(p.title || p.who || p.memo, 100), [p.inout === 'in' ? '入金額' : '出金額']: Number(p.amount) > 0 ? Number(p.amount) : '' }, done) : hubAsk('cash', p)), { ask: !hubSheetOk('cash', 'シート1') });
    if (hasBook('petty') && (admin || hubSheetOk('petty', '小口現金管理表'))) add('petty', '小口', '小口の現金', '#9A6B00', (p, done) => (hubSheetOk('petty', '小口現金管理表') ? hubAw('sheet:petty/小口現金管理表', { 日付: p.date || today(), 内容: hubS(p.title || p.who, 100), [p.inout === 'in' ? '入金額' : '出金額']: Number(p.amount) > 0 ? Number(p.amount) : '', 備考: hubS(hubMemo(p), 400) }, done) : hubAsk('petty', p)), { ask: !hubSheetOk('petty', '小口現金管理表') });
    if (hasBook('bal') && hubMoneyOk('bal')) add('bal', '残高', '口座の残高', '#334155', (p, done, it) => balAddOpen({ date: p.date || '', by: it ? `${it.name || '社員'}さんの届け` : '', done }));
    for (const [k, g] of Object.entries(HUB_GEN)) if (hasBook(g.book)) add(k, g.label, BOOKS[g.book].name, { genba: '#0F766E', kouji: '#B45309', hachu: '#7C3AED', kyushoku: '#BE185D' }[k], (p, done, it) => (admin ? genAdd(k, p, done, it) : hubAsk(k, p)), { ask: !admin });
    return T;
  }
  const hubMemo = (p, it) => [hubS(p.memo, 600), p.photo ? `写真:${p.photo}` : '', it ? `(${it.name || '社員'}さんの届け ${String(it.at || '').slice(0, 10)})` : ''].filter(Boolean).join('\n');
  /* タスク・予定・メモ:前の「足す」の画面を、中身を入れて開く */
  function hubRec(mode, p) {
    p = p || {};
    const d = /^\d{4}-\d{2}-\d{2}$/.test(p.date || '') ? p.date : '';
    openRec(d ? { date: d, mode } : undefined);
    if (!d) recMain(mode);
    const txt = mode === 'memo' ? [p.title, p.memo, p.photo ? `写真:${p.photo}` : ''].filter(Boolean).join('\n') : hubS(p.title || p.memo, 200);
    if (txt) { $('#recText').value = txt; }
    if (mode === 'todo' && (p.memo || p.photo)) { const nt = $('#recNote'); if (nt) nt.value = [hubS(p.memo, 600), p.photo ? `写真:${p.photo}` : ''].filter(Boolean).join('\n'); }
    if (mode === 'cal') {
      if (d) REC.touched = true;
      if (/^\d{1,2}:\d{2}$/.test(p.time || '')) {
        const [h, m] = p.time.split(':').map(Number), s = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        const e = /^\d{1,2}:\d{2}$/.test(p.end || '') && p.end > s ? p.end : `${String(Math.min(23, h + 1)).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        $('#recEvAll').checked = false; $('#recEvS').disabled = $('#recEvE').disabled = false; $('#recEvS').value = s; $('#recEvE').value = e;
      }
      if (p.where) $('#recEvL').value = hubS(p.where, 100);
    }
    if (txt) recHint();
  }
  /* 現金・小口:表の「足す」画面(awRec)を、中身を入れて開く */
  function hubAw(key, pre, done) {
    const t = dbrGet(key); if (!t) { toast('この表は、まだ使えません。'); return; }
    const p = {}; for (const [k, v] of Object.entries(pre)) if (v !== '' && v != null && t.by && t.by[k]) p[k] = v;
    awRec(t, null, null, { pre: p, done });
  }

  /* 顧客:お客さまを足す画面(kcOpen)を開いて、名前・電話・メモを入れておく。届けから来たときは、足し終わったら「済」にする */
  function hubKyaku(p, done) {
    if (typeof kcOpen !== 'function') { toast('お客さまの画面が開けませんでした。'); return; }
    kcOpen(null);
    const form = document.getElementById('kcForm'); if (!form) return;
    const put = (k, v) => { const f = form.querySelector(`[data-k="${k}"]`); if (f && v && !String(f.value || '').trim()) f.value = String(v); };
    put('顧客名', hubS(p.who || p.title, 60)); put('電話番号', hubS(p.tel, 20)); put('メモ', hubS(hubMemo(p), 2000));
    if (done) form.addEventListener('submit', () => {
      const t0 = Date.now();
      const iv = setInterval(() => {
        if (!form.isConnected) { clearInterval(iv); if (!KC.busy) { try { done(true); } catch { /* なし */ } } return; }
        if ((!KC.busy && Date.now() - t0 > 400) || Date.now() - t0 > 60000) clearInterval(iv);
      }, 150);
    });
  }

  /* ---------- 届け(表を直せない人):中身を、管理する人に送る ---------- */
  const HUB_ASKL = { in: '入金', pay: '支払', cash: '現金', petty: '小口', bal: '残高', genba: '現場', kouji: '工事', hachu: '発注', kyushoku: '求職者', kyaku: '顧客' };
  function hubAsk(kind, p) {
    p = p || {};
    if (U.local || !U.db || !U.id) { toast('この画面では、届けを送れません。'); return; }
    const money = ['in', 'pay', 'cash', 'petty'].includes(kind), D = { title: hubS(p.title, 100), who: hubS(p.who, 80), amount: Number(p.amount) > 0 ? String(Math.round(Number(p.amount))) : '', date: p.date || '', memo: hubS(p.memo, 600), photo: p.photo || '' };
    let touched = !!(D.title || D.who || D.amount || D.memo), busy = false;
    const err = el('p', { class: 'k3-err', role: 'alert', hidden: true });
    const F = (label, inp) => el('label', { class: 'k3-f' }, el('span', { class: 'k3-lb' }, label), inp);
    const inp = (k, o) => { const n = el('input', { class: 'k3-in', autocomplete: 'off', value: D[k], ...o }); n.addEventListener('input', () => { D[k] = n.value; touched = true; err.hidden = true; }); return n; };
    const memoIn = el('textarea', { class: 'k3-in', rows: '3', maxlength: '600', placeholder: 'わかることを、なんでも' }, D.memo); memoIn.addEventListener('input', () => { D.memo = memoIn.value; touched = true; });
    const send = el('button', { type: 'button', class: 'k3-b pri' }, '管理する人に送る');
    send.addEventListener('click', async () => {
      if (busy) return;
      if (!D.title.trim() && !D.who.trim() && !D.memo.trim()) { err.textContent = '何の届けか、1つは書いてください。'; err.hidden = false; return; }
      busy = true; send.disabled = true; send.textContent = '送っています…';
      const id = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const doc = { id, kind, at: new Date().toISOString(), name: hubS((ME.staff && ME.staff['氏名']) || U.name, 40), data: { title: D.title.trim(), who: D.who.trim(), amount: Number(D.amount.replace(/[^\d]/g, '')) || 0, date: D.date, memo: D.memo.trim(), photo: D.photo } };
      try { await U.db.doc(`team/${U.id}/adds/${id}`).set(doc); }
      catch { busy = false; send.disabled = false; send.textContent = '管理する人に送る'; err.textContent = '送れませんでした。電波のよい所で、もう一度お試しください。'; err.hidden = false; return; }
      touched = false; sideClose(true); toast(`${HUB_ASKL[kind] || ''}の届けを、管理する人に送りました`);
    });
    const kids = [
      el('p', { class: 'muted small' }, money ? 'お金の表は、管理する人が登録します。書いた中身は、管理する人の「＋」に届きます。' : 'この表は、管理する人が登録します。書いた中身は、管理する人の「＋」に届きます。'),
      F(money ? '何のお金?' : '何の件?', inp('title', { maxlength: '100', placeholder: money ? '例:材料代・〇〇の売上' : '例:〇〇様邸の外壁工事' })),
      F(money ? '相手(会社・お客さま)' : '名前(お客さま・現場など)', inp('who', { maxlength: '80' })),
      ...(money ? [F('金額(円)', inp('amount', { inputmode: 'numeric', placeholder: '例:50000' }))] : []),
      F('日', inp('date', { type: 'date' })),
      F('メモ', memoIn),
      D.photo ? el('p', { class: 'muted small' }, '写真を付けました ✓') : null,
      err, el('div', { class: 'k3-foot' }, send, el('button', { type: 'button', class: 'k3-b', onclick: () => sideClose() }, 'やめる'))];
    sideOpen(`${HUB_ASKL[kind] || ''}の届け`, '管理する人に送ります', [el('div', { class: 'k3 k3-addf' }, ...kids)]);
    SIDE.dirty = () => touched;
  }
  /* 管理する人:みんなの届けを読む(済んだものは appadmin/adddone) */
  async function hubInboxLoad(force) {
    if (!U.canEdit || U.local || !U.db) { HUB.inbox = []; hubBadge(); return []; }
    if (!force && HUB.inAt && Date.now() - HUB.inAt < 30000) return HUB.inbox;
    const dn = await U.db.doc('appadmin/adddone').get().then((s) => (s.exists ? (s.data().ids || {}) : {}), () => ({}));
    HUB.done = dn;
    const dir = { ...(CH.dir || {}) }, out = [];
    await Promise.all(Object.keys(dir).filter((uid) => uid !== U.id).map(async (uid) => {
      try {
        const s = await U.db.collection(`team/${uid}/adds`).get();
        for (const d of s.docs) {
          const v = d.data() || {}, id = String(v.id || d.id);
          if (!HUB_ASKL[v.kind] || dn[uid + ':' + id]) continue;
          out.push({ id, uid, kind: v.kind, at: String(v.at || ''), name: hubS(v.name || (dir[uid] && dir[uid].name), 40), data: v.data && typeof v.data === 'object' ? v.data : {} });
        }
      } catch { /* 読めない人は飛ばす */ }
    }));
    out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    HUB.inbox = out; HUB.inAt = Date.now(); hubBadge(); return out;
  }
  /* 今の人が、その届けを足せるか(お金の表を開けない人には出さない) */
  const hubCan = (k) => (['in', 'pay', 'bal'].includes(k) ? hubMoneyOk(k) : k === 'cash' ? hubSheetOk('cash', 'シート1') : k === 'petty' ? hubSheetOk('petty', '小口現金管理表') : !!U.canEdit);
  const hubMine = () => HUB.inbox.filter((x) => hubCan(x.kind));
  function hubBadge() {
    const n = hubMine().length;
    $$('[data-rec]').forEach((b) => { if (n) { b.setAttribute('data-hubn', n > 99 ? '99+' : String(n)); b.setAttribute('aria-label', `足す(届いた登録 ${n}件)`); } else { b.removeAttribute('data-hubn'); b.removeAttribute('aria-label'); } });
  }
  async function hubMark(it) {
    const ids = { ...HUB.done, [it.uid + ':' + it.id]: Date.now() }, cut = Date.now() - 180 * 864e5;
    for (const [k, v] of Object.entries(ids)) if (Number(v) < cut) delete ids[k];
    HUB.done = ids; HUB.inbox = HUB.inbox.filter((x) => !(x.uid === it.uid && x.id === it.id)); hubBadge();
    try { await U.db.doc('appadmin/adddone').set({ ids }); } catch { toast('「済」を残せませんでした。次に開いたとき、もう一度出ることがあります。'); }
  }

  /* ---------- AI:1行の文・写真から、種類と中身を決める ---------- */
  const HUB_KIND_L = { todo: 'タスク', cal: '予定', memo: 'メモ', kyaku: '顧客', in: '入金', pay: '支払', cash: '現金', petty: '小口', genba: '現場', kouji: '工事', hachu: '発注', kyushoku: '求職者', num: '営業の記録', bal: '残高' };
  function hubNorm(r, tiles) {
    const ok = new Set(tiles.map((t) => t.k));
    const o = r && typeof r === 'object' ? r : {};
    const kind = ok.has(String(o.kind)) ? String(o.kind) : 'memo';
    const d = toYmd(o.date) || (/^\d{4}-\d{2}-\d{2}$/.test(String(o.date || '')) ? String(o.date) : '');
    const tm = (v) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(v || '')); return m && +m[1] < 24 && +m[2] < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : ''; };
    const amt = Math.round(Math.abs(Number(String(o.amount == null ? '' : o.amount).replace(/[^\d.]/g, '')) || 0));
    return { kind, title: hubS(o.title, 100), who: hubS(o.who, 80), amount: amt > 0 && amt < 1e11 ? amt : 0, date: d, time: tm(o.time), end: tm(o.end), tel: hubS(o.tel, 20), item: hubS(o.item, 40), where: hubS(o.where, 100), memo: hubS(o.memo, 600), inout: o.inout === 'in' ? 'in' : 'out' };
  }
  /* AIが使えないとき:文の形から決める */
  function hubGuess(text, tiles) {
    const s = String(text || '').normalize('NFKC'), has = (k) => tiles.some((t) => t.k === k);
    /* 「明日10時 〜」:時刻を先にぬいてから、日を読む */
    const tm = /(\d{1,2})\s*(?::|時)\s*(\d{1,2}|半)?\s*分?(?:から|~|〜)?/.exec(s);
    const okT = tm && +tm[1] < 24;
    const s2 = okT ? `${s.slice(0, tm.index)} ${s.slice(tm.index + tm[0].length)}`.replace(/\s+/g, ' ').trim() : s, p = parseWhen(s2);
    const m = /([\d,.]+)\s*(万)?\s*円/.exec(s) || /([\d,.]+)\s*(万)/.exec(s);
    const amount = m ? Math.round(Number(m[1].replace(/,/g, '')) * (m[2] ? 10000 : 1)) || 0 : 0;
    let kind = 'todo';
    if (amount && /払|支払|振込|振り込|請求|経費|購入|買/.test(s) && has('pay')) kind = 'pay';
    else if (amount && /入金|売上|回収|もらう|受け取/.test(s) && has('in')) kind = 'in';
    else if (/現金/.test(s) && has('cash')) kind = 'cash';
    else if (/^メモ|覚え/.test(s)) kind = 'memo';
    else if (okT) kind = 'cal';
    const time = kind === 'cal' && okT ? `${tm[1].padStart(2, '0')}:${tm[2] === '半' ? '30' : String(tm[2] || '0').padStart(2, '0')}` : '';
    const date = p.due || (kind === 'cal' ? today() : '');
    return { kind, title: hubS(kind === 'cal' || p.due ? p.text : s, 100), who: '', amount, date, time, end: '', tel: '', item: '', where: '', memo: '', inout: 'out' };
  }
  async function hubAI(text, img, tiles) {
    const s = await aiSampler(); if (!s) throw { code: 'no_ai' };
    if (img) { let lim = null; try { lim = await s.limits(); } catch { lim = null; } if (!lim || !lim.images) throw { code: 'no_image_ai' }; }
    const t = today(), wd = '日月火水木金土'[new Date().getDay()];
    const kinds = tiles.filter((x) => x.k !== 'num' && x.k !== 'bal').map((x) => `${x.k}(${HUB_KIND_L[x.k]}:${x.sub})`).join(', ');
    const prompt = [
      `会社の仕事ホームに登録する中身を決めます。今日は ${t}(${wd})です。`,
      img ? 'この写真(明細・レシート・請求書・名刺・メモなど)を読んでください。' : `次の文を読んでください:「${String(text).slice(0, 800)}」`,
      img && text ? `写した人のひとこと:「${String(text).slice(0, 300)}」` : '',
      `どこに登録するかを、次から1つ選ぶ:${kinds}`,
      '目安:レシート・領収書・請求書・振込の控え → pay(現金で払ったレシートは cash でもよい)。入金の明細・売上 → in。名刺 → kyaku。日時が決まった打ち合わせ・訪問 → cal。やること → todo。ほかは memo。',
      'JSONだけで答える:{"kind":"…","title":"短い名前(30字まで。支払なら何の代金か)","who":"相手の会社・お店・お客さまの名前","amount":円の数字(税込の合計。なければ0),"date":"YYYY-MM-DD(支払日・入金日・予定の日。なければ空)","time":"HH:MM(予定の始まり。なければ空)","end":"HH:MM","tel":"電話番号","item":"支払項目・勘定科目(例:材料費・交通費・消耗品)","where":"場所","memo":"そのほか大事なこと(品名・明細の要点・メールなど。100字まで)","inout":"in か out(現金のとき、入ったか出たか)"}',
      '読めない所は空にする。想像で書かない。',
    ].filter(Boolean).join('\n');
    const r = await s.json(prompt, { modelTier: 'default', ...(img ? { images: [img] } : {}) });
    return hubNorm(r, tiles);
  }
  /* 写真を小さくしてから読む(大きいままだと、送れないことがある) */
  async function hubShrink(file) {
    try {
      const b = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(b.width, b.height));
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k));
      c.getContext('2d').drawImage(b, 0, 0, c.width, c.height);
      const bl = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
      return bl ? new File([bl], 'scan.jpg', { type: 'image/jpeg' }) : file;
    } catch { return file; }
  }
  async function hubUpload(file) {
    try { const a = await window.claude.use('assets'); if (!a) return ''; const r = await a.upload(file); return (r && r.url) || ''; } catch { return ''; }
  }

  /* ---------- ＋の入口の画面 ---------- */
  function hubOpen(from) {
    if (!HUB.el) {
      HUB.el = el('dialog', { class: 'add-hub', id: 'addHub', 'aria-labelledby': 'ahTitle' });
      HUB.el.addEventListener('cancel', (e) => { e.preventDefault(); hubClose(); });
      HUB.el.addEventListener('click', (e) => { if (e.target === HUB.el) hubClose(); });
      HUB.el.__dirty = () => !!(HUB.el.querySelector('.ah-q') && HUB.el.querySelector('.ah-q').value.trim());
      (sheet.parentNode || document.body).appendChild(HUB.el);
    }
    HUB.res = null; HUB.photo = null; HUB.url = ''; HUB.busy = false;
    /* ＋の場所から開く */
    try {
      const r = from && from.getBoundingClientRect ? from.getBoundingClientRect() : null;
      if (r && r.width) { HUB.el.style.setProperty('--ox', `${Math.round(r.left + r.width / 2)}px`); HUB.el.style.setProperty('--oy', `${Math.round(r.top + r.height / 2)}px`); }
    } catch { /* なし */ }
    hubDraw();
    HUB.el.classList.remove('is-out');
    if (!HUB.el.open) { try { HUB.el.showModal(); } catch { HUB.el.setAttribute('open', ''); } }
    /* 位置は、開いてから(画面の中の場所)で合わせる */
    try { const d = HUB.el.getBoundingClientRect(), ox = parseFloat(HUB.el.style.getPropertyValue('--ox')), oy = parseFloat(HUB.el.style.getPropertyValue('--oy')); if (d.width && ox) HUB.el.style.transformOrigin = `${Math.round(ox - d.left)}px ${Math.round(oy - d.top)}px`; } catch { /* なし */ }
    if (U.canEdit) hubInboxLoad(false).then(() => { if (HUB.el.open && !HUB.res) hubInboxDraw(); }).catch(() => {});
  }
  function hubClose(fast) {
    if (!HUB.el || !HUB.el.open) return;
    if (HUB.stop) { const f = HUB.stop; HUB.stop = null; f(); }
    if (fast || matchMedia('(prefers-reduced-motion: reduce)').matches) { HUB.el.close(); return; }
    HUB.el.classList.add('is-out');
    setTimeout(() => { HUB.el.classList.remove('is-out'); if (HUB.el.open) HUB.el.close(); }, 170);
  }
  function hubGo(k, p, it) {
    const T = hubTiles().find((x) => x.k === k);
    if (!T) { toast('この種類は、ここからは足せません。'); return; }
    hubBump(k); hubClose(true);
    const done = it ? () => { hubMark(it); } : null;
    setTimeout(() => { try { T.run(p || {}, done, it || null); } catch { toast('開けませんでした。もう一度お試しください。'); } }, 60);
  }
  function hubDraw() {
    const box = HUB.el, tiles = hubTiles(), use = hubUse();
    const order = (a) => a.map((t, i) => [t, i]).sort((x, y) => (Number(use[y[0].k]) || 0) - (Number(use[x[0].k]) || 0) || x[1] - y[1]).map((x) => x[0]);
    const quick = order(tiles.filter((t) => t.quick)), work = order(tiles.filter((t) => !t.quick));
    let n = 0;
    const tile = (t) => el('button', { type: 'button', class: 'ah-t', style: `--i:${n++};--hc:${t.hue}`, onclick: (e) => { hubTap(); const b = e.currentTarget; b.classList.add('is-go'); setTimeout(() => hubGo(t.k, {}), 140); } },
      hubSvg(t.k), el('b', {}, t.label), t.ask ? el('small', { class: 'ah-ask' }, '届け') : null);
    const q = el('textarea', { class: 'ah-q', rows: '1', maxlength: '800', 'aria-label': 'AIにまかせる', placeholder: '例:明日10時に打合せ' });
    q.addEventListener('input', () => { q.style.height = 'auto'; q.style.height = `${Math.min(120, q.scrollHeight)}px`; });
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); goBtn.click(); } });
    const mic = el('button', { type: 'button', class: 'ah-mic', 'aria-label': '声で入れる', 'aria-pressed': 'false' }, hubSvg('mic', 'ah-i'));
    mic.addEventListener('click', async () => {
      hubTap();
      if (HUB.stop) { const f = HUB.stop; HUB.stop = null; f(); mic.setAttribute('aria-pressed', 'false'); return; }
      let d = null; try { d = await window.claude.use('dictation'); } catch { d = null; }
      if (!d) { toast('この端末では、声で入れられません。'); return; }
      const offs = [];
      try { const u = d.onFinal(({ text }) => { if (text) { q.value = (q.value ? q.value + ' ' : '') + String(text); q.dispatchEvent(new Event('input')); } }); if (typeof u === 'function') offs.push(u); } catch { /* なし */ }
      try { await d.start(); } catch { offs.forEach((f) => f()); toast('声を聞けませんでした。マイクの許可を見てください。'); return; }
      mic.setAttribute('aria-pressed', 'true');
      HUB.stop = async () => { try { await d.stop(); } catch { /* なし */ } offs.forEach((f) => f()); };
    });
    const goBtn = el('button', { type: 'button', class: 'ah-go', 'aria-label': 'AIで足す' }, hubSvg('send', 'ah-i'));
    goBtn.addEventListener('click', () => { const v = q.value.trim(); if (!v) { q.focus(); return; } hubTap(); hubRun(v, null); });
    const file = el('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
    file.addEventListener('change', () => { const f = file.files && file.files[0]; file.value = ''; if (f) hubRun(q.value.trim(), f); });
    const cam = el('button', { type: 'button', class: 'ah-cam', style: `--i:${n++}` }, hubSvg('cam', 'ah-ci'), el('span', {}, el('b', {}, '明細・レシートを撮る'), el('small', {}, 'AIが読んで、入れる所と中身を決めます')));
    cam.addEventListener('click', () => { hubTap(); file.click(); });
    box.replaceChildren(el('div', { class: 'ah-in' },
      el('div', { class: 'ah-h' }, el('span', { class: 'ah-plus', 'aria-hidden': 'true' }), el('h2', { id: 'ahTitle' }, '何を足しますか?'), el('button', { type: 'button', class: 'ah-x', 'aria-label': '閉じる', onclick: () => hubClose() }, '×')),
      el('div', { class: 'ah-inbox', hidden: true }),
      el('div', { class: 'ah-ai', style: `--i:${n++}` }, hubSvg('spark', 'ah-sp'), q, mic, goBtn),
      cam, file,
      el('div', { class: 'ah-res', hidden: true, 'aria-live': 'polite' }),
      el('div', { class: 'ah-secs' },
        el('h3', { class: 'ah-sh' }, 'よく使う'), el('div', { class: 'ah-grid' }, ...quick.map(tile)),
        work.length ? el('h3', { class: 'ah-sh' }, '仕事の登録') : null, work.length ? el('div', { class: 'ah-grid' }, ...work.map(tile)) : null,
        work.some((t) => t.ask) ? el('p', { class: 'ah-note' }, '「届け」の札は、管理する人に中身を送ります。登録は管理する人がします。') : null)));
    hubInboxDraw();
  }
  function hubInboxDraw() {
    const w = HUB.el && HUB.el.querySelector('.ah-inbox'); if (!w) return;
    const L = hubMine(); w.hidden = !L.length; if (!L.length) { w.replaceChildren(); return; }
    const row = (it) => {
      const d = it.data || {}, line = [HUB_KIND_L[it.kind], Number(d.amount) > 0 ? yen(Number(d.amount)) : '', d.who || d.title || ''].filter(Boolean).join(' ・ ');
      return el('div', { class: 'ah-ir' },
        el('button', { type: 'button', class: 'ah-io', onclick: () => { hubTap(); hubGo(it.kind, { ...d }, it); } }, hubSvg(it.kind, 'ah-ii'), el('span', {}, el('b', {}, line || HUB_KIND_L[it.kind]), el('small', {}, `${it.name || '社員'}さん ・ ${String(it.at).slice(5, 10).replace('-', '/')}${d.memo ? ' ・ ' + hubS(d.memo, 30) : ''}`))),
        el('button', { type: 'button', class: 'ah-idone', 'aria-label': '済みにする', title: '済みにする(登録しない)', onclick: () => { if (window.confirm('この届けを、登録しないで「済」にしますか?')) { hubMark(it); hubInboxDraw(); } } }, '済'));
    };
    w.replaceChildren(el('div', { class: 'ah-ih' }, hubSvg('inbox', 'ah-ii'), el('b', {}, `届いた登録 ${L.length}件`), el('small', {}, '押すと、中身の入った画面が開きます')), ...L.slice(0, 6).map(row), L.length > 6 ? el('p', { class: 'ah-note' }, `ほかに ${L.length - 6}件`) : null);
  }
  /* 文・写真を読む → 結果のカード */
  async function hubRun(text, file) {
    if (HUB.busy) return;
    const tiles = hubTiles(), res = HUB.el.querySelector('.ah-res'), secs = HUB.el.querySelector('.ah-secs');
    HUB.busy = true; HUB.el.classList.add('is-busy');
    let img = null, thumb = '';
    if (file) { img = await hubShrink(file); try { thumb = URL.createObjectURL(img); } catch { thumb = ''; } HUB.url = ''; HUB.photo = img; hubUpload(img).then((u) => { HUB.url = u; }); }
    res.hidden = false; secs.hidden = true;
    res.replaceChildren(el('div', { class: 'ah-scan' + (thumb ? ' has-img' : '') }, thumb ? el('img', { src: thumb, alt: '' }) : null, el('i', { class: 'ah-line', 'aria-hidden': 'true' }), el('p', {}, file ? 'AIが写真を読んでいます…' : 'AIが読んでいます…')));
    let r = null, note = '';
    try { r = await hubAI(text, img, tiles); }
    catch (e) {
      if (!file) { r = hubGuess(text, tiles); note = 'AIが使えなかったので、文の形から決めました。'; }
      else { r = { ...hubGuess(text || '', tiles), kind: tiles.some((t) => t.k === 'pay') ? 'pay' : 'memo', title: '' }; note = e && e.code === 'no_image_ai' ? 'この端末のAIは、写真を読めません。種類を選んで、中身を入れてください(写真は付けます)。' : 'AIが写真を読めませんでした。種類を選んで、中身を入れてください(写真は付けます)。'; }
    }
    HUB.busy = false; HUB.el.classList.remove('is-busy');
    if (!HUB.el.open) return;
    HUB.res = r; hubResDraw(note, thumb);
  }
  function hubResDraw(note, thumb) {
    const r = HUB.res, res = HUB.el.querySelector('.ah-res'), tiles = hubTiles(), T = tiles.find((t) => t.k === r.kind) || tiles[0];
    const rows = [['名前', r.title], ['相手', r.who], ['金額', r.amount ? yen(r.amount) : ''], ['日', r.date ? `${r.date.replace(/-/g, '/')}${r.time ? ' ' + r.time + (r.end ? '〜' + r.end : '') : ''}` : ''], ['項目', r.item], ['電話', r.tel], ['場所', r.where], ['メモ', r.memo]].filter((x) => x[1]);
    const back = () => { HUB.res = null; res.hidden = true; res.replaceChildren(); HUB.el.querySelector('.ah-secs').hidden = false; };
    res.replaceChildren(el('div', { class: 'ah-card', style: `--hc:${T.hue}` },
      el('div', { class: 'ah-ch' }, thumb ? el('img', { class: 'ah-th', src: thumb, alt: '写した写真' }) : hubSvg(T.k), el('div', {}, el('small', {}, 'AIの読み取り'), el('b', {}, `${T.label}として足します`))),
      rows.length ? el('dl', { class: 'ah-dl' }, ...rows.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])) : el('p', { class: 'muted small' }, '読み取れた中身はありません。次の画面で入れてください。'),
      note ? el('p', { class: 'ah-note' }, note) : null,
      el('button', { type: 'button', class: 'ah-ok', onclick: () => { hubTap(); hubGo(T.k, { ...r, photo: HUB.url || '' }); } }, T.ask ? `${T.label}の届けを書く` : `この中身で「${T.label}」を開く`),
      el('p', { class: 'ah-sub' }, 'ほかの種類にする'),
      el('div', { class: 'ah-chips' }, ...tiles.filter((t) => t.k !== T.k && t.k !== 'num').map((t) => el('button', { type: 'button', onclick: () => { hubTap(); HUB.res = { ...r, kind: t.k }; hubResDraw(note, thumb); } }, t.label))),
      el('button', { type: 'button', class: 'ah-back', onclick: back }, 'もどる')));
    if (HUB.photo && !HUB.url) hubUpload(HUB.photo).then((u) => { if (u) HUB.url = u; });
  }

  /* ---------- 工事・発注・現場・求職者:表の見出しから「足す」画面を作る ----------
     ・見出しは1行目。計算の式がある列・式があふれて入る列はさわらない。新しい行の式は、前の行の式からのばして付ける
     ・「(自動)」「〜を開く」の列は入れない(同じ字が続いていれば、前の行と同じ字を入れる)
     ・番号の列(〜ID・〜番号)は、次の番号を付ける
     ・書く前に、その行がまだ空いているか確かめる。空いていなければ止める */
  const GA_MK = /(-?\d+)/g;
  async function genSpec(k, tab) {
    try {
      const SR = window.__SR; if (!SR || !SR._t || !U.db || U.local) return null;
      const key = SR._t.tabKey(BOOKS[k].id, tab), base = 'appdata/g-sheets';
      const m = await U.db.doc(`${base}/f/${key}`).get(); if (!m.exists) return { f: [], spill: [] };
      const meta = m.data() || {};
      const parts = await Promise.all(Array.from({ length: meta.n || 0 }, (_, i) => U.db.doc(`${base}/f/${key}_${meta.g}_${i}`).get()));
      if (!parts.every((p) => p && p.exists)) return null;
      const j = JSON.parse(parts.map((p) => p.data().s || '').join(''));
      const s = j && j.f && Array.isArray(j.f.f) ? j.f : j && Array.isArray(j.f) ? j : { f: [] };
      return { f: s.f || [], spill: Array.isArray(s.spill) ? s.spill : [] };
    } catch { return null; }
  }
  /* 前の行の式を、新しい行へのばす。1行ごとに式がちがう(上の決まった範囲を指す)ときは、2行の差から決める */
  function genTpl(ents, c, L) {
    const at = (r) => ents.find((e) => e.c === c && e.r1 <= r && r <= e.r2);
    const eL = at(L); if (!eL) return null;
    if (eL.r1 < eL.r2) return eL.tpl;
    const eP = at(L - 1);
    if (!eP || eP.r1 !== eP.r2 || eL.tpl.replace(GA_MK, '#') !== eP.tpl.replace(GA_MK, '#')) return eL.tpl;
    const a = [...eL.tpl.matchAll(GA_MK)].map((m) => +m[1]), b = [...eP.tpl.matchAll(GA_MK)].map((m) => +m[1]);
    if (a.length !== b.length) return eL.tpl;
    let i = 0; return eL.tpl.replace(GA_MK, () => { const v = a[i] + (a[i] - b[i]); i++; return '' + v + ''; });
  }
  const genFx = (tpl, r) => tpl.replace(GA_MK, (_, o) => String(r + +o + 1));
  async function genRead(k, tab) {
    const [r, spec] = await Promise.all([gsCall('get_values', { spreadsheetId: BOOKS[k].id, range: qn(tab) }), genSpec(k, tab)]);
    const vals = ((r && r.values) || []).map((v) => (v || []).map((x) => (x == null ? '' : String(x))));
    const head = (vals[0] || []).map((h) => h.trim());
    let last = vals.length; while (last > 1 && !(vals[last - 1] || []).some((x) => x.trim())) last--;
    const data = vals.slice(1, last).filter((v) => v.some((x) => x.trim()));
    const N = last + 1, L = last - 1, W = head.length;
    const ents = (spec && spec.f) || [], spill = (spec && spec.spill) || [];
    const cols = head.map((h, c) => {
      const vs = data.map((v) => (v[c] || '').trim()), ne = vs.filter(Boolean), fill = data.length ? ne.length / data.length : 0;
      const uniqV = [...new Set(ne)], same = ne.length >= 3 && uniqV.length === 1 && ne.length === data.length ? uniqV[0] : '';
      const o = { c, h, fill, same, kind: 'in', type: 'text', opts: [] };
      if (!h) { o.kind = 'skip'; return o; }
      const tpl = L >= 1 ? genTpl(ents, c, L) : null;
      if (tpl) { o.kind = 'fx'; o.fx = genFx(tpl, N - 1); return o; }
      if (spill.some((s) => s[0] === c && s[1] <= N - 1 && N - 1 <= s[2]) || spill.some((s) => s[0] === c && s[1] <= L && L <= s[2])) { o.kind = 'skip'; return o; }
      if (/自動|開く|原票|リンク/.test(h)) { o.kind = same ? 'copy' : 'skip'; return o; }
      if (/(ID|ＩＤ|番号|No\.?)$/i.test(h) && ne.length >= 2) {
        const nums = ne.map((v) => /^(.*?)(\d+)$/.exec(v)).filter(Boolean);
        if (nums.length >= ne.length * 0.8) {
          const best = nums.reduce((a, m) => (+m[2] > +a[2] ? m : a), nums[0]);
          o.kind = 'id'; o.val = best[1] + String(+best[2] + 1).padStart(best[2].length, '0'); return o;
        }
      }
      const dateN = ne.filter((v) => toYmd(v)).length, numN = ne.filter((v) => /^-?[\d,]+(\.\d+)?$/.test(v)).length, avg = ne.length ? ne.reduce((a, v) => a + v.length, 0) / ne.length : 0;
      if (/日$|日付|期限|日時/.test(h) || (ne.length >= 3 && dateN / ne.length >= 0.6)) o.type = 'date';
      else if (/金額|額$|円|費$|価格|単価/.test(h) || (ne.length >= 3 && numN / ne.length >= 0.8)) o.type = 'num';
      else if (avg > 40) o.type = 'long';
      else if (ne.length >= 4 && uniqV.length <= 10 && avg <= 14) o.opts = uniqV;
      return o;
    });
    return { head, cols, N, W, rows: data.length, spec: !!spec };
  }
  async function genAdd(gk, pre, done, it) {
    const G = HUB_GEN[gk], k = G.book, tab = G.tab;
    pre = pre || {};
    sideOpen(`${G.label}を足す`, `会社の表「${BOOKS[k].name}」`, [el('p', { class: 'muted small' }, '表を読んでいます…')]);
    let g;
    try { g = await genRead(k, tab); } catch (e) { sideOpen(`${G.label}を足す`, '', [el('p', { class: 'k3-err', role: 'alert' }, gsMsg(e, k)), el('div', { class: 'k3-foot' }, el('button', { type: 'button', class: 'k3-b', onclick: () => sideClose() }, '閉じる'))]); return; }
    if (!g.head.length) { sideOpen(`${G.label}を足す`, '', [el('p', { class: 'k3-err' }, 'この表の見出しが読めませんでした。'), el('div', { class: 'k3-foot' }, el('button', { type: 'button', class: 'k3-b', onclick: () => sideClose() }, '閉じる'))]); return; }
    const ins = g.cols.filter((c) => c.kind === 'in'), V = {};
    let touched = false, busy = false;
    const titleC = ins.find((c) => c.type === 'text' && c.fill >= 0.8 && !/区分|状態|状況|担当|責任者/.test(c.h)) || ins.find((c) => c.type === 'text');
    const pick = (re, t) => ins.find((c) => re.test(c.h) && (!t || c.type === t));
    /* AI・届けから来た中身を、合いそうな列に入れる */
    const put = (c, v) => { if (c && v && V[c.c] == null) V[c.c] = String(v); };
    put(titleC, pre.who || pre.title);
    put(pick(/電話|TEL/i), pre.tel);
    put(pick(/日/, 'date'), pre.date);
    put(pick(/金額|額|円/, 'num'), pre.amount ? String(pre.amount) : '');
    put(pick(/メモ|備考|注意|詳細|内容|経緯/), hubMemo({ ...pre, memo: [pre.title && pre.title !== (V[titleC && titleC.c] || '') ? pre.title : '', pre.memo].filter(Boolean).join(' ') }, it));
    for (const c of ins) if (V[c.c] == null && c.same && c.type === 'text') V[c.c] = c.same;
    const err = el('p', { class: 'k3-err', role: 'alert', hidden: true });
    const field = (c) => {
      const set = (v) => { V[c.c] = v; touched = true; err.hidden = true; };
      let inp;
      if (c.type === 'long') { inp = el('textarea', { class: 'k3-in', rows: '3', maxlength: '2000', 'aria-label': c.h }, V[c.c] || ''); }
      else if (c.type === 'date') { inp = el('input', { class: 'k3-in', type: 'date', 'aria-label': c.h, value: toYmd(V[c.c]) || '' }); }
      else {
        inp = el('input', { class: 'k3-in', type: 'text', autocomplete: 'off', 'aria-label': c.h, maxlength: '300', value: V[c.c] || '', ...(c.type === 'num' ? { inputmode: 'numeric' } : {}) });
        if (c.opts.length) { const id = 'gaOp' + c.c; inp.setAttribute('list', id); box.append(el('datalist', { id }, ...c.opts.map((v) => el('option', { value: v })))); }
      }
      inp.addEventListener('input', () => set(inp.value));
      return el('label', { class: 'k3-f' }, el('span', { class: 'k3-lb' }, c.h + (c === titleC ? '(必須)' : '')), inp);
    };
    const box = el('div', { class: 'k3 k3-addf ga-form' });
    const main = ins.filter((c) => c === titleC || c.fill >= 0.5 || V[c.c]).slice(0, 7), rest = ins.filter((c) => !main.includes(c));
    const idC = g.cols.find((c) => c.kind === 'id'), auto = g.cols.filter((c) => c.kind === 'fx' || c.kind === 'copy' || c.kind === 'spill').length;
    const save = el('button', { type: 'button', class: 'k3-b pri' }, '足す');
    save.addEventListener('click', async () => {
      if (busy) return;
      const tv = titleC ? String(V[titleC.c] || '').trim() : '';
      if (titleC && !tv) { err.textContent = `「${titleC.h}」を入れてください。`; err.hidden = false; return; }
      busy = true; save.disabled = true; save.textContent = '足しています…';
      try {
        const id = BOOKS[k].id, r0 = await genRead(k, tab);
        if (r0.N !== g.N || r0.head.join('\t') !== g.head.join('\t')) { g = r0; throw { code: 'moved2' }; }
        const row = g.cols.map((c) => {
          if (c.kind === 'fx') return c.fx;
          if (c.kind === 'copy') return cellVal(c.same);
          if (c.kind === 'id') return c.val;
          if (c.kind !== 'in') return null;
          const v = String(V[c.c] == null ? '' : V[c.c]).trim(); if (!v) return null;
          if (c.type === 'date') return toYmd(v) ? slashD(toYmd(v)) : cellVal(v);
          if (c.type === 'num') { const n = Number(v.normalize('NFKC').replace(/[,円¥\s]/g, '')); return Number.isFinite(n) && v.trim() ? String(n) : cellVal(v); }
          return cellVal(v);
        });
        /* 空いた欄をとばして、つながった所ごとに書く(計算の欄を消さない) */
        let c = 0;
        while (c < row.length) {
          if (row[c] == null) { c++; continue; }
          let e2 = c; while (e2 + 1 < row.length && row[e2 + 1] != null) e2++;
          await gsCall('update_values', { spreadsheetId: id, range: `${qn(tab)}!${colA(c + 1)}${g.N}:${colA(e2 + 1)}${g.N}`, values: [row.slice(c, e2 + 1)] });
          c = e2 + 1;
        }
      } catch (e) {
        busy = false; save.disabled = false; save.textContent = '足す';
        err.textContent = e && e.code === 'moved2' ? 'ほかの人が先に行を足していました。もう一度「足す」を押してください。' : gsMsg(e, k); err.hidden = false; return;
      }
      touched = false; const key = shKey(k, tab); if (SH[key]) SH[key].at = 0;
      sideClose(true); toast(`「${G.label}」に足しました${titleC ? `(${String(V[titleC.c]).slice(0, 20)})` : ''}`);
      if (done) { try { done(true); } catch { /* なし */ } }
      if (typeof gScanSoon === 'function') gScanSoon();
    });
    const moreBox = rest.length ? el('details', { class: 'ga-more' }, el('summary', {}, `ほかの欄も入れる(${rest.length})`), ...rest.map(field)) : null;
    box.append(
      idC ? el('p', { class: 'muted small' }, `${idC.h}:${idC.val}(自動で付けます)`) : null,
      ...main.map(field), moreBox,
      auto ? el('p', { class: 'muted small' }, `計算の欄(${auto}か所)は、表の決まりで自動で入ります。`) : null,
      err, el('div', { class: 'k3-foot' }, save, el('button', { type: 'button', class: 'k3-b', onclick: () => sideClose() }, 'やめる')));
    sideOpen(`${G.label}を足す`, `会社の表「${BOOKS[k].name}」${it ? ` ・ ${it.name || '社員'}さんの届け` : ''}`, [box]);
    SIDE.dirty = () => touched;
    if (it || pre.title || pre.who) touched = true;
    setTimeout(() => { try { const f = box.querySelector('input,textarea'); if (f && !matchMedia('(max-width: 899.98px)').matches) f.focus({ preventScroll: true }); } catch { /* なし */ } }, 60);
  }
  /* 管理する人:届いた登録の数を、＋に出す(はじめは少し待ってから。あとは5分ごと) */
  setTimeout(() => { hubInboxLoad(true).catch(() => {}); }, 9000);
  setInterval(() => { if (!document.hidden && U.canEdit) hubInboxLoad(true).catch(() => {}); }, 300000);
