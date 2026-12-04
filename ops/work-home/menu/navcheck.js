#!/usr/bin/env node
/* 迷子チェック(2026-12-04 案A):仕事ホームの画面(parseRoute の case)が、全部どこかの入口から行けるかを確かめる。
   使い方: node navcheck.js <仕事ホームの index.html>
   ・メニューの場所の表(NAV_G)に住所があれば OK
   ・メニューに出さない画面は、下の ELSEWHERE に「どこから行くか」を書く。書いていない画面があれば、失敗(終了コード 1)で止める */
const fs = require('fs');
const f = process.argv[2];
if (!f) { console.error('使い方: node navcheck.js <index.html>'); process.exit(2); }
const s = fs.readFileSync(f, 'utf8');
const ELSEWHERE = {
  apps: 'メニュー → すべてのアプリ',
  app: 'メニュー → アプリ(よく使う・すべてのアプリ)',
  dbcheck: 'メニュー → すべてのアプリ →「データととのえ係」',
  data: '表のリンクから開く中の画面',
  kintai: 'メニュー → 勤怠(画面の上に出る)',
  manage: 'メニュー → 管理者画面 →「アプリと開発予定」(管理する人だけ)',
};
const pr = s.indexOf('function parseRoute('); if (pr < 0) { console.error('parseRoute が見つかりません'); process.exit(2); }
const body = s.slice(pr, s.indexOf('function route()', pr));
const cases = [...body.matchAll(/case '([a-z]+)'/g)].map((m) => m[1]);
const ng = s.indexOf('function NAV_G()'); if (ng < 0) { console.error('NAV_G(メニューの場所の表)が見つかりません'); process.exit(1); }
const nav = s.slice(ng, s.indexOf('function navHere()', ng));
const hashes = new Set([...nav.matchAll(/P\('[^']+', '#([a-z]+)/g)].map((m) => m[1]));
const miss = cases.filter((c) => !hashes.has(c) && !ELSEWHERE[c]);
console.log(`画面 ${cases.length}個 ・ メニューにある ${cases.filter((c) => hashes.has(c)).length}個 ・ ほかの入口 ${cases.filter((c) => !hashes.has(c) && ELSEWHERE[c]).length}個`);
if (miss.length) { console.error(`入口のない画面があります: ${miss.map((c) => '#' + c).join(' ')}\nNAV_G に足すか、ELSEWHERE に入口を書いてください。`); process.exit(1); }
console.log('OK:全部の画面に入口があります');
