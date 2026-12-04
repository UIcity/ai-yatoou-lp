const fs = require('fs');
const src = fs.readFileSync(__dirname + '/86b-addhub.js', 'utf8');
const pick = (start, end) => { const i = src.indexOf(start); const j = src.indexOf(end, i); return src.slice(i, j); };
const code = pick('  const GA_MK', '  async function genSpec') + pick('  /* 前の行の式を', '  async function genRead');
const { genTpl, genFx } = new Function(code + '; return { genTpl, genFx };')();
const M = (o) => '' + o + '';
const ents = [
  { c: 9, r1: 35, r2: 35, tpl: `=IF(COUNTIFS('お金'!A${M(-34)}:A${M(964)},A${M(0)})` },
  { c: 9, r1: 36, r2: 36, tpl: `=IF(COUNTIFS('お金'!A${M(-35)}:A${M(963)},A${M(0)})` },
  { c: 9, r1: 37, r2: 37, tpl: `=IF(COUNTIFS('お金'!A${M(-36)}:A${M(962)},A${M(0)})` },
  { c: 23, r1: 1, r2: 37, tpl: `=B${M(0)}&"｜"&A${M(0)}` },
  { c: 4, r1: 1, r2: 37, tpl: `=IF(R${M(0)}="","",VLOOKUP(R${M(0)},'対応タスク'!$A$2:$V$2000,4,FALSE))` },
];
const L = 37, R = 38; // 0-based: last data row index 37 (sheet row 38), new row index 38 (sheet row 39)
for (const c of [9, 23, 4, 5]) { const t = genTpl(ents, c, L); console.log(c, t ? genFx(t, R) : null); }
console.log('row37 check', genFx(ents[2].tpl, 37));
