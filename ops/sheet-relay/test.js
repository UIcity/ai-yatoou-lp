// node test.js — 表の取次ぎの試し(にせの置き場・にせのGoogle表)
const fs = require('fs');
const SRC = fs.readFileSync(process.argv[2] || (__dirname + '/sr.js'), 'utf8');
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/* --- にせの置き場(パスごとの読み書き権限つき) --- */
function makeStore() {
  const docs = new Map(); const subs = new Set();
  const notify = () => { for (const s of subs) s(); };
  return { docs, subs, notify };
}
function dbFor(store, role) {
  const can = (path, w) => { if (role === 'view') return false; if (path.startsWith('mgmt')) return role === 'owner'; return true; };
  const deny = () => (role === 'view' ? Object.assign(new Error('not found'), { code: 'not-found' }) : Object.assign(new Error('permission_denied'), { code: 'permission_denied' }));
  const flaky = () => store.flaky > 0 && store.flaky-- > 0;
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const docApi = (path) => ({
    async get() { await tick(1); if (!can(path)) throw deny(); const d = store.docs.get(path); return { exists: !!d, id: path.split('/').pop(), data: () => clone(d) }; },
    async set(v, o) { await tick(1); if (!can(path, 1)) throw deny(); const cur = store.docs.get(path); store.docs.set(path, clone(v)); store.notify(); },
    async update(v) { await tick(1); if (!can(path, 1)) throw deny(); const cur = store.docs.get(path); if (!cur) throw Object.assign(new Error('not found'), { code: 'not-found' }); store.docs.set(path, { ...cur, ...clone(v) }); store.notify(); },
    async delete() { await tick(1); if (!can(path, 1)) throw deny(); store.docs.delete(path); store.notify(); },
    onSnapshot(fn, err) { if (flaky()) { setTimeout(() => err(Object.assign(new Error('unavailable'), { code: 'unavailable' })), 1); return () => {}; } if (!can(path)) { setTimeout(() => err(deny()), 1); return () => {}; } let last = "\u0000"; const run = () => { const d = store.docs.get(path); const j = JSON.stringify(d); if (j === last) return; last = j; setTimeout(() => fn({ exists: !!d, data: () => clone(d) }), 1); }; store.subs.add(run); run(); return () => store.subs.delete(run); },
  });
  const colApi = (path, filt) => ({
    where(f, op, v) { return colApi(path, [...(filt || []), [f, v]]); },
    _docs() { const pre = path + '/'; return [...store.docs.entries()].filter(([p, d]) => p.startsWith(pre) && !p.slice(pre.length).includes('/') && (filt || []).every(([f, v]) => d[f] === v)).map(([p, d]) => ({ id: p.slice(pre.length), data: () => clone(d) })); },
    async get() { await tick(1); if (!can(path)) throw deny(); return { docs: this._docs() }; },
    onSnapshot(fn, err) { if (!can(path)) { setTimeout(() => err(deny()), 1); return () => {}; } let last = "\u0000"; const run = () => { const ds = this._docs(); const j = JSON.stringify(ds.map((d) => [d.id, d.data()])); if (j === last) return; last = j; setTimeout(() => fn({ docs: ds }), 1); }; store.subs.add(run); run(); return () => store.subs.delete(run); },
  });
  return { doc: docApi, collection: (p) => colApi(p) };
}
/* --- にせのGoogle表 --- */
const SHEETS = { BOOK1: { '顧客マスタ': [['顧客ID', '顧客名', '状態'], ['C1', '山田', '新規'], ['C2', '佐藤', '商談']] }, KIN: { '勤怠記録': [['日付', '社員番号', '出勤']] }, MONEY: { 'マスタ': [['入金ID', '金額'], ['N1', '100']] }, REF: { '案件一覧': [['案件ID', '名前'], ['A1', '山本邸']], 'お金': [['日付', '金額'], ['2026-12-01', '500000']] } };
SHEETS.KIN['従業員マスタ'] = [['社員番号', '氏名', 'PIN', '部署'], ['0001', '山田', '9999', '経営'], ['0002', '田中', '1111', '現場']];
const colN = (a) => { let n = 0; for (const ch of a) n = n * 26 + ch.charCodeAt(0) - 64; return n; };
function realMcp() {
  let calls = 0;
  const pr = (range) => { const m = /^'((?:[^']|'')*)'(?:!([A-Z]*)(\d*)(?::([A-Z]*)(\d*))?)?$/.exec(range); const tab = m[1].replace(/''/g, "'"); return { tab, c1: m[2] ? colN(m[2]) : 1, r1: m[3] ? +m[3] : 1, c2: m[4] ? colN(m[4]) : m[2] && !range.includes(':') ? colN(m[2]) : 1e9, r2: m[5] ? +m[5] : m[3] && !range.includes(':') ? +m[3] : 1e9 }; };
  return {
    get calls() { return calls; },
    async callTool(server, tool, input) {
      calls++; await tick(1);
      const b = SHEETS[input.spreadsheetId]; if (!b) throw Object.assign(new Error('no book'), { code: 'tool_error' });
      if (tool === 'get_spreadsheet') return { payload: { sheets: Object.keys(b).map((t, i) => ({ properties: { sheetId: i, title: t } })) } };
      if (tool === 'update_spreadsheet') { b[input.requests[0].addSheet.properties.title] = []; return { payload: { replies: [{ addSheet: { properties: { sheetId: 9, title: input.requests[0].addSheet.properties.title } } }] } }; }
      if (tool === 'batch_clear_values') { for (const r of input.ranges) { const R = pr(r); const g = b[R.tab]; for (let i = R.r1 - 1; i < Math.min(g.length, R.r2); i++) for (let j = R.c1 - 1; j < Math.min((g[i] || []).length, R.c2); j++) g[i][j] = ''; } return { payload: {} }; }
      const R = pr(input.range); const g = b[R.tab]; if (!g) throw Object.assign(new Error('Unable to parse range'), { code: 'tool_error' });
      const uq = (v) => { v = String(v); return v[0] === "'" ? v.slice(1) : v; };
      if (tool === 'get_values') { const out = g.slice(R.r1 - 1, Math.min(g.length, R.r2)).map((r) => r.slice(R.c1 - 1, R.c2 === 1e9 ? undefined : R.c2)); return { payload: { values: out } }; }
      if (tool === 'update_values') { input.values.forEach((row, i) => row.forEach((v, j) => { if (v === null) return; const r = R.r1 - 1 + i; while (g.length <= r) g.push([]); while (g[r].length <= R.c1 - 1 + j) g[r].push(''); g[r][R.c1 - 1 + j] = uq(v); })); return { payload: {} }; }
      if (tool === 'append_values') { let n = g.length; while (n && !g[n - 1].some((x) => x !== '')) n--; input.values.forEach((row, i) => { g[n + i] = row.map((v) => (v === null ? '' : uq(v))); }); return { payload: {} }; }
      throw new Error('tool ' + tool);
    },
    watchTool() { return () => {}; },
  };
}
function loadSR(store, who) {
  const w = { __SITE: { books: { kyaku: 'BOOK1', kintai: 'KIN', nyukin: 'MONEY', reform: 'REF' } }, claude: { use: async (k) => (k === 'db' ? dbFor(store, who.role) : k === 'user' ? { id: async () => who.id, name: async () => who.name, me: async () => ({ isOwner: who.role === 'owner' }), canEdit: async () => who.role === 'admin' || who.role === 'owner' } : null) } };
  new Function('window', 'localStorage', SRC)(w, {});
  return w.__SR;
}
(async () => {
  const store = makeStore();
  const owner = loadSR(store, { id: 'o', name: '持ち主', role: 'owner' });
  const memA = loadSR(store, { id: 'a', name: 'Aさん', role: 'member' });
  const memB = loadSR(store, { id: 'b', name: 'Bさん', role: 'member' });
  const real = realMcp();
  const ma = await memA.wrap(null), mb = await memB.wrap(null);
  ok(ma && ma.relay && ma.relayOnly, 'member wrap is relay-only');
  // 1. まだ写しが無い
  let e1 = await ma.callTool('Google Sheets', 'get_values', { spreadsheetId: 'BOOK1', range: "'顧客マスタ'" }).catch((e) => e);
  ok(e1 && e1.code === 'relay_wait', 'no mirror yet -> relay_wait');
  ok([...store.docs.keys()].some((k) => k.startsWith('appdata/g-sheets/w/')), 'want registered');
  // 取次ぎ役が動く
  const om = owner.tap(real);
  ok(await owner.bridge(real), 'bridge starts');
  await owner.syncNow(); await tick(50);
  let r = await ma.callTool('Google Sheets', 'get_values', { spreadsheetId: 'BOOK1', range: "'顧客マスタ'" }).catch((e) => e);
  ok(r.payload && r.payload.values && r.payload.values.length === 3 && r.payload.values[1][1] === '山田', 'member reads mirror: ' + JSON.stringify(r.payload && r.payload.values));
  // 2. 1行を書きかえる(writeRow と同じ手順)
  const hr = await ma.callTool('Google Sheets', 'get_values', { spreadsheetId: 'BOOK1', range: "'顧客マスタ'!A1:C1" });
  const rr = await ma.callTool('Google Sheets', 'get_values', { spreadsheetId: 'BOOK1', range: "'顧客マスタ'!A3:C3" });
  ok(hr.payload.values[0][2] === '状態' && rr.payload.values[0][0] === 'C2', 'range reads');
  await ma.callTool('Google Sheets', 'update_values', { spreadsheetId: 'BOOK1', range: "'顧客マスタ'!C3", values: [['契約']] });
  r = await ma.callTool('Google Sheets', 'get_values', { spreadsheetId: 'BOOK1', range: "'顧客マスタ'" });
  ok(r.payload.values[2][2] === '契約', 'member sees own write at once');
  await tick(20);
  r = await mb.callTool('Google Sheets', 'get_values', { spreadsheetId: 'BOOK1', range: "'顧客マスタ'" });
  ok(r.payload.values[2][2] === '契約', 'other member sees pending write');
  // 3. 2人が同時に足す
  await Promise.all([
    ma.callTool('Google Sheets', 'append_values', { spreadsheetId: 'BOOK1', range: "'顧客マスタ'!A1", values: [['C3', '鈴木', '新規']] }),
    mb.callTool('Google Sheets', 'append_values', { spreadsheetId: 'BOOK1', range: "'顧客マスタ'!A1", values: [['C4', '田中', "'=1+1"]] })]);
  await tick(20);
  r = await ma.callTool('Google Sheets', 'get_values', { spreadsheetId: 'BOOK1', range: "'顧客マスタ'" });
  ok(r.payload.values.length === 5 && r.payload.values.some((x) => x[2] === '=1+1'), 'both appends visible, quote stripped: ' + r.payload.values.length);
  await owner.syncNow(); await tick(50);
  ok(SHEETS.BOOK1['顧客マスタ'].length === 5 && SHEETS.BOOK1['顧客マスタ'][2][2] === '契約', 'real sheet got all writes: ' + JSON.stringify(SHEETS.BOOK1['顧客マスタ']));
  ok(![...store.docs.keys()].some((k) => k.startsWith('appdata/g-sheets/o/')), 'ops cleaned');
  r = await mb.callTool('Google Sheets', 'get_values', { spreadsheetId: 'BOOK1', range: "'顧客マスタ'" });
  ok(r.payload.values.length === 5, 'no double apply after sync: ' + r.payload.values.length);
  // 4. 持ち主が表で行を入れたあと、古い位置への書き込み → 止める
  await ma.callTool('Google Sheets', 'update_values', { spreadsheetId: 'BOOK1', range: "'顧客マスタ'!C2", values: [['失注']] });
  SHEETS.BOOK1['顧客マスタ'].splice(1, 0, ['C0', '新人', '新規']);
  await owner.syncNow(); await tick(50);
  ok(SHEETS.BOOK1['顧客マスタ'][1][2] === '新規' && SHEETS.BOOK1['顧客マスタ'][2][2] === '新規', 'conflicting write not applied');
  const st = await owner.status();
  ok(st.failed.length === 1 && /変わっていました/.test(st.failed[0].err), 'failed op listed: ' + JSON.stringify(st.failed.map((f) => f.err)));
  r = await ma.callTool('Google Sheets', 'get_values', { spreadsheetId: 'BOOK1', range: "'顧客マスタ'" });
  ok(r.payload.values[1][0] === 'C0' && r.payload.values[2][2] === '新規', 'failed op not overlaid');
  await owner.discard(st.failed[0].tier, st.failed[0].id);
  // 5. お金の表:メンバーは読めない、持ち主・管理者は読める
  const e5 = await ma.callTool('Google Sheets', 'get_values', { spreadsheetId: 'MONEY', range: "'マスタ'" }).catch((e) => e);
  ok(e5 && e5.code === 'relay_denied', 'member denied money: ' + (e5 && e5.code));
  const adm = loadSR(store, { id: 'd', name: '管理', role: 'admin' }); const md = await adm.wrap(null);
  let e6 = await md.callTool('Google Sheets', 'get_values', { spreadsheetId: 'MONEY', range: "'マスタ'" }).catch((e) => e);
  ok(e6 && e6.code === 'relay_denied', 'admin (editor) denied money: ' + (e6 && e6.code));
  await owner.syncNow(); await tick(50);
  e6 = await md.callTool('Google Sheets', 'get_values', { spreadsheetId: 'MONEY', range: "'マスタ'" }).catch((e) => e);
  ok(e6 && e6.code === 'relay_denied', 'admin still denied after sync');
  // 5b. 「見るだけ」の人:会社の表も読めない → わけが分かる知らせ(relay_role)
  const vw = loadSR(store, { id: 'v', name: '見るだけ', role: 'view' }); const mv = await vw.wrap(null);
  let v8x = await mv.callTool('Google Sheets', 'get_values', { spreadsheetId: 'KIN', range: "'勤怠記録'" }).catch((e) => e);
  ok(v8x && v8x.code === 'relay_role', 'viewer gets relay_role: ' + (v8x && v8x.code));
  v8x = await mv.callTool('Google Sheets', 'get_spreadsheet', { spreadsheetId: 'KIN' }).catch((e) => e);
  ok(v8x && v8x.code === 'relay_role', 'viewer titles relay_role: ' + (v8x && v8x.code));
  // 5c. 置き場が一時的に答えない → 自分で読み直して、ふつうに読める
  const memC = loadSR(store, { id: 'c', name: 'Cさん', role: 'member' }); const mc = await memC.wrap(null);
  store.flaky = 2;
  let v9x = await mc.callTool('Google Sheets', 'get_values', { spreadsheetId: 'KIN', range: "'勤怠記録'" }).catch((e) => e);
  ok(v9x && v9x.payload && v9x.payload.values[0][0] === '日付', 'transient error retried: ' + (v9x && (v9x.code || '')));
  store.flaky = 0;
  // 5d. サインインしていない → 自分のGoogleで持ち主の表を読みに行かない
  const anon = loadSR(store, { id: '', name: '', role: 'member' }); const real2 = realMcp(); const an = await anon.wrap(real2);
  let v10x = await an.callTool('Google Sheets', 'get_values', { spreadsheetId: 'KIN', range: "'勤怠記録'" }).catch((e) => e);
  ok(v10x && v10x.code === 'relay_login' && real2.calls === 0, 'no user -> relay_login, real not called');
  ok([...store.docs.keys()].some((k) => k.startsWith('mgmt/sheets/t/')) && ![...store.docs.keys()].some((k) => k.startsWith('appdata/g-sheets/t/') && JSON.stringify(store.docs.get(k)).includes('N1')), 'money mirror only in mgmt');
  // 6. 勤怠:前もって全部写してあるので、たのまなくても読める・タブを足す・クリア
  let e7 = await mb.callTool('Google Sheets', 'get_values', { spreadsheetId: 'KIN', range: "'勤怠記録'" }).catch((e) => e);
  ok(e7.payload && e7.payload.values[0][0] === '日付', 'preloaded tab readable without want');
  e7 = await mb.callTool('Google Sheets', 'get_spreadsheet', { spreadsheetId: 'KIN' });
  ok(e7.payload.sheets[0].properties.title === '勤怠記録', 'titles mirrored');
  await mb.callTool('Google Sheets', 'update_spreadsheet', { spreadsheetId: 'KIN', requests: [{ addSheet: { properties: { title: '申請' } } }] });
  e7 = await mb.callTool('Google Sheets', 'get_spreadsheet', { spreadsheetId: 'KIN' });
  ok(e7.payload.sheets.some((s) => s.properties.title === '申請'), 'added tab visible before sync');
  await owner.syncNow(); await tick(50);
  ok('申請' in SHEETS.KIN, 'tab added in real');
  let e8 = await mb.callTool('Google Sheets', 'get_values', { spreadsheetId: 'KIN', range: "'勤怠記録'" }).catch((e) => e);
  if (e8.code === 'relay_wait') { await owner.syncNow(); await tick(50); e8 = await mb.callTool('Google Sheets', 'get_values', { spreadsheetId: 'KIN', range: "'勤怠記録'" }); }
  await mb.callTool('Google Sheets', 'append_values', { spreadsheetId: 'KIN', range: "'勤怠記録'!A1", values: [["'2026-12-04", "'0001", '09:00']] });
  await mb.callTool('Google Sheets', 'update_values', { spreadsheetId: 'KIN', range: "'勤怠記録'!A2:C2", values: [["'2026-12-04", "'0001", '09:05']] });
  const cnt = await mb.callTool('Google Sheets', 'get_values', { spreadsheetId: 'KIN', range: "'勤怠記録'!A1:A" });
  ok(cnt.payload.values.length === 2 && cnt.payload.values[1][0] === '2026-12-04', 'A1:A column read');
  await owner.syncNow(); await tick(50);
  ok(SHEETS.KIN['勤怠記録'][1][2] === '09:05', 'append+update on same row applied in order: ' + JSON.stringify(SHEETS.KIN['勤怠記録']));
  await mb.callTool('Google Sheets', 'batch_clear_values', { spreadsheetId: 'KIN', ranges: ["'勤怠記録'!A2:Z"] });
  r = await ma.callTool('Google Sheets', 'get_values', { spreadsheetId: 'KIN', range: "'勤怠記録'" });
  ok(r.payload.values.length === 1, 'clear overlay');
  await owner.syncNow(); await tick(50);
  ok(!SHEETS.KIN['勤怠記録'][1].some((x) => x), 'clear applied');
  // 7. 大きい表は分けて置く
  const big = [['ID', '内容']]; for (let i = 0; i < 3000; i++) big.push(['X' + i, 'あいうえおかきくけこ'.repeat(5)]);
  SHEETS.BOOK1['大きい表'] = big;
  await ma.callTool('Google Sheets', 'get_values', { spreadsheetId: 'BOOK1', range: "'大きい表'" }).catch(() => null);
  await owner.syncNow(); await tick(50);
  r = await ma.callTool('Google Sheets', 'get_values', { spreadsheetId: 'BOOK1', range: "'大きい表'" });
  const parts = [...store.docs.keys()].filter((k) => /appdata\/g-sheets\/c\/k[^/]*_\d+_\d+$/.test(k) && store.docs.get(k).rows.some((x) => /^X/.test(x[0])));
  ok(r.payload.values.length === 3001 && parts.length > 1, 'big tab chunked into ' + parts.length + ' docs');
  ok(Math.max(...parts.map((k) => JSON.stringify(store.docs.get(k)).length)) < 70000, 'chunk size ok');
  // 8. 持ち主が自分で書いたら、写しがすぐ直る
  await om.callTool('Google Sheets', 'update_values', { spreadsheetId: 'BOOK1', range: "'顧客マスタ'!B2", values: [['新人さん']] });
  await owner.syncNow(); await tick(50);
  r = await ma.callTool('Google Sheets', 'get_values', { spreadsheetId: 'BOOK1', range: "'顧客マスタ'!B2" });
  ok(r.payload.values[0][0] === '新人さん', 'owner write mirrored');
  // 9. ほかのコネクタは使わない(つながっていない)
  const e9 = await ma.callTool('Google Calendar', 'list_events', {}).catch((e) => e);
  ok(e9.code === 'server_not_connected', 'other servers rejected without own mcp');
  // 9b. タブがたくさんあっても、1回に読むのは上限まで
  for (let i = 0; i < 60; i++) SHEETS.BOOK1['タブ' + i] = [['a'], [String(i)]];
  const c0 = real.calls; await owner.syncNow(); await tick(50); const used = real.calls - c0;
  ok(used <= 24 + 3 + 2, 'reads per cycle capped: ' + used);
  for (let i = 0; i < 3; i++) { await owner.syncNow(); await tick(50); }
  r = await mb.callTool('Google Sheets', 'get_values', { spreadsheetId: 'BOOK1', range: "'タブ59'" }).catch((e) => e);
  ok(r.payload && r.payload.values[1][0] === '59', 'all tabs eventually mirrored');
  // 10. 取次ぎ役は1つの画面だけ
  const owner2 = loadSR(store, { id: 'o', name: '持ち主', role: 'owner' });
  await owner2.bridge(realMcp()); await owner2.syncNow(); const s2 = await owner2.status();
  ok(/ほかの画面/.test(owner2._t.BR.lastErr), 'second owner tab defers: ' + owner2._t.BR.lastErr);

  // 11. 変わっていない表を写し直しても、写しの目印(meta)が消えない
  for (let i = 0; i < 3; i++) { for (const [k, v] of store.docs) if (k.startsWith('appdata/g-sheets/t/') && !k.includes('_') && v.v === 2) v.at = 0; await owner.syncNow(); await tick(50); }
  const metaK = [...store.docs.entries()].filter(([k, v]) => k.startsWith('appdata/g-sheets/t/') && !k.includes('_'));
  ok(metaK.every(([, v]) => v.v === 2 || v.err), 'metas intact after unchanged re-mirror: ' + metaK.filter(([, v]) => v.v !== 2 && !v.err).length + ' broken');
  r = await mb.callTool('Google Sheets', 'get_values', { spreadsheetId: 'BOOK1', range: "'顧客マスタ'" }).catch((e) => e);
  ok(r.payload && r.payload.values.length > 1, 'member reads after repeated syncs: ' + (r.code || 'ok'));
  // 12. 暗証番号(PIN)は写しに入らない
  let p12 = await mb.callTool('Google Sheets', 'get_values', { spreadsheetId: 'KIN', range: "'従業員マスタ'" }).catch((e) => e);
  if (p12.code === 'relay_wait') { await owner.syncNow(); await tick(50); p12 = await mb.callTool('Google Sheets', 'get_values', { spreadsheetId: 'KIN', range: "'従業員マスタ'" }); }
  ok(p12.payload.values[0][2] === 'PIN' && p12.payload.values[1][2] === '' && p12.payload.values[2][2] === '' && p12.payload.values[1][1] === '山田', 'PIN blanked in mirror: ' + JSON.stringify(p12.payload.values));
  ok(![...store.docs.values()].some((d) => JSON.stringify(d).includes('9999')), 'PIN nowhere in store');
  // 12b. 写しの空のPINを書き戻しても、本物のPINは消えない。部署は書ける
  await mb.callTool('Google Sheets', 'update_values', { spreadsheetId: 'KIN', range: "'従業員マスタ'!A3:D3", values: [['0002', '田中', '', '営業']] });
  await mb.callTool('Google Sheets', 'append_values', { spreadsheetId: 'KIN', range: "'従業員マスタ'!A1", values: [['0003', '鈴木', '', '現場']] });
  await owner.syncNow(); await tick(50);
  ok(SHEETS.KIN['従業員マスタ'][2][2] === '1111' && SHEETS.KIN['従業員マスタ'][2][3] === '営業', 'real PIN kept, other cells written: ' + JSON.stringify(SHEETS.KIN['従業員マスタ'][2]));
  ok(SHEETS.KIN['従業員マスタ'][3] && SHEETS.KIN['従業員マスタ'][3][0] === '0003', 'append with blank PIN ok: ' + JSON.stringify(SHEETS.KIN['従業員マスタ'][3]));
  const st12 = await owner.status(); ok(!st12.failed.length, 'no failed ops: ' + JSON.stringify(st12.failed.map((f) => f.err)));
  // 12c. 本人がPINを変える(空でない値)は書ける
  await mb.callTool('Google Sheets', 'update_values', { spreadsheetId: 'KIN', range: "'従業員マスタ'!C3", values: [['2222']] });
  await owner.syncNow(); await tick(50);
  ok(SHEETS.KIN['従業員マスタ'][2][2] === '2222', 'PIN change written');
  // 13. 工事の表:お金のタブはメンバーが読めない。ほかのタブは読める
  let m13 = await ma.callTool('Google Sheets', 'get_values', { spreadsheetId: 'REF', range: "'案件一覧'" }).catch((e) => e);
  if (m13.code === 'relay_wait') { await owner.syncNow(); await tick(50); m13 = await ma.callTool('Google Sheets', 'get_values', { spreadsheetId: 'REF', range: "'案件一覧'" }).catch((e) => e); }
  ok(m13.payload && m13.payload.values[1][1] === '山本邸', 'member reads normal reform tab: ' + (m13.code || 'ok'));
  let m14 = await ma.callTool('Google Sheets', 'get_values', { spreadsheetId: 'REF', range: "'お金'" }).catch((e) => e);
  ok(m14 && m14.code === 'relay_denied', 'member denied money tab: ' + (m14 && m14.code));
  ok(![...store.docs.entries()].some(([k, d]) => k.startsWith('appdata/') && JSON.stringify(d).includes('500000')), 'money tab not in shared store');
  ok([...store.docs.entries()].some(([k, d]) => k.startsWith('mgmt/') && JSON.stringify(d).includes('500000')), 'money tab in owner store');
  const t13 = await ma.callTool('Google Sheets', 'get_spreadsheet', { spreadsheetId: 'REF' });
  ok(t13.payload.sheets.some((x) => x.properties.title === '案件一覧'), 'reform titles still visible');
  // 14. 古い画面の札(r なし)・前の版の札(r:6)は取り上げる。今の版の札(r:7)は待つ
  const LP = 'appdata/g-sheets/x/lease';
  store.docs.set(LP, { id: 'oldpage', until: Date.now() + 7 * 864e5, who: '止める札' });
  await owner.syncNow(); await tick(50);
  ok(store.docs.get(LP).id !== 'oldpage' && store.docs.get(LP).r === 7, 'new page takes lease from old/stop lease: ' + JSON.stringify(store.docs.get(LP)));
  store.docs.set(LP, { id: 'v7page', until: Date.now() + 3600e3, who: 'x', r: 6 });
  await owner.syncNow(); await tick(50);
  ok(store.docs.get(LP).id !== 'v7page' && store.docs.get(LP).r === 7, 'new page takes lease from previous release (r:6)');
  store.docs.set(LP, { id: 'newpage2', until: Date.now() + 3600e3, who: 'x', r: 7 });
  await owner.syncNow(); await tick(50);
  ok(store.docs.get(LP).id === 'newpage2', 'new page waits for another new page');
  store.docs.delete(LP);
  // 15. 社労士の帳票:社員の画面では空として読み、書いても何もしない。写しは持ち主の置き場だけ
  SHEETS.KIN['【社労士】労働者名簿'] = [['社員番号', '氏名', '住所'], ['0001', '山田', '東京都テスト区1-2-3']];
  for (let i = 0; i < 3; i++) { await owner.syncNow(); await tick(50); }
  const r15 = await mb.callTool('Google Sheets', 'get_values', { spreadsheetId: 'KIN', range: "'【社労士】労働者名簿'" });
  ok(r15.payload && !r15.payload.values, 'member reads report tab as empty');
  const w15 = await mb.callTool('Google Sheets', 'update_values', { spreadsheetId: 'KIN', range: "'【社労士】労働者名簿'!A1", values: [['x', 'y', 'z']] });
  await mb.callTool('Google Sheets', 'batch_clear_values', { spreadsheetId: 'KIN', ranges: ["'【社労士】労働者名簿'!A5:Z"] });
  ok(w15.payload && w15.payload.updatedRows === 1, 'member report write is accepted quietly');
  await owner.syncNow(); await tick(50);
  ok(SHEETS.KIN['【社労士】労働者名簿'][0][0] === '社員番号', 'member report write not applied to real sheet');
  ok(![...store.docs.entries()].some(([k, d]) => k.startsWith('appdata/') && JSON.stringify(d).includes('テスト区')), 'report tab not in shared store');
  const t15 = await mb.callTool('Google Sheets', 'get_spreadsheet', { spreadsheetId: 'KIN' });
  ok(t15.payload.sheets.some((x) => x.properties.title === '【社労士】労働者名簿'), 'report tab title still listed');
  // 16. 従業員マスタの住所・生年月日は、社員の写しに入らない。書き戻しで本物も消えない
  SHEETS.KIN['従業員マスタ'][0].push('住所', '生年月日');
  SHEETS.KIN['従業員マスタ'].slice(1).forEach((r, i) => { while (r.length < 4) r.push(''); r.push('大阪府テスト市' + i, '1990-01-0' + (i + 1)); });
  { const k16 = 'appdata/g-sheets/t/' + owner._t.tabKey('KIN', '従業員マスタ'); store.docs.get(k16).at = 0; }
  for (let i = 0; i < 2; i++) { await owner.syncNow(); await tick(50); }
  const r16 = await mb.callTool('Google Sheets', 'get_values', { spreadsheetId: 'KIN', range: "'従業員マスタ'" });
  ok(r16.payload.values[0][4] === '住所' && !r16.payload.values[1][4] && !r16.payload.values[1][5] && r16.payload.values[1][3] === '経営', 'address/birthday blanked in mirror: ' + JSON.stringify(r16.payload.values[1]));
  ok(![...store.docs.entries()].some(([k, d]) => k.startsWith('appdata/') && /テスト市|1990-01/.test(JSON.stringify(d))), 'address/birthday nowhere in shared store');
  await mb.callTool('Google Sheets', 'update_values', { spreadsheetId: 'KIN', range: "'従業員マスタ'!A2:F2", values: [['0001', '山田', '', '本社', '', '']] });
  await owner.syncNow(); await tick(50);
  ok(SHEETS.KIN['従業員マスタ'][1][3] === '本社' && SHEETS.KIN['従業員マスタ'][1][4] === '大阪府テスト市0' && SHEETS.KIN['従業員マスタ'][1][5] === '1990-01-01', 'real address/birthday kept: ' + JSON.stringify(SHEETS.KIN['従業員マスタ'][1]));
  const st16 = await owner.status(); ok(!st16.failed.length, 'no failed ops after private tests: ' + JSON.stringify(st16.failed.map((f) => f.err)));
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
