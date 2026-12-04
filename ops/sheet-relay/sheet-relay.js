/* ---- parts/05-sheet-relay.js ---- */
/* 表の取次ぎ:会社のGoogleスプレッドシートを、持ち主のアカウントを通して、みんなが使えるようにする。
   claude.ai のコネクタは「見ている人の」Googleアカウントで動く。だから持ち主以外の人は、持ち主の表を直接は読めない。
   - 持ち主の画面(取次ぎ役):みんなが使う表の写しを、このページの置き場(db)に置く。みんなが書いた分(書き込みの札)を、本物の表に書く。
   - ほかの人の画面:表を読む・書くかわりに、写しを読み、書き込みの札を置く(Googleのコネクタは要らない)。
   - 置き場:みんなの表は appdata/g-sheets(メンバーが読み書き)、お金・法務の表は mgmt/sheets(管理する人だけ)。
   - 写しが新しくなるのは、持ち主の画面が開いている間(2分ごと・だれかが書いたとき)。
   置き場が正本のとき(sysconf/relay の mode:'db'。2026-12-04 v9):
   - Googleの表は使わない。みんなの書き込み(札)は、置き場の写しに直接たたみこむ。たたむのは、管理する人か持ち主の画面(どれか1つ)。
   - 切り替えた直後に1回だけ、持ち主の画面が表と最後の突き合わせをする(synced)。それまでは、たたまない。
   - 住所・生年月日などの列は、写しには入れない。持ち主が書いた値は、持ち主だけの置き場(mgmt/sheets/p)に置く。 */
(function () {
  'use strict';
  const SERVER = 'Google Sheets';
  const books = (window.__SITE && window.__SITE.books) || {};
  const ADM_KEYS = ['nyukin', 'pay', 'law', 'naiyo', 'bal', 'loan', 'cash', 'petty', 'ailog'];
  const ALL_SIDS = [...new Set(Object.values(books).filter((x) => typeof x === 'string' && x))];
  const admSids = new Set(ADM_KEYS.map((k) => books[k]).filter((x) => typeof x === 'string' && x));
  const BASE = { sh: 'appdata/g-sheets', adm: 'mgmt/sheets' };
  const TIERS = ['sh', 'adm'];
  /* お金のタブ:表はみんなが使うが、このタブだけは持ち主の置き場(mgmt)に写す(2026-12-04) */
  const ADM_TABS = new Set([[books.reform, ['お金', '出金記録', '顧客への支払']]].flatMap(([s, ts]) => (typeof s === 'string' && s ? ts.map((t) => s + '\n' + t) : [])));
  /* 社労士向けの帳票(住所・生年月日などが入る)は、持ち主の置き場にだけ写す。社員の画面では、読まない・書かない(2026-12-04) */
  const isReportTab = (sid, tab) => typeof books.kintai === 'string' && !!books.kintai && sid === books.kintai && typeof tab === 'string' && /^【社労士】/.test(tab);
  const tierOf = (sid, tab) => (admSids.has(sid) || (tab != null && (ADM_TABS.has(sid + '\n' + tab) || isReportTab(sid, tab))) ? 'adm' : 'sh');
  /* 写しに入れない列(暗証番号など)。見出しで決める。写しでは空にし、写しから書き戻すときは、空で本物を消さない */
  const HIDE_COL = /^PIN$|暗証|パスワード/i;
  const HIDE = new Map(); /* 表のタブ → 隠す列(0から) */
  /* タブだけで隠す列:勤怠の従業員マスタの、住所・生年月日など(社員どうしで見せない個人の情報) */
  const HIDE_TAB = new Map([[books.kintai, '従業員マスタ', /^(生年月日|性別|住所|退職事由|マイナンバー|個人番号|基礎年金番号|口座.*)$/]].filter(([s]) => typeof s === 'string' && s).map(([s, t, re]) => [s + '\n' + t, re]));
  const hideCols = (head, sid, tab) => { const re2 = HIDE_TAB.get(sid + '\n' + tab); return (Array.isArray(head) ? head : []).map((h, i) => (HIDE_COL.test(norm(h)) || (re2 && re2.test(norm(h))) ? i : -1)).filter((i) => i >= 0); };
  const CHUNK = 60000;
  const CYCLE_MS = 2 * 60e3, TITLES_MS = 30 * 60e3, HOT_MS = 3 * 60e3, COLD_MS = 60 * 60e3, MAX_READS = 24, MAX_JSON = 4e6;

  /* --- 小さな道具 --- */
  function h32(s, seed) { let h = seed >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }
  const hash = (s) => h32(s, 2166136261).toString(36) + h32(s, 3301178299).toString(36);
  const tabKey = (sid, tab) => 'k' + hash(sid + '\n' + tab);
  const sidKey = (sid) => 's' + hash(sid);
  let seq = 0;
  const opId = () => Date.now().toString(36).padStart(9, '0') + '-' + (seq++).toString(36) + Math.random().toString(36).slice(2, 7);
  const str = (v) => (v == null ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v));
  const unq = (v) => { const s = str(v); return s.charAt(0) === "'" ? s.slice(1) : s; };
  const norm = (v) => unq(v).normalize('NFKC').trim();
  const q = (t) => `'${String(t).replace(/'/g, "''")}'`;
  const colN = (a) => { let n = 0; for (const ch of String(a).toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n; };
  const colA = (n) => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  const fail = (code, message) => { const e = new Error(message || code); e.code = code; return e; };
  /* 取次ぎ役の札の版。出すたびに1つ上げる。古い版の画面は、この札を見ると止まる */
  const REV = 10;
  /* 正本の切り替え:sysconf/relay {mode:'db', synced} (書けるのは管理する人だけ) */
  const MODE = { v: null, doc: {} };
  let modeP = null;
  function modeNow() {
    if (!modeP) {
      modeP = (async () => {
        const M = await me();
        if (!M) { MODE.v = 'sheets'; return; }
        await new Promise((res) => {
          let first = true;
          const done = () => { if (first) { first = false; res(); } };
          try {
            M.db.doc('sysconf/relay').onSnapshot((snap) => { const d = snap && snap.exists ? snap.data() : null; MODE.doc = d || {}; MODE.v = d && d.mode === 'db' ? 'db' : 'sheets'; done(); }, () => { MODE.v = MODE.v || 'sheets'; done(); });
          } catch { MODE.v = 'sheets'; done(); }
          setTimeout(() => { MODE.v = MODE.v || 'sheets'; done(); }, 20000);
        });
      })();
    }
    return modeP.then(() => MODE.v);
  }
  const dbMode = () => MODE.v === 'db';
  /* keep に入れた表(計算式で動く表)は、まだGoogleの表が正本 */
  const dbSid = (sid) => dbMode() && !((MODE.doc && Array.isArray(MODE.doc.keep) && MODE.doc.keep) || []).includes(sid);
  const dbReady = (sid) => !!(MODE.doc && MODE.doc.synced) && (sid == null ? dbMode() : dbSid(sid));

  /* 'シート名'!A1:F9 を読む(A1:A、A10:Z、B2、シート名だけ も) */
  function parseRange(range) {
    const s = String(range || '');
    let tab = '', i = 0;
    if (s.charAt(0) === "'") {
      i = 1;
      while (i < s.length) { if (s[i] === "'") { if (s[i + 1] === "'") { tab += "'"; i += 2; continue; } i++; break; } tab += s[i++]; }
    } else { const k = s.indexOf('!'); tab = k < 0 ? s : s.slice(0, k); i = k < 0 ? s.length : k; }
    const rest = s.slice(i).replace(/^!/, '');
    let r1 = 1, c1 = 1, r2 = Infinity, c2 = Infinity;
    if (rest) {
      const m = /^([A-Za-z]*)(\d*)(?::([A-Za-z]*)(\d*))?$/.exec(rest);
      if (!m) throw fail('tool_error', '表の範囲を読めませんでした:' + rest);
      c1 = m[1] ? colN(m[1]) : 1; r1 = m[2] ? Number(m[2]) : 1;
      if (rest.indexOf(':') >= 0) { c2 = m[3] ? colN(m[3]) : Infinity; r2 = m[4] ? Number(m[4]) : Infinity; }
      else { c2 = m[1] ? c1 : Infinity; r2 = m[2] ? r1 : Infinity; }
    }
    return { tab, r1, c1, r2, c2 };
  }
  const lastRow = (rows) => { let n = rows.length; while (n > 0 && !(rows[n - 1] || []).some((v) => str(v) !== '')) n--; return n; };
  function readGrid(rows, R) {
    const out = [];
    const end = Math.min(R.r2, rows.length);
    for (let r = R.r1 - 1; r < end; r++) {
      const row = (rows[r] || []).slice(R.c1 - 1, R.c2 === Infinity ? undefined : R.c2).map(str);
      while (row.length && row[row.length - 1] === '') row.pop();
      out.push(row);
    }
    while (out.length && !out[out.length - 1].length) out.pop();
    return out;
  }
  function putCell(rows, r, c, v) { while (rows.length <= r) rows.push([]); const row = rows[r] = (rows[r] || []).slice(); while (row.length <= c) row.push(''); row[c] = v; }
  function writeGrid(rows, R, values) {
    (values || []).forEach((vr, i) => (vr || []).forEach((v, j) => { if (v === null || v === undefined) return; putCell(rows, R.r1 - 1 + i, R.c1 - 1 + j, unq(v)); }));
  }
  function appendGrid(rows, R, values) { writeGrid(rows, { r1: lastRow(rows) + 1, c1: R.c1 }, values); }
  function clearGrid(rows, R) {
    const end = Math.min(R.r2, rows.length);
    for (let r = R.r1 - 1; r < end; r++) { const row = rows[r]; if (!row) continue; const ce = Math.min(R.c2, row.length); for (let c = R.c1 - 1; c < ce; c++) if (row[c] !== '') putCell(rows, r, c, ''); }
  }
  function applyOp(rows, op) {
    const R = parseRange(op.range);
    if (op.tool === 'update_values') writeGrid(rows, R, op.values);
    else if (op.tool === 'append_values') appendGrid(rows, R, op.values);
    else if (op.tool === 'batch_clear_values') clearGrid(rows, R);
    /* 持ち主の画面が計算した値(持ち主だけのタブを使う式)。式はそのまま */
    else if (op.tool === 'calc_values') for (const x of op.values || []) if (Array.isArray(x)) putCell(rows, x[0], x[1], str(x[2]));
  }
  /* 書く行の「その行らしさ」(書かない欄の、空でない値を2つまで)。取次ぎ役が、本物の表の同じ行か確かめるのに使う */
  function guardOf(rows, R, values) {
    const g = [];
    const n = (values || []).length, w = Math.max(0, ...(values || []).map((r) => (r || []).length));
    for (let i = 0; i < n && g.length < 400; i++) {
      const r = R.r1 - 1 + i, row = rows[r] || [];
      let k = 0;
      for (let c = 0; c < row.length && k < 2; c++) { if (c >= R.c1 - 1 && c < R.c1 - 1 + w) continue; if (norm(row[c])) { g.push([r + 1, c + 1, str(row[c])]); k++; } }
    }
    return g;
  }
  function chunks(rows) {
    const out = []; let cur = [], len = 0;
    for (const r of rows) { const l = JSON.stringify(r).length + 1; if (cur.length && len + l > CHUNK) { out.push(cur); cur = []; len = 0; } cur.push(r); len += l; }
    if (cur.length || !out.length) out.push(cur);
    return out;
  }
  const payloadOf = (r) => { let p = r && (r.payload !== undefined ? r.payload : r.structuredContent); if (typeof p === 'string') { try { p = JSON.parse(p); } catch { return null; } } if (p && typeof p === 'object' && p.content && typeof p.content === 'object' && !Array.isArray(p.content)) return p.content; return p; };
  const cleanRows = (values) => { const rows = (values || []).map((r) => (r || []).map(str)); rows.length = lastRow(rows); return rows; };

  /* --- 置き場 --- */
  let meP = null;
  function me() {
    if (meP) return meP;
    meP = (async () => {
      const c = window.claude;
      if (!c || typeof c.use !== 'function') return null;
      const [db, user] = await Promise.all([c.use('db'), c.use('user')].map((p) => Promise.resolve(p).catch(() => null)));
      if (!db || !user) return null;
      let id = null, name = '', owner = false, admin = false;
      try { id = await user.id(); } catch { id = null; }
      if (!id) return null;
      try { name = (await user.name()) || ''; } catch { name = ''; }
      try { const m = typeof user.me === 'function' ? await user.me() : null; owner = !!(m && m.isOwner); } catch { owner = false; }
      try { admin = !!(await user.canEdit()); } catch { admin = false; }
      return { db, id, name, owner, admin };
    })();
    meP.then((v) => { if (!v) meP = null; });
    return meP;
  }
  const denied = (e) => /permission|denied|forbidden|not_allowed|not.?found|unauth/i.test(String((e && (e.code || e.message)) || e));
  /* 読めない・書けないわけを決める。会社の表(sh)で断られたら、その人の招待が「見るだけ」(書きこめない)。お金の表(adm)なら、持ち主だけの表 */
  const noRole = (tier) => fail(tier === 'sh' ? 'relay_role' : 'relay_denied');
  async function classify(M, tier, e) {
    if (denied(e)) return noRole(tier);
    if (tier !== 'sh') return fail('server_unavailable');
    /* わけが分からないときは、いつもある札(取次ぎ役の印)を読んでみる。読めなければ「見るだけ」の人 */
    try { const s = await M.db.doc(`${BASE.sh}/x/lease`).get(); return s && s.exists ? fail('server_unavailable') : fail('relay_role'); }
    catch (e2) { return denied(e2) ? fail('relay_role') : fail('server_unavailable'); }
  }
  const KEEP = ['relay_denied', 'relay_role'];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ================= ほかの人の画面:写しを読む・札を置く ================= */
  const C = new Map();
  /* 写し1つ(表の1つのタブ、または表のタブの一覧)を見はる */
  function watch(M, tier, key, docPath, make) {
    let ent = C.get(key);
    if (ent) return ent.ready;
    ent = { tier, key, meta: undefined, base: null, ops: new Map(), err: null, g: -1 };
    C.set(key, ent);
    const B = BASE[tier];
    let gotMeta = false, gotOps = false, done;
    ent.ready = new Promise((r) => { done = r; });
    const check = () => { if (gotMeta && gotOps) done(); };
    const loadBase = async (meta) => {
      if (!meta || meta.err) { ent.base = null; ent.g = -1; return; }
      if (meta.rows) { ent.base = meta.rows; ent.g = meta.g; return; }
      if (meta.g === ent.g) return;
      for (let tries = 0; tries < 3; tries++) {
        try {
          const parts = await Promise.all(Array.from({ length: meta.n || 0 }, (_, i) => M.db.doc(`${B}/${meta.v === 2 ? 'c' : 't'}/${key}_${meta.g}_${i}`).get()));
          if (parts.every((p) => p.exists)) { ent.base = parts.flatMap((p) => p.data().rows || []); ent.g = meta.g; return; }
        } catch (e) { if (denied(e)) { ent.err = noRole(tier); return; } }
        await new Promise((r) => setTimeout(r, 1500));
        const s = await M.db.doc(docPath).get().catch(() => null);
        if (s && s.exists) meta = s.data();
      }
    };
    try {
      ent.unMeta = M.db.doc(docPath).onSnapshot(async (s) => {
        const meta = s && s.exists ? s.data() : null;
        ent.meta = meta;
        if (make === 'tab') await loadBase(meta); else ent.base = meta ? meta.titles || [] : null;
        gotMeta = true; check();
      }, (e) => { classify(M, tier, e).then((er) => { ent.err = ent.err && KEEP.includes(ent.err.code) ? ent.err : er; gotMeta = true; gotOps = true; check(); }); });
      ent.unOps = M.db.collection(`${B}/o`).where('k', '==', key).onSnapshot((s) => {
        const next = new Map();
        for (const d of s.docs) next.set(d.id, d.data());
        for (const [id, o] of ent.ops) if (o._local && !next.has(id) && Date.now() - o.at < 20000) next.set(id, o);
        ent.ops = next; gotOps = true; check();
      }, (e) => { if (denied(e)) ent.err = noRole(tier); gotOps = true; check(); });
    } catch (e) { ent.err = fail('relay_wait'); done(); }
    setTimeout(() => { if (!gotMeta || !gotOps) { ent.err = ent.err || fail('timeout'); done(); } }, 15000);
    return ent.ready.then(() => { if (ent.err && !KEEP.includes(ent.err.code)) { const e = ent.err; C.delete(key); try { ent.unMeta && ent.unMeta(); ent.unOps && ent.unOps(); } catch { /* なし */ } throw e; } });
  }
  const pending = (ent) => [...ent.ops.entries()].filter(([id, o]) => o && o.st !== 'failed' && !((ent.meta && ent.meta.done) || []).includes(id)).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, o]) => o);
  const wantSent = new Set();
  async function want(M, tier, key, sid, tab) {
    if (wantSent.has(key)) return; wantSent.add(key);
    try { await M.db.doc(`${BASE[tier]}/w/${key}`).set({ sid, tab: tab == null ? '' : tab, at: Date.now(), by: M.id }); } catch { wantSent.delete(key); }
  }
  /* 置き場が一時的に答えないときは、少し待って2回まで読み直す(人に「読み込み直す」を押させない) */
  async function watchR(M, tier, key, docPath, make) {
    for (let i = 0; ; i++) {
      try { return await watch(M, tier, key, docPath, make); }
      catch (e) { if (i >= 2 || !e || e.code !== 'server_unavailable') throw e; await sleep(i ? 4000 : 1500); }
    }
  }
  async function tabState(M, sid, tab) {
    const tier = tierOf(sid, tab), key = tabKey(sid, tab);
    await watchR(M, tier, key, `${BASE[tier]}/t/${key}`, 'tab');
    const ent = C.get(key);
    if (!ent) throw fail('timeout');
    if (ent.err) throw ent.err;
    if (ent.meta && ent.meta.err) throw fail('tool_error', ent.meta.err);
    const ops = pending(ent);
    if (!ent.base && !dbReady(sid)) { await want(M, tier, key, sid, tab); throw fail('relay_wait'); }
    const rows = (ent.base || []).map((r) => r.slice());
    for (const o of ops) { try { applyOp(rows, o); } catch { /* 読めない札は飛ばす */ } }
    if (ent.meta && Date.now() - (ent.meta.at || 0) > 6 * 3600e3 && !dbReady(sid)) want(M, tier, key, sid, tab);
    if (M.owner && dbReady(sid)) await sideFill(M, key, sid, tab, rows);
    return { ent, rows, tier, key };
  }
  async function titleState(M, sid) {
    const tier = tierOf(sid), key = sidKey(sid);
    await watchR(M, tier, key, `${BASE[tier]}/s/${key}`, 'titles');
    const ent = C.get(key);
    if (!ent) throw fail('timeout');
    if (ent.err) throw ent.err;
    const titles = (ent.base || []).map((t) => ({ id: t.id, title: t.title }));
    for (const o of pending(ent)) if (o.tool === 'update_spreadsheet' && !titles.some((t) => t.title === o.tab)) titles.push({ id: -1, title: o.tab });
    if (!ent.base && !titles.length && !dbReady(sid)) { await want(M, tier, key, sid, null); throw fail('relay_wait'); }
    return { ent, titles, tier, key };
  }
  async function putOp(M, st, op) {
    const id = opId(), B = BASE[st.tier];
    const doc = { k: st.key, sid: op.sid, tab: op.tab, tool: op.tool, range: op.range || '', values: op.values || null, g: op.g || [], by: M.id, who: M.name || '', at: Date.now(), st: 'new' };
    if (JSON.stringify(doc).length > 150000) throw fail('too_big', '一度に書く量が多すぎます。');
    try { await M.db.doc(`${B}/o/${id}`).set(doc); }
    catch (e) { throw await classify(M, st.tier, e); }
    st.ent.ops.set(id, { ...doc, _local: true });
    return id;
  }
  /* 持ち主だけの列の置き場(mgmt/sheets/p/<タブ>):{ m: { 1列目の値: { 列番号: 値 } } } */
  const privCols = (head, sid, tab) => { const re2 = HIDE_TAB.get(sid + '\n' + tab); return re2 ? (Array.isArray(head) ? head : []).map((h, i) => (re2.test(norm(h)) ? i : -1)).filter((i) => i >= 0) : []; };
  const SIDE = new Map();
  async function sideGet(M, key) {
    const c = SIDE.get(key);
    if (c && Date.now() - c.at < 20000) return c.m;
    let m = {};
    try { const snap = await M.db.doc(`${BASE.adm}/p/${key}`).get(); m = (snap && snap.exists && snap.data().m) || {}; } catch { m = {}; }
    SIDE.set(key, { at: Date.now(), m });
    return m;
  }
  async function sideFill(M, key, sid, tab, rows) {
    const pc = privCols(rows[0], sid, tab);
    if (!pc.length) return;
    const m = await sideGet(M, key);
    for (let r = 1; r < rows.length; r++) { const id = norm((rows[r] || [])[0]); const v = id && m[id]; if (v) for (const c of pc) if (v[c] != null && str(v[c]) !== '') putCell(rows, r, c, str(v[c])); }
  }
  async function sidePut(M, key, items) {
    if (!items.length) return;
    const ref = M.db.doc(`${BASE.adm}/p/${key}`);
    const snap = await ref.get().catch(() => null);
    const m = { ...((snap && snap.exists && snap.data().m) || {}) }; /* 読んだ物は書きかえない(置き場によっては書きかえられない) */
    for (const [id, c, v] of items) { if (!id) continue; m[id] = { ...(m[id] || {}), [c]: str(v) }; }
    await ref.set({ k: key, m, at: Date.now() });
    SIDE.set(key, { at: Date.now(), m });
  }
  /* 置き場が正本のとき:書く値から、持ち主だけの列を抜く。持ち主の値は、持ち主だけの置き場へ。ほかの人の値は置かない */
  async function stripPrivate(M, st, sid, R, tool, values) {
    const head = st.rows[0] || (R.r1 === 1 ? values[0] : null);
    const hc = hideCols(head, sid, R.tab), pc = privCols(head, sid, R.tab);
    if (!hc.length) return values;
    const c0 = R.c1 - 1, items = [];
    const base = tool === 'append_values' ? lastRow(st.rows) : R.r1 - 1;
    const out = values.map((row, i) => {
      const r = base + i;
      if (r === 0 || !Array.isArray(row)) return row;
      const id = norm(c0 === 0 ? row[0] : (st.rows[r] || [])[0]);
      return row.map((v, j) => {
        const c = c0 + j;
        if (!hc.includes(c)) return v;
        if (v != null && str(v) !== '' && M.owner && pc.includes(c)) items.push([id, c, v]);
        return v == null ? v : '';
      });
    });
    if (M.owner) await sidePut(M, tabKey(sid, R.tab), items);
    return out;
  }
  async function relayCall(M, tool, input) {
    const sid = String((input && input.spreadsheetId) || '');
    if (!sid) throw fail('tool_error', 'spreadsheetId がありません');
    if (tool === 'get_spreadsheet') {
      const t = await titleState(M, sid);
      return { sheets: t.titles.map((x, i) => ({ properties: { sheetId: x.id == null ? i : x.id, title: x.title, index: i } })) };
    }
    if (tool === 'update_spreadsheet') {
      const reqs = (input && input.requests) || [], replies = [];
      for (const r of reqs) {
        const title = r && r.addSheet && r.addSheet.properties && r.addSheet.properties.title;
        if (!title) throw fail('tool_error', 'この操作は取次ぎできません');
        const t = await titleState(M, sid).catch(() => null);
        if (!t || !t.titles.some((x) => x.title === title)) {
          const tier = tierOf(sid), key = sidKey(sid);
          await watch(M, tier, key, `${BASE[tier]}/s/${key}`, 'titles');
          await putOp(M, { ent: C.get(key), tier, key }, { sid, tab: title, tool: 'update_spreadsheet' });
        }
        replies.push({ addSheet: { properties: { sheetId: -1, title } } });
      }
      return { replies };
    }
    if (tool === 'batch_clear_values') {
      for (const range of (input && input.ranges) || []) {
        if (isReportTab(sid, parseRange(range).tab)) continue;
        const R = parseRange(range), st = await tabState(M, sid, R.tab);
        await putOp(M, st, { sid, tab: R.tab, tool, range });
      }
      return { clearedRanges: (input && input.ranges) || [] };
    }
    const R = parseRange(input && input.range);
    /* 社労士向けの帳票は、持ち主の画面だけが作る。社員の画面では空として読み、書いたことにして何もしない */
    if (isReportTab(sid, R.tab)) {
      if (tool === 'get_values') return { range: input.range, majorDimension: 'ROWS' };
      if (tool === 'update_values' || tool === 'append_values') { const values = (input && input.values) || []; return { spreadsheetId: sid, updatedRange: input.range, updatedRows: values.length, updatedCells: values.reduce((a, r) => a + ((r && r.length) || 0), 0) }; }
    }
    if (tool === 'get_values') {
      const st = await tabState(M, sid, R.tab);
      /* 計算式の表は、この画面で計算してから返す */
      const values = readGrid(isFx(sid) ? await fxRows(M, sid, R.tab, st, {}) : st.rows, R);
      return values.length ? { range: input.range, majorDimension: 'ROWS', values } : { range: input.range, majorDimension: 'ROWS' };
    }
    if (tool === 'update_values' || tool === 'append_values') {
      let values = ((input && input.values) || []).map((r) => (r || []).map((v) => (v === null || v === undefined ? v : typeof v === 'object' ? str(JSON.stringify(v)) : v)));
      const st = await tabState(M, sid, R.tab);
      if (dbReady(sid)) values = await stripPrivate(M, st, sid, R, tool, values);
      const g = tool === 'update_values' ? guardOf(st.rows, R, values) : [];
      await putOp(M, st, { sid, tab: R.tab, tool, range: input.range, values, g });
      const n = values.reduce((a, r) => a + (r || []).length, 0);
      return { spreadsheetId: sid, updatedRange: input.range, updatedRows: values.length, updatedCells: n };
    }
    throw fail('tool_error', 'この操作は取次ぎできません:' + tool);
  }
  /* ほかの人の画面で使う mcp。Googleスプレッドシートは取次ぎへ。ほかのコネクタは、その人のものをそのまま使う */
  async function wrap(real) {
    const M = await me();
    if (M) { await modeNow(); if (M.admin && !M.owner) helper(M); }
    /* サインインしていない(この画面で名前と置き場が使えない)ときは、会社の表は使えない。持ち主の表を、自分のGoogleで読みに行かない */
    if (!M) {
      if (!real) return null;
      const o0 = {};
      for (const k of ['watchTool', 'describeTool', 'listTools', 'server']) if (typeof real[k] === 'function') o0[k] = real[k].bind(real);
      o0.callTool = (server, tool, input, opts) => (server !== SERVER ? real.callTool(server, tool, input, opts) : Promise.reject(fail('relay_login')));
      o0.relay = true; o0.relayOnly = false;
      return Object.freeze(o0);
    }
    const call = (server, tool, input, opts) => {
      if (server !== SERVER) return real ? real.callTool(server, tool, input, opts) : Promise.reject(fail('server_not_connected'));
      return relayCall(M, tool, input || {}).then((payload) => ({ payload }));
    };
    const o = {};
    if (real) for (const k of ['watchTool', 'describeTool', 'listTools', 'server']) if (typeof real[k] === 'function') o[k] = real[k].bind(real);
    o.callTool = call;
    if (!o.watchTool) o.watchTool = (server, tool, input, handler) => { const t = setTimeout(() => { try { handler({ type: 'error', error: fail('server_not_connected') }); } catch { /* なし */ } }, 0); return () => clearTimeout(t); };
    o.relay = true; o.relayOnly = !real;
    return Object.freeze(o);
  }

  /* ================= 持ち主の画面:取次ぎ役 ================= */
  const BR = { on: false, real: null, M: null, busy: false, timer: 0, soon: 0, lastTitles: 0, last: 0, lastErr: '', touched: new Map(), tabs: new Map(), metas: new Map(), tabId: Math.random().toString(36).slice(2), unsub: [], fxTried: new Set(), fxRef: 0 };
  const rcall = async (tool, input) => payloadOf(await BR.real.callTool(SERVER, tool, input, { cache: false }));
  function soon(ms) { clearTimeout(BR.soon); BR.soon = setTimeout(() => cycle(false), ms == null ? 4000 : ms); }
  async function lease(B, name) {
    const ref = BR.M.db.doc(`${B || BASE.sh}/x/${name || 'lease'}`);
    const s = await ref.get().catch(() => null), v = s && s.exists ? s.data() : null;
    /* 今の版(REV)からは、札は30日もつ(古い版の画面は、その間ずっと待つ)。生きているかは beat(5分)で見る */
    if (v && v.id !== BR.tabId && v.r >= REV && (v.beat || 0) > Date.now() - 5 * 60e3) return false;
    /* 古い版(r が REV より小さい・r が無い)の札は、待たずに取る */
    await ref.set({ id: BR.tabId, until: Date.now() + 30 * 864e5, beat: Date.now(), who: BR.M.name || '', r: REV });
    if (v && v.id === BR.tabId) return true;
    await new Promise((r) => setTimeout(r, 900));
    const s2 = await ref.get().catch(() => null);
    return !!(s2 && s2.exists && s2.data().id === BR.tabId);
  }
  async function applyReal(o) {
    /* 隠した列(暗証番号など)は、写しでは空。空のまま書き戻して本物を消さないように、その列は書かない */
    if ((o.tool === 'update_values' || o.tool === 'append_values') && Array.isArray(o.values)) {
      const hk = tabKey(o.sid, o.tab);
      if (!HIDE.has(hk)) { const p = await rcall('get_values', { spreadsheetId: o.sid, range: `${q(o.tab)}!1:1` }); HIDE.set(hk, hideCols(((p && p.values) || [])[0], o.sid, o.tab)); }
      const hc = HIDE.get(hk);
      if (hc.length) {
        const c0 = parseRange(o.range).c1 - 1;
        o = { ...o, values: o.values.map((r) => (Array.isArray(r) ? r.map((v, j) => (hc.includes(c0 + j) && (v == null || str(v) === '') ? null : v)) : r)), g: (o.g || []).filter((x) => !hc.includes(x[1] - 1)) };
      }
    }
    if (o.tool === 'update_spreadsheet') {
      const p = await rcall('get_spreadsheet', { spreadsheetId: o.sid, fields: ['sheets.properties.title'] });
      if (((p && p.sheets) || []).some((x) => x.properties && x.properties.title === o.tab)) return;
      await rcall('update_spreadsheet', { spreadsheetId: o.sid, requests: [{ addSheet: { properties: { title: o.tab } } }] });
      return;
    }
    if (o.tool === 'update_values' && (o.g || []).length) {
      const rs = o.g.map((x) => x[0]), lo = Math.min(...rs), hi = Math.max(...rs), wc = Math.max(...o.g.map((x) => x[1]));
      if (hi - lo <= 300) {
        const p = await rcall('get_values', { spreadsheetId: o.sid, range: `${q(o.tab)}!A${lo}:${colA(wc)}${hi}` });
        const cur = (p && p.values) || [];
        const bad = o.g.find(([r, c, v]) => norm((cur[r - lo] || [])[c - 1]) !== norm(v));
        if (bad) throw fail('conflict', `表の${bad[0]}行目が、書く前に変わっていました(${bad[1]}列目:「${norm(bad[2])}」→「${norm((cur[bad[0] - lo] || [])[bad[1] - 1])}」)。書かずに止めました。`);
      }
    }
    if (o.tool === 'batch_clear_values') { await rcall('batch_clear_values', { spreadsheetId: o.sid, ranges: [o.range] }); return; }
    await rcall(o.tool, { spreadsheetId: o.sid, range: o.range, values: o.values || [] });
  }
  async function mirrorTab(tier, sid, tab, doneIds, old) {
    const B = BASE[tier], key = tabKey(sid, tab), ref = BR.M.db.doc(`${B}/t/${key}`);
    if (old === undefined) old = await ref.get().then((s) => (s.exists ? s.data() : null)).catch(() => null);
    let rows;
    try { const p = await rcall('get_values', { spreadsheetId: sid, range: q(tab) }); rows = cleanRows(p && p.values); }
    catch (e) {
      if (e && e.code === 'tool_error') { await ref.set({ k: key, sid, tab, err: String(e.message || 'この表のタブを読めませんでした').slice(0, 200), at: Date.now(), done: doneIds }); BR.metas.set(key, { at: Date.now() }); return; }
      throw e;
    }
    return storeTab(tier, sid, tab, rows, doneIds, old);
  }
  /* 写しを置く(表から読んだ行、または計算式の表を移すときに読んだ行) */
  async function storeTab(tier, sid, tab, rows, doneIds, old) {
    const B = BASE[tier], key = tabKey(sid, tab), ref = BR.M.db.doc(`${B}/t/${key}`);
    const hc = hideCols(rows[0], sid, tab); HIDE.set(key, hc);
    /* 住所などの値は、持ち主だけの置き場にも残す(置き場が正本になっても、持ち主には見える) */
    const pc = privCols(rows[0], sid, tab);
    if (pc.length && BR.M.owner) { const items = []; for (let r = 1; r < rows.length; r++) for (const c of pc) { const v = (rows[r] || [])[c]; if (v != null && str(v) !== '') items.push([norm(rows[r][0]), c, v]); } if (items.length) await sidePut(BR.M, key, items).catch(() => null); }
    if (hc.length) rows = rows.map((r, i) => (i === 0 || !Array.isArray(r) ? r : r.map((v, c) => (hc.includes(c) ? '' : v))));
    const json = JSON.stringify(rows), h = hash(json);
    if (json.length > MAX_JSON) { await ref.set({ k: key, sid, tab, err: 'この表は大きすぎるので、写せません(Googleスプレッドシートで直接見てください)', at: Date.now(), done: doneIds }); BR.metas.set(key, { at: Date.now() }); return; }
    if (old && old.v === 2 && old.h === h && !old.err && !doneIds.length) { await ref.update({ at: Date.now() }); BR.metas.set(key, { ...old, at: Date.now() }); return; }
    const parts = chunks(rows), g = ((old && old.g) || 0) + 1;
    for (let i = 0; i < parts.length; i++) await BR.M.db.doc(`${B}/c/${key}_${g}_${i}`).set({ k: key, g, rows: parts[i] });
    const meta = { v: 2, k: key, sid, tab, h, g, n: parts.length, nr: rows.length, at: Date.now(), done: doneIds.slice(-300) };
    await ref.set(meta);
    BR.metas.set(key, meta);
    if (old && old.g) for (let i = 0; i < (old.n || 0); i++) BR.M.db.doc(`${B}/${old.v === 2 ? 'c' : 't'}/${key}_${old.g}_${i}`).delete().catch(() => null);
  }
  async function mirrorTitles(tier, sid, doneIds) {
    const key = sidKey(sid);
    const p = await rcall('get_spreadsheet', { spreadsheetId: sid, fields: ['sheets.properties.sheetId', 'sheets.properties.title'] });
    const titles = ((p && p.sheets) || []).map((x) => ({ id: x.properties.sheetId, title: x.properties.title }));
    await BR.M.db.doc(`${BASE[tier]}/s/${key}`).set({ k: key, sid, titles, at: Date.now(), done: doneIds.slice(-300) });
    for (const t of titles) BR.tabs.set(tabKey(sid, t.title), { tier: tierOf(sid, t.title), sid, tab: t.title });
  }
  /* 1回の見回り:①みんなの書き込みを表に書く ②書いた表を写し直す ③写しが無い表・古い表を、少しずつ写す(Googleの読み込みの上限を超えないように、1回24まで) */
  async function cycle(full) {
    if (!BR.on || BR.busy) return;
    BR.busy = true;
    try {
      await modeNow();
      if (dbMode()) { await dbCycle(); return; }
      if (!BR.real || !BR.M.owner) return;
      if ((await sheetsCycle(full, 0)) === false) { BR.lastErr = 'ほかの画面が取次ぎ役をしています'; return; }
      BR.last = Date.now(); BR.lastErr = '';
    } catch (e) { BR.lastErr = String((e && (e.message || e.code)) || e).slice(0, 200); }
    finally { BR.busy = false; }
  }
  /* 表が正本のときの見回り。cutAt を付けると、切り替えの最後の突き合わせ(cutAt より前に写したタブを、全部写し直す)。残りの数を返す */
  async function sheetsCycle(full, cutAt) {
      if (!(await lease())) return false;
      let budget = MAX_READS, left = 0;
      /* 表のタブの一覧(30分ごと) */
      if (full || Date.now() - BR.lastTitles > TITLES_MS) {
        for (const sid of ALL_SIDS) { if (dbReady(sid)) continue; try { await mirrorTitles(tierOf(sid), sid, []); } catch (e) { if (e && e.code !== 'tool_error') throw e; } budget--; }
        BR.lastTitles = Date.now();
      }
      for (const tier of TIERS) {
        const B = BASE[tier];
        const snap = await BR.M.db.collection(`${B}/o`).get();
        const all = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.id < b.id ? -1 : 1));
        const work = new Map(); /* key → {sid, tab, done:[]} */
        const mark = (o) => { const k = o.k; if (!work.has(k)) work.set(k, { sid: o.sid, tab: o.tool === 'update_spreadsheet' ? null : o.tab, done: [] }); return work.get(k); };
        for (const o of all) {
          if (o.st === 'failed' || dbReady(o.sid)) continue;
          const w = mark(o);
          if (o.st === 'done') { w.done.push(o.id); continue; }
          try { await applyReal(o); await BR.M.db.doc(`${B}/o/${o.id}`).update({ st: 'done', dt: Date.now() }); w.done.push(o.id); }
          catch (e) {
            if (e && ['server_unavailable', 'upstream_error', 'rate_limited', 'timeout', 'needs_reauth', 'server_not_connected'].includes(e.code)) throw e;
            await BR.M.db.doc(`${B}/o/${o.id}`).update({ st: 'failed', err: String((e && e.message) || (e && e.code) || e).slice(0, 300), dt: Date.now() }).catch(() => null);
          }
        }
        for (const [k, v] of BR.touched) if (tierOf(v.sid, v.tab) === tier && !work.has(k) && !dbReady(v.sid)) work.set(k, { sid: v.sid, tab: v.tab, done: [] });
        /* 書いた表・タブを足した表は、すぐ写し直す */
        for (const [k, w] of work) {
          if (w.tab) await mirrorTab(tierOf(w.sid, w.tab), w.sid, w.tab, w.done); else await mirrorTitles(tier, w.sid, w.done);
          budget--;
          BR.touched.delete(k);
          for (const id of w.done) await BR.M.db.doc(`${B}/o/${id}`).delete().catch(() => null);
        }
        /* 写しの古さを見て、古い順に写す。みんなが使っている表(たのまれた表)は3分、ほかは60分で古いとみなす */
        if (budget > 0) {
          const metas = await BR.M.db.collection(`${B}/t`).get().then((x) => x.docs, () => []);
          for (const d of metas) { if (d.id.includes('_')) continue; const v = d.data(); BR.metas.set(d.id, { at: v.at || 0, err: v.err, v: v.v }); }
          const ws = await BR.M.db.collection(`${B}/w`).get().then((x) => x.docs, () => []);
          const hot = new Set();
          for (const d of ws) { const v = d.data(); if (!v || !v.sid || dbReady(v.sid)) continue; if (!v.tab) { if (!BR.metas.has(sidKey(v.sid))) await mirrorTitles(tier, v.sid, []).catch(() => null); continue; } if (tierOf(v.sid, v.tab) !== tier) continue; const k = tabKey(v.sid, v.tab); hot.add(k); if (!BR.tabs.has(k)) BR.tabs.set(k, { tier, sid: v.sid, tab: v.tab }); }
          const now = Date.now();
          const cand = [...BR.tabs.entries()].filter(([, t]) => t.tier === tier && !dbReady(t.sid)).map(([k, t]) => { const m = BR.metas.get(k); const age = m ? now - (m.at || 0) : Infinity; return { k, t, age, pri: !m || m.v !== 2 ? 0 : hot.has(k) && age > HOT_MS ? 1 : age > COLD_MS ? 2 : 9 }; })
            .filter((c) => (cutAt ? !BR.metas.get(c.k) || (BR.metas.get(c.k).at || 0) < cutAt : c.pri < 9)).sort((a, b) => a.pri - b.pri || b.age - a.age);
          let used = 0;
          for (const c of cand) { if (budget <= 0) break; await mirrorTab(tier, c.t.sid, c.t.tab, [], undefined); budget--; used++; }
          left += cand.length - used;
        } else left++;
      }
      return left;
  }
  /* ================= 計算式の表(置き場が正本のとき。2026-12-04) ================= */
  /* 計算式は、タブごとに f/<タブ> に置く(式の形と、表示の形)。読むときに、その画面で計算する(apps/formula.js)。
     Googleの表で動いていた計算を、そのまま置き場で動かす。移すときは、Googleの表示と同じになるかを確かめてから移す */
  const FX_V = 1;
  const isFx = (sid) => dbReady(sid) && ((MODE.doc && Array.isArray(MODE.doc.fx) && MODE.doc.fx) || []).includes(sid);
  let fxP = null;
  function fxLib() {
    if (window.__FX) return Promise.resolve(window.__FX);
    if (!fxP) {
      fxP = new Promise((res, rej) => {
        const no = (code) => { fxP = null; rej(fail(code, '計算のしくみを読み込めませんでした。少し待ってから、もう一度開いてください')); };
        try {
          const d = window.document, s = d.createElement('script');
          s.src = 'apps/formula.js?v=' + FX_V; s.async = true;
          s.onload = () => (window.__FX ? res(window.__FX) : no('tool_error'));
          s.onerror = () => no('server_unavailable');
          d.head.appendChild(s);
        } catch { no('tool_error'); }
      });
    }
    return fxP;
  }
  /* 式が使うタブの名前(読めない式は、何も使わないとみなす) */
  const REFS = new Map();
  function refsOf(FX, tpl, r) {
    let v = REFS.get(tpl);
    if (v) return v;
    v = new Set();
    try {
      const walk = (n) => {
        if (!n || typeof n !== 'object') return;
        if (Array.isArray(n)) { n.forEach(walk); return; }
        if (n.t === 'ref' && typeof n.sheet === 'string' && n.sheet) v.add(n.sheet);
        if (n.t === 'sref' && n.table) v.add('[' + n.table + ']');
        for (const k of Object.keys(n)) { const x = n[k]; if (x && typeof x === 'object') walk(x); }
      };
      walk(FX.parse(FX.fromTemplate(tpl, r)));
    } catch { /* 読めない式 */ }
    REFS.set(tpl, v);
    return v;
  }
  const depsOf = (FX, fs, self) => { const s = new Set(); for (const e of (fs && fs.f) || []) for (const t of refsOf(FX, e.tpl, e.r1)) if (t !== self) s.add(t); return [...s]; };
  /* 札が式をどう変えるか。「=」で始まる値は式。ほかの値を書く・消すと、そこの式は消える(Googleの表と同じ) */
  function fxEdits(o, rows) {
    const out = [];
    if (o.tool === 'batch_clear_values') { const R = parseRange(o.range); out.push({ cut: [R.r1 - 1, R.r2 - 1, R.c1 - 1, R.c2 - 1] }); return out; }
    if (o.tool !== 'update_values' && o.tool !== 'append_values') return out;
    const R = parseRange(o.range), r0 = o.tool === 'append_values' ? lastRow(rows) : R.r1 - 1;
    (o.values || []).forEach((vr, i) => (vr || []).forEach((v, j) => {
      if (v === null || v === undefined) return;
      const r = r0 + i, c = R.c1 - 1 + j, s = str(v);
      out.push(s.charAt(0) === '=' && s.length > 1 ? { set: [r, c, s] } : { cut: [r, r, c, c] });
    }));
    return out;
  }
  function fxApply(FX, fs, edits) {
    let f = (fs && fs.f) || [], changed = false;
    for (const e of edits) {
      const [r1, r2, c1, c2] = e.set ? [e.set[0], e.set[0], e.set[1], e.set[1]] : e.cut;
      if (f.some((x) => x.c >= c1 && x.c <= c2 && x.r2 >= r1 && x.r1 <= r2)) {
        const n = [];
        for (const x of f) {
          if (x.c < c1 || x.c > c2 || x.r2 < r1 || x.r1 > r2) { n.push(x); continue; }
          if (x.r1 < r1) n.push({ ...x, r2: r1 - 1 });
          if (x.r2 > r2) n.push({ ...x, r1: r2 + 1 });
        }
        f = n; changed = true;
      }
      if (e.set) { try { f = f.concat([{ c: e.set[1], r1: e.set[0], r2: e.set[0], tpl: FX.toTemplate(e.set[2], e.set[0]) }]); changed = true; } catch { /* 式として読めない値は、ただの文字 */ } }
    }
    return changed ? { ...(fs || {}), f } : fs;
  }
  /* 見られないタブ(持ち主だけのタブ)を使う式は計算しない。置き場の値(持ち主の画面が計算した値)のまま使う */
  function fxFreeze(FX, fs, missing) {
    const frozen = [], keep = [];
    for (const e of fs.f || []) ([...refsOf(FX, e.tpl, e.r1)].some((t) => missing.has(t)) ? frozen : keep).push(e);
    if (!frozen.length) return fs;
    /* その式があふれ出した所(右と下)も、置き場の値のまま。ほかの式のあふれと重なる行は、式の行より上だけ残す */
    let sp = (fs.spill || []).map((s) => s.slice());
    for (const e of frozen) {
      if (e.r1 !== e.r2) continue;
      const has = (c, r) => sp.some((s) => s[0] === c && s[1] <= r && r <= s[2]);
      /* あふれる式か:すぐ下か、すぐ右があふれの所 */
      if (!has(e.c, e.r1 + 1) && !has(e.c + 1, e.r1)) continue;
      /* 右の列は全部(あふれの中に空の列があっても続くので、幅は決めない)。式の行より上は残す */
      const w = Infinity;
      const n = [];
      for (const s of sp) {
        const from = s[0] === e.c ? e.r1 + 1 : s[0] > e.c && s[0] <= w ? e.r1 : Infinity;
        if (from > s[2]) { n.push(s); continue; }
        if (s[1] < from) n.push([s[0], s[1], from - 1]);
      }
      sp = n;
    }
    return { ...fs, f: keep, spill: sp };
  }
  /* 計算式の控え:f/<タブ> {g, n, at, deps}、f/<タブ>_<g>_<i> {s:JSONの一部} */
  const FXS = new Map();
  async function specOf(M, sid, tab, gb) {
    const B = BASE[tierOf(sid, tab)], key = tabKey(sid, tab), c = FXS.get(key);
    /* 写しが書き直されたら(たたんだら)、式も変わったかもしれないので読み直す */
    if (c && Date.now() - c.t < 60000 && (gb === undefined || c.gb === gb)) return c.v;
    const s = await M.db.doc(`${B}/f/${key}`).get().catch((e) => { if (denied(e)) return null; throw e; });
    const meta = s && s.exists ? s.data() : null;
    if (!meta) { FXS.set(key, { t: Date.now(), gb, v: null }); return null; }
    if (c && c.v && c.v.at === meta.at && c.v.g === meta.g) { c.t = Date.now(); c.gb = gb; return c.v; }
    const parts = await Promise.all(Array.from({ length: meta.n || 0 }, (_, i) => M.db.doc(`${B}/f/${key}_${meta.g}_${i}`).get()));
    if (!parts.every((p) => p && p.exists)) throw fail('broken', '計算式の控えの一部が見つかりません');
    const v = { at: meta.at, g: meta.g, spec: JSON.parse(parts.map((p) => p.data().s || '').join('')), deps: meta.deps || [] };
    FXS.set(key, { t: Date.now(), gb, v });
    return v;
  }
  async function putSpec(B, sid, tab, spec, deps) {
    const db = BR.M.db, key = tabKey(sid, tab), ref = db.doc(`${B}/f/${key}`);
    const old = await ref.get().then((s) => (s.exists ? s.data() : null), () => null);
    const json = JSON.stringify(spec), g = ((old && old.g) || 0) + 1, n = Math.max(1, Math.ceil(json.length / CHUNK));
    for (let i = 0; i < n; i++) await db.doc(`${B}/f/${key}_${g}_${i}`).set({ k: key, g, s: json.slice(i * CHUNK, (i + 1) * CHUNK) });
    await ref.set({ v: 1, k: key, sid, tab, g, n, deps, at: Date.now() });
    FXS.delete(key);
    if (old && old.g) for (let i = 0; i < (old.n || 0); i++) db.doc(`${B}/f/${key}_${old.g}_${i}`).delete().catch(() => null);
  }
  /* 1つのタブを計算する。使うタブも読む。base:true は、まだたたんでいない札を入れない(置き場に書き戻す用) */
  const FXR = new Map();
  async function fxRows(M, sid, tab, st, opt) {
    const base = !!(opt && opt.base), asMember = !!(opt && opt.member);
    const FX = await fxLib();
    const gOf = (s) => (s && s.ent && s.ent.meta && s.ent.meta.g) || 0;
    const sp = await specOf(M, sid, tab, gOf(st));
    if (!sp) return base ? st.ent.base || [] : st.rows;
    const got = new Map([[tab, st]]), specs = new Map([[tab, sp]]), missing = new Set(), queue = [...sp.deps];
    while (queue.length) {
      const t = queue.shift();
      if (got.has(t) || missing.has(t)) continue;
      if (t.charAt(0) === '[' || (tierOf(sid, t) === 'adm' && (!M.owner || asMember))) { missing.add(t); continue; }
      try { const s2 = await tabState(M, sid, t); got.set(t, s2); const p = await specOf(M, sid, t, gOf(s2)); if (p) { specs.set(t, p); queue.push(...p.deps); } }
      catch { missing.add(t); }
    }
    const stamp = [...got].map(([t, s]) => `${t}:${(s.ent.meta && s.ent.meta.g) || 0}:${base ? '' : [...s.ent.ops.keys()].join(',')}`).join('|') + '|' + [...specs.values()].map((p) => p.at + '.' + p.g).join(',') + '|' + Math.floor(Date.now() / 60000) + (base ? 'b' : '') + (asMember ? 'm' : '');
    const ck = sid + '\n' + tab + (asMember ? '\nm' : ''), hit = FXR.get(ck);
    if (hit && hit.stamp === stamp) return hit.rows;
    const tabs = {};
    for (const [t, s] of got) {
      const p = specs.get(t);
      let fs = p ? p.spec.f : { f: [] };
      const rows = (s.ent.base || []).map((r) => (Array.isArray(r) ? r.slice() : []));
      if (!base) for (const o of pending(s.ent)) { try { if (p) fs = fxApply(FX, fs, fxEdits(o, rows)); applyOp(rows, o); } catch { /* 読めない札は飛ばす */ } }
      if (missing.size) fs = fxFreeze(FX, fs, missing);
      tabs[t] = { rows: base ? rows : s.rows.map((r) => r.slice()), f: fs, fmt: (p && p.spec.fmt) || { c: {}, x: {} } };
    }
    const out = FX.recalc({ tabs }, { now: new Date() })[tab] || [];
    FXR.set(ck, { stamp, rows: out });
    return out;
  }
  /* 持ち主の画面:社員が計算できない式(持ち主だけのタブを使う式)の値を、札にして社員の写しに入れる(5分に1回まで。お金のタブが変わったらすぐ) */
  async function fxRefresh() {
    if (!BR.M.owner || Date.now() - BR.fxRef < 5 * 60e3) return;
    BR.fxRef = Date.now();
    const FX = await fxLib();
    await sleep(1500); /* たたんだ写しが、この画面に届くのを待つ */
    for (const sid of (MODE.doc && MODE.doc.fx) || []) {
      if (!isFx(sid) || tierOf(sid) === 'adm') continue;
      const t = await titleState(BR.M, sid).catch(() => null);
      for (const { title } of (t && t.titles) || []) {
        if (tierOf(sid, title) !== 'sh') continue;
        const st = await tabState(BR.M, sid, title).catch(() => null);
        const sp = st && (await specOf(BR.M, sid, title, (st.ent.meta && st.ent.meta.g) || 0).catch(() => null));
        const adm = new Set(((sp && sp.deps) || []).filter((d) => d.charAt(0) !== '[' && tierOf(sid, d) === 'adm'));
        if (!adm.size) continue;
        /* 社員の画面と同じ計算(持ち主だけのタブなし)と、全部ありの計算を比べ、ちがう所を入れる */
        const full = await fxRows(BR.M, sid, title, st, {}), mem = await fxRows(BR.M, sid, title, st, { member: true }), cells = [];
        for (let r = 0; r < Math.max(full.length, mem.length); r++) for (let c = 0; c < Math.max((full[r] || []).length, (mem[r] || []).length); c++) { const a = str((full[r] || [])[c]); if (a !== str((mem[r] || [])[c])) cells.push([r, c, a]); }
        if (cells.length) await putOp(BR.M, st, { sid, tab: title, tool: 'calc_values', range: '', values: cells });
      }
    }
  }
  /* 計算式の表を置き場へ移す(持ち主の画面)。表を全部読み、計算がGoogleの表示と同じになるのを確かめてから、keep から外す */
  async function fxMigrate(sid) {
    const FX = await fxLib();
    const p = await rcall('get_spreadsheet', { spreadsheetId: sid, fields: ['sheets.properties.sheetId', 'sheets.properties.title', 'sheets.tables'] });
    const sh = (p && p.sheets) || [];
    if (!sh.length) throw fail('tool_error', '表のタブが読めませんでした');
    /* テーブル:見た目と選択肢だけなら移せる。フォームの回答が入るテーブルと、式がテーブルの名前を使う表は、まだ移さない */
    const tnames = sh.flatMap((x) => (Array.isArray(x.tables) ? x.tables : []).map((t) => String((t && t.name) || ''))).filter(Boolean);
    if (tnames.some((n) => /(^|[^a-z])form[\s_-]*respons|フォームの回答/i.test(n))) throw fail('fx_table', 'フォームの回答が入るテーブルがある表は、まだ移せません');
    const tRe = tnames.length ? new RegExp('(^|[^\\p{L}\\p{N}_.])(' + tnames.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?![\\p{L}\\p{N}_])', 'u') : null;
    const tUsed = new Set();
    const titles = sh.map((x) => ({ id: x.properties.sheetId, title: x.properties.title }));
    const book = { tabs: {} }, gtBy = {};
    let reads = 1;
    for (const t of titles) {
      if (++reads % 20 === 0) await sleep(30000); /* Googleの読み込みの上限(1分60回)を超えないように */
      const g = await rcall('get_spreadsheet', { spreadsheetId: sid, ranges: [q(t.title)], includeGridData: true, fields: ['sheets.data.rowData.values.userEnteredValue', 'sheets.data.rowData.values.formattedValue'] });
      const rd = [];
      for (const s of (g && g.sheets) || []) for (const d of s.data || []) for (const r of d.rowData || []) rd.push(r);
      const grid = rd.map((r) => ((r && r.values) || []).map((v) => (v && v.userEnteredValue) || null));
      if (tRe) for (const row of grid) for (const v of row) { const f = v && v.formulaValue; const m = typeof f === 'string' && tRe.exec(f); if (m) tUsed.add(m[2]); }
      const gt = cleanRows(rd.map((r) => ((r && r.values) || []).map((v) => (v && v.formattedValue != null ? v.formattedValue : ''))));
      gt.forEach((r) => { while (r.length && r[r.length - 1] === '') r.pop(); });
      book.tabs[t.title] = { rows: gt.map((r) => r.slice()), f: FX.extract(grid, gt) };
      gtBy[t.title] = gt;
    }
    if (tUsed.size) throw fail('fx_table', `式がテーブル(${[...tUsed].slice(0, 3).join('、')})を使っているので、まだ移せません`);
    const now = new Date();
    FX.learnFormats(book, gtBy, { now, year: Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Tokyo', year: 'numeric' }).format(now)) });
    /* 確かめる:この画面の計算が、Googleの表示と同じか(NOW・RANDの式はのぞく) */
    const out = FX.recalc(book, { now });
    let cells = 0, bad = 0; const where = [];
    for (const t of Object.keys(gtBy)) {
      const gt = gtBy[t], o = out[t] || [], fm = FX.expand(book.tabs[t].f), nr = Math.max(gt.length, o.length);
      for (let r = 0; r < nr; r++) {
        const nc = Math.max((gt[r] || []).length, (o[r] || []).length);
        for (let c = 0; c < nc; c++) {
          const a = str((gt[r] || [])[c]), b = str((o[r] || [])[c]);
          if (a === '' && b === '') continue;
          const f = fm.get(r + ',' + c);
          if (f && /\b(NOW|RAND|RANDBETWEEN)\s*\(/i.test(f)) continue;
          cells++;
          if (a !== b) { bad++; if (where.length < 5) where.push(`${t}!${colA(c + 1)}${r + 1}`); }
        }
      }
    }
    const rep = { sid, at: Date.now(), tabs: titles.length, cells, bad, where };
    if (bad > cells * 0.001) throw Object.assign(fail('fx_mismatch', `計算がGoogleの表示と${bad}か所ちがったので、移しませんでした(${where.join('、')})`), { rep });
    /* 置く:写し(Googleの表示)と、計算式の控え。タブの一覧も */
    for (const t of titles) {
      const tier = tierOf(sid, t.title), B = BASE[tier], key = tabKey(sid, t.title);
      const old = await BR.M.db.doc(`${B}/t/${key}`).get().then((s) => (s.exists ? s.data() : null), () => null);
      await storeTab(tier, sid, t.title, gtBy[t.title], [], old && !old.err ? old : null);
      const fs = book.tabs[t.title].f;
      if ((fs.f || []).length || (fs.spill || []).length) await putSpec(B, sid, t.title, { f: fs, fmt: book.tabs[t.title].fmt }, depsOf(FX, fs, t.title));
      else await BR.M.db.doc(`${B}/f/${key}`).delete().catch(() => null);
    }
    await BR.M.db.doc(`${BASE[tierOf(sid)]}/s/${sidKey(sid)}`).set({ k: sidKey(sid), sid, titles, at: Date.now(), done: [] });
    /* 切り替える:keep から外し、fx に入れる(このあとの書き込みは置き場だけ) */
    const ref = BR.M.db.doc('sysconf/relay'), cur = ((await ref.get()).data()) || {};
    await ref.update({ keep: (cur.keep || []).filter((x) => x !== sid), move: (cur.move || []).filter((x) => x !== sid), fx: [...new Set([...(cur.fx || []), sid])] });
    return rep;
  }
  async function fxMove() {
    const keep = (MODE.doc && MODE.doc.keep) || [], mv = ((MODE.doc && MODE.doc.move) || []).filter((s) => keep.includes(s) && !BR.fxTried.has(s));
    if (!mv.length) return;
    const sid = mv[0];
    /* その表への書き込みが、Googleの表に全部入ってから移す */
    for (const tier of TIERS) {
      const s = await BR.M.db.collection(`${BASE[tier]}/o`).where('st', '==', 'new').get().catch(() => null);
      if (s && s.docs.some((d) => d.data().sid === sid)) return;
    }
    BR.fxTried.add(sid);
    let rep;
    try { rep = await fxMigrate(sid); rep.ok = true; }
    catch (e) {
      rep = { ...((e && e.rep) || { sid, at: Date.now() }), ok: false, err: String((e && (e.message || e.code)) || e).slice(0, 300) };
      if (e && ['server_unavailable', 'upstream_error', 'rate_limited', 'timeout', 'needs_reauth', 'server_not_connected'].includes(e.code)) BR.fxTried.delete(sid);
    }
    try {
      const ref = BR.M.db.doc(`${BASE.adm}/x/fx`), s = await ref.get(), all = { ...((s && s.exists && s.data()) || {}) }; /* 写してから足す */
      all[sidKey(sid)] = rep;
      await ref.set(all);
    } catch { /* 記録できなくても止めない */ }
  }
  /* ================= 置き場が正本のとき ================= */
  async function dbCycle() {
    if (!dbReady()) {
      /* 切り替えた直後:持ち主の画面が、表との最後の突き合わせをする。終わるまで、たたまない */
      if (!BR.real || !BR.M.owner) { BR.lastErr = '持ち主の画面で、表との最後の突き合わせを待っています'; return; }
      const cutAt = Number(MODE.doc.at) || Date.now();
      const left = await sheetsCycle(!BR.cutTitles, cutAt);
      if (left === false) { BR.lastErr = 'ほかの画面が取次ぎ役をしています'; return; }
      BR.cutTitles = true;
      if (left === 0 && !BR.touched.size) {
        const o1 = await BR.M.db.collection(`${BASE.sh}/o`).where('st', '==', 'new').get();
        const o2 = await BR.M.db.collection(`${BASE.adm}/o`).where('st', '==', 'new').get();
        if (!o1.docs.length && !o2.docs.length) await BR.M.db.doc('sysconf/relay').update({ synced: Date.now(), syncedBy: BR.M.name || '' });
      }
      soon(30000); /* Googleの読み込みの上限(1分60回)を超えないように、30秒あける */
      BR.last = Date.now(); BR.lastErr = '';
      return;
    }
    let err = '';
    /* まだGoogleが正本の表(keep)は、これまでどおり持ち主の画面が突き合わせる */
    if (BR.real && BR.M.owner && ((await sheetsCycle(false, 0)) === false)) err = 'ほかの画面が取次ぎ役をしています';
    /* 計算式の表を、1回に1冊ずつ置き場へ移す(sysconf/relay の move) */
    if (!err && BR.real && BR.M.owner) await fxMove();
    for (const tier of TIERS) {
      if (tier === 'adm' && !BR.M.owner) continue;
      if (!(await lease(BASE[tier], "fold"))) continue;
      const nf = await compact(tier);
      if (tier === 'adm' && nf) BR.fxRef = 0; /* お金のタブが変わった → すぐ書き直す */
    }
    /* 持ち主だけのタブを使う式の値を、社員の写しに入れる(お金のタブをたたんだあと) */
    if (BR.M.owner) await fxRefresh().catch((e) => { err = err || '計算式の値の書き直し:' + String((e && (e.message || e.code)) || e).slice(0, 120); });
    BR.last = Date.now(); BR.lastErr = err;
  }
  /* みんなの書き込み(札)を、写しにたたみこむ。札を書いた順に当てる */
  async function compact(tier) {
    const B = BASE[tier], db = BR.M.db;
    const snap = await db.collection(`${B}/o`).get();
    const all = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.id < b.id ? -1 : 1));
    const groups = new Map();
    for (const o of all) { if (!o || !o.k || o.st === 'failed' || !dbReady(o.sid)) continue; if (!groups.has(o.k)) groups.set(o.k, []); groups.get(o.k).push(o); }
    let n = 0;
    for (const [k, ops] of groups) {
      if (n++ >= 40) { soon(3000); break; }
      try {
        if (k.charAt(0) === 's') await foldTitles(B, k, ops); else await foldTab(B, k, ops);
        for (const o of ops) await db.doc(`${B}/o/${o.id}`).delete().catch(() => null);
      } catch (e) {
        const err = String((e && e.message) || (e && e.code) || e).slice(0, 300);
        for (const o of ops) if (o.st !== 'done') await db.doc(`${B}/o/${o.id}`).update({ st: 'failed', err, dt: Date.now() }).catch(() => null);
      }
    }
    return n;
  }
  async function foldTab(B, k, ops) {
    const db = BR.M.db, ref = db.doc(`${B}/t/${k}`);
    const s0 = await ref.get(), old = s0 && s0.exists ? s0.data() : null;
    if (old && old.err) throw fail('tool_error', old.err);
    let rows = [];
    if (old && old.rows) rows = old.rows;
    else if (old && old.n) {
      const parts = await Promise.all(Array.from({ length: old.n }, (_, i) => db.doc(`${B}/${old.v === 2 ? 'c' : 't'}/${k}_${old.g}_${i}`).get()));
      if (!parts.every((p) => p && p.exists)) throw fail('broken', '写しの一部が見つかりません');
      rows = parts.flatMap((p) => p.data().rows || []);
    }
    rows = rows.map((r) => (Array.isArray(r) ? r.slice() : []));
    /* 計算式の表:「=」で始まる値は式にする。式の所にふつうの値を書いたら、その式は消える(Googleの表と同じ) */
    const fx = isFx(ops[0].sid) ? await fxLib() : null;
    const sp = fx ? (await specOf(BR.M, ops[0].sid, ops[0].tab)) || { spec: { f: { f: [] }, fmt: {} }, deps: [] } : null;
    let fs = sp && sp.spec.f;
    for (const o of ops) if (o.st !== 'done') { try { if (fx) fs = fxApply(fx, fs, fxEdits(o, rows)); applyOp(rows, o); } catch { /* 読めない札は飛ばす */ } }
    if (fx && fs !== sp.spec.f) await putSpec(B, ops[0].sid, ops[0].tab, { ...sp.spec, f: fs }, depsOf(fx, fs, ops[0].tab));
    rows = cleanRows(rows);
    const json = JSON.stringify(rows);
    if (json.length > MAX_JSON) throw fail('too_big', 'この表は大きすぎるので、これ以上書けません');
    const parts = chunks(rows), g = ((old && old.g) || 0) + 1, sid = ops[0].sid, tab = ops[0].tab;
    for (let i = 0; i < parts.length; i++) await db.doc(`${B}/c/${k}_${g}_${i}`).set({ k, g, rows: parts[i] });
    const done = [...((old && old.done) || []), ...ops.map((o) => o.id)].slice(-300);
    await ref.set({ v: 2, k, sid, tab, h: hash(json), g, n: parts.length, nr: rows.length, at: Date.now(), done });
    if (old && old.g) for (let i = 0; i < (old.n || 0); i++) db.doc(`${B}/${old.v === 2 ? 'c' : 't'}/${k}_${old.g}_${i}`).delete().catch(() => null);
  }
  async function foldTitles(B, k, ops) {
    const db = BR.M.db, ref = db.doc(`${B}/s/${k}`);
    const s0 = await ref.get(), old = s0 && s0.exists ? s0.data() : null;
    const titles = ((old && old.titles) || []).slice();
    let next = titles.reduce((a, t) => Math.max(a, Number(t.id) || 0), 0) + 1;
    for (const o of ops) if (o.st !== 'done' && o.tab && !titles.some((t) => t.title === o.tab)) titles.push({ id: next++, title: o.tab });
    const done = [...((old && old.done) || []), ...ops.map((o) => o.id)].slice(-300);
    await ref.set({ k, sid: ops[0].sid, titles, at: Date.now(), done });
  }
  /* 管理する人の画面(持ち主でない):置き場が正本のときだけ、たたむのを手伝う */
  function helper(M) {
    if (BR.on) return;
    BR.on = true; BR.M = M; BR.real = null;
    try { BR.unsub.push(M.db.collection(`${BASE.sh}/o`).where('st', '==', 'new').onSnapshot((s) => { if (s.docs.length && dbMode()) soon(15000); }, () => {})); } catch { /* なし */ }
    BR.timer = setInterval(() => cycle(false), CYCLE_MS);
    setTimeout(() => cycle(true), 8000);
  }
  async function bridge(real) {
    if (BR.on || !real) return false;
    const M = await me();
    if (!M || !M.owner) return false;
    BR.on = true; BR.real = real; BR.M = M;
    modeNow();
    for (const tier of TIERS) {
      try { BR.unsub.push(M.db.collection(`${BASE[tier]}/o`).where('st', '==', 'new').onSnapshot((s) => { if (s.docs.length) soon(dbReady() ? 8000 : 4000); }, () => {})); } catch { /* なし */ }
      try { let first = true; BR.unsub.push(M.db.collection(`${BASE[tier]}/w`).onSnapshot(() => { if (first) { first = false; return; } soon(3000); }, () => {})); } catch { /* なし */ }
    }
    BR.timer = setInterval(() => cycle(false), CYCLE_MS);
    setTimeout(() => cycle(true), 6000);
    return true;
  }
  /* 持ち主の画面の mcp。読んだ表は、みんなの写しの候補にする。書いた表は、すぐ写し直す */
  function tap(real) {
    if (!real) return real;
    const o = {};
    for (const k of ['watchTool', 'describeTool', 'listTools', 'server']) if (typeof real[k] === 'function') o[k] = real[k].bind(real);
    o.callTool = (server, tool, input, opts) => {
      if (server === SERVER && input && input.spreadsheetId) {
        /* 置き場が正本(突き合わせ済み)なら、持ち主の画面も表ではなく置き場を読み書きする */
        return modeNow().then(async () => {
          const M = dbReady(String(input.spreadsheetId)) ? await me() : null;
          if (M) return { payload: await relayCall(M, tool, input || {}) };
          return tapReal(server, tool, input, opts);
        });
      }
      return real.callTool(server, tool, input, opts);
    };
    const tapReal = (server, tool, input, opts) => {
      const p = real.callTool(server, tool, input, opts);
      if (server === SERVER && input && input.spreadsheetId) {
        try {
          const sid = String(input.spreadsheetId);
          if (/^(update_values|append_values|batch_clear_values)$/.test(tool)) {
            for (const r of input.ranges || [input.range]) { const t = parseRange(r).tab; BR.touched.set(tabKey(sid, t), { sid, tab: t }); }
            p.then(() => soon(5000), () => {});
          } else if (tool === 'update_spreadsheet') { BR.touched.set(sidKey(sid), { sid, tab: null }); p.then(() => soon(5000), () => {}); }
        } catch { /* なし */ }
      }
      return p;
    };
    return Object.freeze(o);
  }
  async function status() {
    const M = await me();
    if (!M) return { role: 'off' };
    const out = { role: BR.on ? 'bridge' : 'relay', last: BR.last, err: BR.lastErr, pending: 0, failed: [] };
    for (const tier of TIERS) {
      try {
        const s = await M.db.collection(`${BASE[tier]}/o`).get();
        for (const d of s.docs) { const v = d.data(); if (v.st === 'new') out.pending++; else if (v.st === 'failed') out.failed.push({ tier, id: d.id, tab: v.tab, who: v.who, at: v.at, err: v.err }); }
      } catch { /* 読めない置き場は飛ばす */ }
    }
    try { const l = await M.db.doc(`${BASE.sh}/x/lease`).get(); if (l.exists) out.lease = l.data(); } catch { /* なし */ }
    return out;
  }
  async function discard(tier, id) { const M = await me(); if (M) await M.db.doc(`${BASE[tier]}/o/${id}`).delete(); }
  async function retry(tier, id) { const M = await me(); if (M) { await M.db.doc(`${BASE[tier]}/o/${id}`).update({ st: 'new', err: '' }); soon(1000); } }
  window.__SR = { wrap, tap, bridge, status, discard, retry, syncNow: () => cycle(true), _t: { fxEdits, fxApply, fxFreeze, parseRange, readGrid, writeGrid, appendGrid, clearGrid, applyOp, guardOf, chunks, tabKey, BR, C } };
})();
