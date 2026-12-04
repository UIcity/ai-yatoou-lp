/* formula.js - small dependency-free Google-Sheets-compatible formula engine.
 * Works in browsers (window.__FX) and Node (module.exports).
 * API: parse, extract, expand, recalc, inferFormats, formatValue, parseDisplay, fmtNum.
 */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- values
  class FxErr {
    constructor(code, msg) { this.code = code; this.msg = msg || ''; }
    toString() { return this.code; }
  }
  const ERR = {
    NA: new FxErr('#N/A'), REF: new FxErr('#REF!'), VALUE: new FxErr('#VALUE!'),
    DIV0: new FxErr('#DIV/0!'), NAME: new FxErr('#NAME?'), NUM: new FxErr('#NUM!'),
    NULL: new FxErr('#NULL!'), ERROR: new FxErr('#ERROR!'),
  };
  const ERR_BY_CODE = {};
  for (const k in ERR) ERR_BY_CODE[ERR[k].code] = ERR[k];
  const isErr = (v) => v instanceof FxErr;
  const EMPTY = { empty: true }; // omitted function argument

  class Mat {
    constructor(d) { this.d = d; this.h = d.length; this.w = d.length ? d[0].length : 0; }
    flat() {
      if (!this._f) this._f = this.w === 1 ? this.d.map((r) => r[0]) : [].concat(...this.d);
      return this._f;
    }
  }
  class Ref {
    constructor(T, r1, c1, r2, c2) { this.T = T; this.r1 = r1; this.c1 = c1; this.r2 = r2; this.c2 = c2; }
    get h() { return this.r2 - this.r1 + 1; }
    get w() { return this.c2 - this.c1 + 1; }
  }
  class Lambda { constructor(params, body, env) { this.params = params; this.body = body; this.env = env; } }

  // ---------------------------------------------------------------- dates
  const DAY = 864e5;
  const EPOCH = Date.UTC(1899, 11, 30);
  function ymdSerial(y, m, d) {
    const dt = new Date(0);
    dt.setUTCFullYear(y, m - 1, d);
    dt.setUTCHours(0, 0, 0, 0);
    return Math.round((dt.getTime() - EPOCH) / DAY);
  }
  function serialParts(s) {
    const dt = new Date(EPOCH + Math.floor(s) * DAY);
    return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate(), wd: dt.getUTCDay() };
  }
  const TZ_OFFSET_H = 9; // Asia/Tokyo, no DST
  function dateToSerial(date) { return (date.getTime() - EPOCH) / DAY + TZ_OFFSET_H / 24; }

  // ---------------------------------------------------------------- display string -> value
  const RE_NUM = /^([-+]?)([¥￥$]?)([-+]?)(\d{1,3}(?:,\d{3})+|\d+)?(\.\d+)?(?:[eE]([-+]?\d+))?(%?)$/;
  const RE_DATE = /^(\d{4})([\/\-.])(\d{1,2})\2(\d{1,2})(?:\s*[(（][日月火水木金土][)）])?(?:\s+(\d{1,2}):(\d{2})(?::(\d{2})(\.\d+)?)?)?$/;
  const RE_JDATE = /^(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日(?:\s*[(（][日月火水木金土][)）])?(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;
  const RE_MD = /^(\d{1,2})\/(\d{1,2})$/;
  const RE_TIME = /^(\d{1,2}):(\d{2})(?::(\d{2})(\.\d+)?)?(?:\s*([AaPp][Mm]))?$/;
  function timeFrac(h, mi, s, ms) { return ((+h) * 3600 + (+mi) * 60 + (+(s || 0)) + (ms ? +ms : 0)) / 86400; }
  function validYMD(y, m, d) { return m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 0; }

  // Parse a numeric-looking / date-looking string. Returns number or undefined.
  function parseNumLike(s, nowYear, noMD) {
    if (typeof s !== 'string') return undefined;
    const t = s.trim();
    if (t === '') return undefined;
    let m = RE_NUM.exec(t);
    if (m && (m[4] !== undefined || m[5] !== undefined)) {
      if (m[1] && m[3]) return undefined;
      const ip = m[4] || '';
      if (ip.length > 1 && ip[0] === '0' && !m[2]) return undefined; // "001" stays text
      let v = parseFloat(ip.replace(/,/g, '') + (m[5] || '') + (m[6] !== undefined ? 'e' + m[6] : '') || '0');
      if (!ip && !m[5]) return undefined;
      if (m[1] === '-' || m[3] === '-') v = -v;
      if (m[7]) v /= 100;
      return v;
    }
    if ((m = RE_DATE.exec(t))) {
      const y = +m[1], mo = +m[3], d = +m[4];
      if (!validYMD(y, mo, d)) return undefined;
      let v = ymdSerial(y, mo, d);
      if (m[5] !== undefined) v += timeFrac(m[5], m[6], m[7], m[8]);
      return v;
    }
    if ((m = RE_JDATE.exec(t))) {
      const y = m[1] ? +m[1] : (nowYear || new Date().getFullYear()), mo = +m[2], d = +m[3];
      if (!validYMD(y, mo, d)) return undefined;
      let v = ymdSerial(y, mo, d);
      if (m[4] !== undefined) v += timeFrac(m[4], m[5], m[6]);
      return v;
    }
    if ((m = RE_TIME.exec(t))) {
      let h = +m[1];
      if (m[5]) { const pm = /p/i.test(m[5]); if (h === 12) h = 0; if (pm) h += 12; }
      if (+m[2] > 59) return undefined;
      return timeFrac(h, m[2], m[3], m[4]);
    }
    if (!noMD && (m = RE_MD.exec(t)) && nowYear) {
      const mo = +m[1], d = +m[2];
      if (!validYMD(2000, mo, d)) return undefined;
      return ymdSerial(nowYear, mo, d);
    }
    return undefined;
  }

  // Display string (as get_values returns) -> typed value
  function parseDisplay(s, nowYear) {
    if (s === undefined || s === null || s === '') return null;
    if (typeof s !== 'string') return s;
    if (s === 'TRUE') return true;
    if (s === 'FALSE') return false;
    const n = parseNumLike(s, nowYear); // bare "m/d" -> date in the current year
    return n === undefined ? s : n;
  }

  // ---------------------------------------------------------------- number formatting
  function trimZeros(str) { return str.indexOf('.') >= 0 ? str.replace(/\.?0+$/, '') : str; }
  function roundTo(x, n) { // half away from zero, decimal-safe
    if (!isFinite(x)) return x;
    const sgn = x < 0 ? -1 : 1;
    const r = Number(Math.round(Number(Math.abs(x) + 'e' + n)) + 'e-' + n);
    return isNaN(r) ? x : sgn * r;
  }
  function plainStr(x) { // number -> non-exponent decimal string
    let s = String(x);
    if (!/e/i.test(s)) return s;
    const m = /^(-?)(\d)(?:\.(\d+))?e([-+]\d+)$/i.exec(s);
    const sign = m[1], digits = m[2] + (m[3] || ''), e = +m[4];
    if (e >= 0) return sign + (digits + '0'.repeat(Math.max(0, e - digits.length + 1))).slice(0, e + 1) + (digits.length > e + 1 ? '.' + digits.slice(e + 1) : '');
    return sign + '0.' + '0'.repeat(-e - 1) + digits;
  }
  function expStr(v, sig) {
    const s = v.toExponential(sig - 1);
    const m = /^(-?[\d.]+)e([-+])(\d+)$/.exec(s);
    return trimZeros(m[1]) + 'E' + m[2] + (m[3].length < 2 ? '0' : '') + m[3];
  }
  // Sheets "Automatic"/General number display
  function genFmt(v) {
    if (!isFinite(v)) return '#NUM!';
    if (v === 0) return '0';
    const a = Math.abs(v);
    if (a >= 1e15) return expStr(v, 6);
    if (a < 1e-9) return expStr(v, 6);
    if (Number.isInteger(v)) return String(v);
    const r = Number(v.toPrecision(10));
    return trimZeros(plainStr(r));
  }
  // number -> text in concatenation (&, CONCATENATE, TEXTJOIN)
  function numText(v) {
    if (Number.isInteger(v) && Math.abs(v) < 1e21) return String(v);
    const r = Number(v.toPrecision(15));
    const a = Math.abs(r);
    if (a >= 1e15 || a < 1e-9) return expStr(r, 15);
    return trimZeros(plainStr(r));
  }

  const JA_WD = ['日', '月', '火', '水', '木', '金', '土'];
  const EN_WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const fmtCache = new Map();

  function splitSections(code) {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < code.length; i++) {
      const ch = code[i];
      if (ch === '"') q = !q;
      if (ch === '\\' && !q) { cur += ch + (code[i + 1] || ''); i++; continue; }
      if (ch === ';' && !q) { out.push(cur); cur = ''; continue; }
      cur += ch;
    }
    out.push(cur);
    return out;
  }
  function tokFmt(sec) {
    const toks = []; let i = 0;
    const lit = (s) => { const l = toks[toks.length - 1]; if (l && l.t === 'lit') l.s += s; else toks.push({ t: 'lit', s }); };
    while (i < sec.length) {
      const ch = sec[i];
      if (ch === '"') { const j = sec.indexOf('"', i + 1); lit(sec.slice(i + 1, j < 0 ? sec.length : j)); i = j < 0 ? sec.length : j + 1; continue; }
      if (ch === '\\') { lit(sec[i + 1] || ''); i += 2; continue; }
      if (ch === '[') {
        const j = sec.indexOf(']', i); const inner = sec.slice(i + 1, j < 0 ? sec.length : j); i = j < 0 ? sec.length : j + 1;
        if (inner[0] === '$') lit(inner.slice(1).split('-')[0]);
        else if (/^h+$/i.test(inner)) toks.push({ t: 'h', n: inner.length, el: true });
        else if (/^m+$/i.test(inner)) toks.push({ t: 'm', n: inner.length, el: true });
        else if (/^s+$/i.test(inner)) toks.push({ t: 's', n: inner.length, el: true });
        continue;
      }
      if (ch === '_') { i += 2; continue; }
      if (ch === '*') { i += 2; continue; }
      if (/^(am\/pm|a\/p)/i.test(sec.slice(i))) { const m = /^(am\/pm|a\/p)/i.exec(sec.slice(i)); toks.push({ t: 'ap', s: m[1] }); i += m[1].length; continue; }
      const lc = ch.toLowerCase();
      if ('ymdhs'.includes(lc) && /[a-zA-Z]/.test(ch)) {
        let j = i; while (j < sec.length && sec[j].toLowerCase() === lc) j++;
        toks.push({ t: lc, n: j - i }); i = j; continue;
      }
      if (ch === 'E' && /[-+]/.test(sec[i + 1] || '')) { toks.push({ t: 'E', s: sec[i + 1] }); i += 2; continue; }
      if ('0#?'.includes(ch)) { toks.push({ t: 'dig', s: ch }); i++; continue; }
      if (ch === '.' || ch === ',' || ch === '%' || ch === '@') { toks.push({ t: ch }); i++; continue; }
      lit(ch); i++;
    }
    return toks;
  }
  function compileFmt(code) {
    let c = fmtCache.get(code);
    if (c) return c;
    const secs = splitSections(code).map((s) => {
      const s2 = s.replace(/\[(red|blue|green|black|white|yellow|magenta|cyan|color\d+)\]/gi, '').replace(/\[[<>=][^\]]*\]/g, '');
      if (/^\s*general\s*$/i.test(s2) || s2 === '') return { gen: true, toks: [], pre: '', suf: '' };
      const gm = /^([^"]*?)general(.*)$/i.exec(s2);
      if (gm) return { gen: true, toks: [], pre: gm[1].replace(/\\/g, ''), suf: gm[2].replace(/"/g, '') };
      const toks = tokFmt(s2);
      const date = toks.some((t) => 'ymdhs'.includes(t.t) && t.t.length === 1);
      if (date) { // resolve m = minutes
        const dts = toks.filter((t) => 'ymdhs'.includes(t.t));
        dts.forEach((t, k) => {
          if (t.t === 'm' && !t.el) {
            const prev = dts[k - 1], next = dts[k + 1];
            if ((prev && prev.t === 'h') || (next && next.t === 's')) t.min = true;
          }
        });
      }
      return { gen: false, toks, date, ap: toks.some((t) => t.t === 'ap') };
    });
    c = { secs };
    fmtCache.set(code, c);
    return c;
  }
  function pad(n, w) { const s = String(n); return s.length >= w ? s : '0'.repeat(w - s.length) + s; }
  function fmtDateToks(v, sec) {
    let day = Math.floor(v);
    let secs = Math.round((v - day) * 86400); // Sheets rounds to the second, then truncates fields
    if (secs >= 86400) { day += 1; secs -= 86400; }
    const P = serialParts(day);
    const H = Math.floor(secs / 3600), Mi = Math.floor((secs % 3600) / 60), S = secs % 60;
    let out = '';
    for (const t of sec.toks) {
      switch (t.t) {
        case 'lit': out += t.s; break;
        case 'y': out += t.n <= 2 ? pad(P.y % 100, 2) : String(P.y); break;
        case 'm':
          if (t.el) out += pad(Math.floor((v * 1440) + 1e-6), t.n);
          else if (t.min) out += t.n >= 2 ? pad(Mi, 2) : String(Mi);
          else if (t.n <= 2) out += t.n === 2 ? pad(P.m, 2) : String(P.m);
          else out += P.m + '月';
          break;
        case 'd':
          if (t.n <= 2) out += t.n === 2 ? pad(P.d, 2) : String(P.d);
          else out += t.n === 3 ? JA_WD[P.wd] : JA_WD[P.wd] + '曜日';
          break;
        case 'h': {
          if (t.el) { out += pad(Math.floor(v * 24 + 1e-6), t.n); break; }
          let h = H; if (sec.ap) { h = h % 12; if (h === 0) h = 12; }
          out += t.n >= 2 ? pad(h, 2) : String(h); break;
        }
        case 's': out += t.n >= 2 ? pad(S, 2) : String(S); break;
        case 'ap': out += /^a\/p$/i.test(t.s) ? (H < 12 ? 'a' : 'p') : (H < 12 ? 'AM' : 'PM'); break;
        case '.': out += '.'; break;
        case ',': out += ','; break;
        case 'dig': out += '0'; break;
        default: break;
      }
    }
    return out;
  }
  function fmtNumToks(v, toks) {
    // v >= 0 here (sign handled by caller)
    let pct = 0, dot = -1, sci = null;
    toks.forEach((t, k) => { if (t.t === '%') pct++; if (t.t === '.' && dot < 0) dot = k; if (t.t === 'E' && !sci) sci = k; });
    if (!toks.some((t) => t.t === 'dig')) { // only literals / @
      return toks.map((t) => (t.t === 'lit' ? t.s : t.t === '@' ? genFmt(v) : t.t === '%' ? '%' : '')).join('');
    }
    v = v * Math.pow(100, pct);
    const end = sci !== null ? sci : toks.length;
    const intT = [], fracT = [];
    toks.forEach((t, k) => { if (t.t !== 'dig' || k >= end) return; if (dot >= 0 && k > dot) fracT.push(t); else intT.push(t); });
    let firstDig = toks.findIndex((t) => t.t === 'dig'), lastInt = -1;
    toks.forEach((t, k) => { if (t.t === 'dig' && (dot < 0 || k < dot) && k < end) lastInt = k; });
    const group = toks.some((t, k) => t.t === ',' && k > firstDig && k < (lastInt >= 0 ? lastInt : 0));
    let scale = 0; // trailing commas scale by 1000
    for (let k = (dot >= 0 ? dot : end) - 1; k >= 0 && toks[k].t === ','; k--) scale++;
    if (scale && !group) v /= Math.pow(1000, scale);
    let exp = 0;
    if (sci !== null && v !== 0) { exp = Math.floor(Math.log10(v)); const ni = Math.max(1, intT.length); exp -= ni - 1; v /= Math.pow(10, exp); }
    const nf = fracT.length, minF = fracT.filter((t) => t.s === '0').length;
    const x = roundTo(v, nf);
    let [ip, fp = ''] = x.toFixed(nf).split('.');
    if (sci !== null && ip.length > Math.max(1, intT.length)) { v /= 10; exp += 1; [ip, fp = ''] = roundTo(v, nf).toFixed(nf).split('.'); }
    while (fp.length > minF && fp[fp.length - 1] === '0') fp = fp.slice(0, -1);
    const minI = intT.filter((t) => t.s === '0').length;
    if (ip === '0' && minI === 0) ip = '';
    while (ip.length < minI) ip = '0' + ip;
    if (group) ip = ip.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    let out = '', didInt = false, didFrac = false;
    toks.forEach((t, k) => {
      if (k >= end) {
        if (k === sci) out += 'E' + (exp < 0 ? '-' : t.s === '+' ? '+' : '') + pad(Math.abs(exp), toks.slice(k + 1).filter((u) => u.t === 'dig').length || 1);
        else if (t.t === 'lit') out += t.s;
        return;
      }
      if (t.t === 'dig') {
        if (dot >= 0 && k > dot) { if (!didFrac) { out += fp; didFrac = true; } }
        else if (!didInt) { out += ip; didInt = true; }
      } else if (t.t === '.') { if (k === dot && fp !== '') out += '.'; }
      else if (t.t === ',') { /* grouping handled */ }
      else if (t.t === '%') out += '%';
      else if (t.t === 'lit') out += t.s;
      else if (t.t === '@') out += genFmt(v);
    });
    return out;
  }
  // Format a number with a Sheets number-format code.
  function fmtNum(v, code) {
    if (!code || /^\s*general\s*$/i.test(code)) return genFmt(v);
    if (!isFinite(v)) return '#NUM!';
    const c = compileFmt(code);
    const S = c.secs;
    let sec, neg = false, a = v;
    if (S.length === 1) { sec = S[0]; neg = v < 0; a = Math.abs(v); }
    else if (v > 0 || (v === 0 && S.length < 3)) sec = S[0];
    else if (v < 0) { sec = S[1]; a = -v; }
    else sec = S[2];
    if (sec.gen) return (neg ? '-' : '') + (sec.pre || '') + genFmt(a) + (sec.suf || '');
    if (sec.date) return (v < 0 ? '-' : '') + fmtDateToks(Math.abs(v), sec);
    const body = fmtNumToks(a, sec.toks);
    if (neg && /[1-9]/.test(body)) return '-' + body;
    return body;
  }

  // value -> display string
  function formatValue(v, code) {
    if (v === null || v === undefined) return '';
    if (v instanceof FxErr) return v.code;
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    if (typeof v === 'string') return v;
    if (typeof v === 'number') return fmtNum(v, code);
    if (v instanceof Mat) return formatValue(v.d[0][0], code);
    return '';
  }

  // ---------------------------------------------------------------- parser
  class FxSyntaxError extends Error {
    constructor(msg, src, pos) { super(msg + ' at ' + pos + ' in: ' + String(src).slice(0, 120)); this.name = 'FxSyntaxError'; this.pos = pos; }
  }
  const M0 = '\uE000', M1 = '\uE001'; // relative-row markers used by templates
  function colIdx(s) { let n = 0; for (const ch of s.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; }
  function colName(i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  const RE_CELL = /(\$?)([A-Za-z]{1,3})(?:(\$?)(\d+)|\uE000(-?\d+)\uE001)/y;
  const RE_COLONLY = /(\$?)([A-Za-z]{1,3})(?![A-Za-z0-9_\uE000])/y;
  const RE_WORD = /[A-Za-z_\u0080-\uDFFF\uF900-\uFFFF][A-Za-z0-9_.\u0080-\uDFFF\uF900-\uFFFF]*/y;
  const RE_NUMTOK = /(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/y;
  const RE_ERRTOK = /#(?:N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!|ERROR!)/y;
  const WORDCH = /[A-Za-z0-9_.(\u0080-\uDFFF\uF900-\uFFFF]/;

  function parse(src) {
    if (typeof src !== 'string') throw new FxSyntaxError('formula must be a string', src, 0);
    const s = src;
    let i = s[0] === '=' ? 1 : 0;
    const err = (m) => { throw new FxSyntaxError(m, s, i); };
    const ws = () => { while (i < s.length && (s[i] === ' ' || s[i] === '\n' || s[i] === '\r' || s[i] === '\t')) i++; };
    const peek = () => { ws(); return s[i]; };
    const sticky = (re) => { re.lastIndex = i; const m = re.exec(s); return m; };

    function cellPart(m) {
      const rel = m[5] !== undefined;
      return { c: colIdx(m[2]), r: rel ? +m[5] : +m[4] - 1, rel, ca: m[1] === '$', ra: m[3] === '$' };
    }
    function tryRef(sheet) {
      const start = i;
      let m = sticky(RE_CELL);
      if (m) {
        i += m[0].length;
        const a = cellPart(m);
        if (s[i] === ':') {
          i++;
          let m2 = sticky(RE_CELL);
          if (m2) { i += m2[0].length; const b = cellPart(m2); return refNode(sheet, a, b); }
          m2 = sticky(RE_COLONLY);
          if (m2) { i += m2[0].length; return refNode(sheet, a, { c: colIdx(m2[2]), r: Infinity, rel: false }); }
          i = start; return null;
        }
        if (i < s.length && WORDCH.test(s[i])) { i = start; return null; }
        return refNode(sheet, a, a);
      }
      m = sticky(RE_COLONLY);
      if (m && s[i + m[0].length] === ':') {
        const j = i; i += m[0].length + 1;
        const m2 = sticky(RE_COLONLY);
        if (m2) { i += m2[0].length; return refNode(sheet, { c: colIdx(m[2]), r: 0, rel: false }, { c: colIdx(m2[2]), r: Infinity, rel: false }); }
        i = j;
      }
      i = start; return null;
    }
    function refNode(sheet, a, b) {
      return { t: 'ref', sheet, r1: a.r, r1rel: a.rel, c1: a.c, r2: b.r, r2rel: b.rel, c2: b.c };
    }
    function parseExpr() { return parseCmp(); }
    function parseCmp() {
      let a = parseCat();
      for (;;) {
        ws();
        const two = s.substr(i, 2);
        let op = null;
        if (two === '<=' || two === '>=' || two === '<>') op = two;
        else if (s[i] === '=' || s[i] === '<' || s[i] === '>') op = s[i];
        if (!op) return a;
        i += op.length;
        a = { t: 'op', op, a, b: parseCat() };
      }
    }
    function parseCat() {
      let a = parseAdd();
      while (peek() === '&') { i++; a = { t: 'op', op: '&', a, b: parseAdd() }; }
      return a;
    }
    function parseAdd() {
      let a = parseMul();
      for (;;) { const c = peek(); if (c !== '+' && c !== '-') return a; i++; a = { t: 'op', op: c, a, b: parseMul() }; }
    }
    function parseMul() {
      let a = parsePow();
      for (;;) { const c = peek(); if (c !== '*' && c !== '/') return a; i++; a = { t: 'op', op: c, a, b: parsePow() }; }
    }
    function parsePow() {
      let a = parseUnary();
      while (peek() === '^') { i++; a = { t: 'op', op: '^', a, b: parseUnary() }; }
      return a;
    }
    function parseUnary() {
      const c = peek();
      if (c === '-') { i++; return { t: 'neg', a: parseUnary() }; }
      if (c === '+') { i++; return parseUnary(); }
      return parsePostfix();
    }
    function parsePostfix() {
      let a = parsePrimary();
      for (;;) {
        const c = peek();
        if (c === '%') { i++; a = { t: 'pct', a }; continue; }
        if (c === '(' && (a.t === 'fn' || a.t === 'call' || a.t === 'name')) { // lambda invocation: LAMBDA(x,..)(args)
          i++; a = { t: 'call', f: a, args: parseArgs() }; continue;
        }
        return a;
      }
    }
    function parseArgs() { // after '('
      const args = [];
      if (peek() === ')') { i++; return args; }
      for (;;) {
        const c = peek();
        if (c === ',' || c === ')') args.push({ t: 'empty' });
        else args.push(parseExpr());
        const d = peek();
        if (d === ',') { i++; continue; }
        if (d === ')') { i++; return args; }
        err('expected , or )');
      }
    }
    function parsePrimary() {
      const c = peek();
      if (c === undefined) err('unexpected end of formula');
      if (c === '(') { i++; const e = parseExpr(); if (peek() !== ')') err('expected )'); i++; return e; }
      if (c === '{') {
        i++; const rows = [[]];
        for (;;) {
          if (peek() === '}') { i++; break; }
          rows[rows.length - 1].push(parseExpr());
          const d = peek();
          if (d === ',' || d === '\\') { i++; continue; }
          if (d === ';') { i++; rows.push([]); continue; }
          if (d === '}') { i++; break; }
          err('bad array literal');
        }
        return { t: 'arr', rows };
      }
      if (c === '"') {
        let j = i + 1, out = '';
        for (;;) {
          if (j >= s.length) err('unterminated string');
          if (s[j] === '"') { if (s[j + 1] === '"') { out += '"'; j += 2; continue; } break; }
          out += s[j++];
        }
        i = j + 1; return { t: 'str', v: out };
      }
      if (c === "'") {
        let j = i + 1, name = '';
        for (;;) {
          if (j >= s.length) err('unterminated sheet name');
          if (s[j] === "'") { if (s[j + 1] === "'") { name += "'"; j += 2; continue; } break; }
          name += s[j++];
        }
        i = j + 1;
        if (s[i] !== '!') err('expected ! after sheet name');
        i++;
        const r = tryRef(name);
        if (!r) err('bad reference after sheet name');
        return r;
      }
      if (c === '#') { const m = sticky(RE_ERRTOK); if (!m) err('bad error literal'); i += m[0].length; return { t: 'err', v: m[0] }; }
      if (/[0-9.]/.test(c)) { const m = sticky(RE_NUMTOK); if (!m) err('bad number'); i += m[0].length; return { t: 'num', v: parseFloat(m[0]) }; }
      // word: sheet!ref, ref, function, name, structured ref
      const mw = sticky(RE_WORD);
      if (mw && s[i + mw[0].length] === '!') { i += mw[0].length + 1; const r = tryRef(mw[0]); if (!r) err('bad reference'); return r; }
      const r = tryRef(null);
      if (r) return r;
      if (!mw) err('unexpected character ' + JSON.stringify(c));
      const w = mw[0]; i += w.length;
      if (peek() === '(') { i++; return { t: 'fn', name: w.toUpperCase().replace(/^_XLFN\./, ''), args: parseArgs() }; }
      if (s[i] === '[') return parseSref(w);
      const W = w.toUpperCase();
      if (W === 'TRUE' || W === 'FALSE') return { t: 'bool', v: W === 'TRUE' };
      return { t: 'name', name: w };
    }
    function parseSref(table) {
      // Table[col] | Table[[#This Row],[col]] | Table[#All]
      let depth = 0, j = i, inner = '';
      for (; j < s.length; j++) {
        if (s[j] === '[') depth++;
        if (s[j] === ']') { depth--; if (depth === 0) break; }
      }
      inner = s.slice(i + 1, j); i = j + 1;
      const parts = inner.match(/\[[^\]]*\]/g) || [inner];
      let col = null, thisRow = false, all = false;
      for (let p of parts) {
        p = p.replace(/^\[|\]$/g, '');
        if (/^#this row$/i.test(p) || p === '@') thisRow = true;
        else if (/^#all$/i.test(p)) all = true;
        else if (/^#(data|headers|totals)$/i.test(p)) { /* default data */ }
        else col = p;
      }
      return { t: 'sref', table, col, thisRow, all };
    }
    ws();
    if (i >= s.length) err('empty formula');
    const node = parseExpr();
    ws();
    if (i < s.length) err('unexpected ' + JSON.stringify(s[i]));
    return node;
  }

  // ---------------------------------------------------------------- templates (extract / expand)
  // Replace relative row numbers in A1 refs with markers so filled-down formulas compare equal.
  function toTemplate(f, r) {
    let out = '', i = 0;
    const n = f.length;
    while (i < n) {
      const ch = f[i];
      if (ch === M0 || ch === M1) throw new Error('formula contains reserved marker char');
      if (ch === '"') { let j = i + 1; while (j < n) { if (f[j] === '"') { if (f[j + 1] === '"') { j += 2; continue; } break; } j++; } out += f.slice(i, j + 1); i = j + 1; continue; }
      if (ch === "'") { let j = i + 1; while (j < n) { if (f[j] === "'") { if (f[j + 1] === "'") { j += 2; continue; } break; } j++; } out += f.slice(i, j + 1); i = j + 1; continue; }
      if (ch === '[') { let d = 0, j = i; for (; j < n; j++) { if (f[j] === '[') d++; if (f[j] === ']') { d--; if (d === 0) break; } } out += f.slice(i, j + 1); i = j + 1; continue; }
      const prev = i > 0 ? f[i - 1] : '';
      const prevWord = /[A-Za-z0-9_.\u0080-\uDFFF\uF900-\uFFFF]/.test(prev);
      if (/[0-9]/.test(ch) && !prevWord) { const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(f.slice(i)); out += m[0]; i += m[0].length; continue; }
      if (/[A-Za-z_$\u0080-\uDFFF\uF900-\uFFFF]/.test(ch) && !prevWord) {
        const m = /^[A-Za-z0-9_.$\u0080-\uDFFF\uF900-\uFFFF]+/.exec(f.slice(i));
        const w = m[0]; i += w.length;
        if (f[i] === '!' || f[i] === '(' || f[i] === '[') { out += w; continue; }
        const c = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/.exec(w);
        if (c && !c[3]) out += c[1] + c[2] + M0 + (+c[4] - 1 - r) + M1;
        else out += w;
        continue;
      }
      out += ch; i++;
    }
    return out;
  }
  function fromTemplate(tpl, r) { return tpl.replace(/\uE000(-?\d+)\uE001/g, (_, o) => String(r + +o + 1)); }

  function cellFormula(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'string') return v[0] === '=' ? v : null;
    if (typeof v === 'object' && typeof v.formulaValue === 'string') return v.formulaValue;
    return null;
  }
  // grid: rows of userEnteredValue objects (or formula strings). gtRows (optional): display strings,
  // used to record cells that currently show spilled output (non-input cells).
  function extract(grid, gtRows) {
    const byCol = new Map();
    grid.forEach((row, r) => (row || []).forEach((v, c) => {
      const f = cellFormula(v);
      if (f === null) return;
      if (!byCol.has(c)) byCol.set(c, []);
      byCol.get(c).push([r, toTemplate(f, r)]);
    }));
    const out = [];
    [...byCol.keys()].sort((a, b) => a - b).forEach((c) => {
      let cur = null;
      for (const [r, tpl] of byCol.get(c)) {
        if (cur && cur.r2 === r - 1 && cur.tpl === tpl) cur.r2 = r;
        else { cur = { c, r1: r, r2: r, tpl }; out.push(cur); }
      }
    });
    const spec = { f: out };
    if (gtRows) {
      const sp = [];
      const nc = Math.max(0, ...gtRows.map((r) => (r ? r.length : 0)));
      for (let c = 0; c < nc; c++) {
        let cur = null;
        for (let r = 0; r < gtRows.length; r++) {
          const s = gtRows[r] && gtRows[r][c];
          const v = grid[r] && grid[r][c];
          const isOut = s !== undefined && s !== '' && (v === undefined || v === null || (typeof v === 'object' && !Object.keys(v).length));
          if (isOut) { if (cur && cur[2] === r - 1) cur[2] = r; else { cur = [c, r, r]; sp.push(cur); } }
        }
      }
      if (sp.length) spec.spill = sp;
      // cells typed as text in Sheets whose display string would be coerced to a number/date/bool
      const tx = [];
      for (let c = 0; c < nc; c++) {
        let cur = null;
        for (let r = 0; r < gtRows.length; r++) {
          const v = grid[r] && grid[r][c];
          const isTxt = v && typeof v === 'object' && typeof v.stringValue === 'string' && typeof parseDisplay(v.stringValue, 2000) !== 'string';
          if (isTxt) { if (cur && cur[2] === r - 1) cur[2] = r; else { cur = [c, r, r]; tx.push(cur); } }
        }
      }
      if (tx.length) spec.txt = tx;
    }
    return spec;
  }
  function expand(fspec) {
    const m = new Map();
    for (const e of fspec.f || []) for (let r = e.r1; r <= e.r2; r++) m.set(r + ',' + e.c, fromTemplate(e.tpl, r));
    return m;
  }

  // ---------------------------------------------------------------- format inference
  function classifyDisplay(s) {
    let m;
    if ((m = /^-?[¥￥](-?)[\d,]+(?:\.(\d+))?$/.exec(s))) return { code: '¥#,##0' + (m[2] ? '.' + '0'.repeat(m[2].length) : ''), w: 10 };
    if ((m = /^-?[\d,]+(?:\.(\d+))?%$/.exec(s))) return { code: '0' + (m[1] ? '.' + '0'.repeat(m[1].length) : '') + '%', w: 10 };
    if ((m = /^-?\d{1,3}(?:,\d{3})+(?:\.(\d+))?$/.exec(s))) return { code: '#,##0' + (m[1] ? '.' + '0'.repeat(m[1].length) : ''), w: 10 };
    if ((m = /^-?(\d+)(?:\.(\d+))?$/.exec(s))) {
      if (m[2] && /0$/.test(m[2])) return { code: '0.' + '0'.repeat(m[2].length), w: 10 };
      if (m[1].length >= 4 && !m[2]) return { code: 'General', w: 5 };
      return { code: 'General', w: 1 };
    }
    if ((m = /^(\d{4})([\/\-.])(\d{1,2})\2(\d{1,2})(?:\s+(\d{1,2}):(\d{2})(:\d{2})?)?$/.exec(s))) {
      const mm = m[3].length === 2 ? 'mm' : 'm', dd = m[4].length === 2 ? 'dd' : 'd';
      const def = (m[3].length === 2 && m[3][0] === '0') || m[3].length === 1 || (m[4].length === 2 && m[4][0] === '0') || m[4].length === 1;
      let code = 'yyyy' + m[2] + mm + m[2] + dd;
      if (m[5] !== undefined) code += ' ' + (m[5].length === 2 ? 'hh' : 'h') + ':mm' + (m[7] ? ':ss' : '');
      return { code, w: def ? 10 : 2 };
    }
    if ((m = /^(\d{1,2})\/(\d{1,2})$/.exec(s))) {
      const def = m[1].length === 1 || m[2].length === 1 || m[1][0] === '0' || m[2][0] === '0';
      return { code: (m[1].length === 2 ? 'mm' : 'm') + '/' + (m[2].length === 2 ? 'dd' : 'd'), w: def ? 10 : 2 };
    }
    if ((m = /^(\d{4})年(\d{1,2})月(\d{1,2})日$/.exec(s))) return { code: 'yyyy"年"' + (m[2].length === 2 ? 'mm' : 'm') + '"月"' + (m[3].length === 2 ? 'dd' : 'd') + '"日"', w: 10 };
    if ((m = /^(\d{1,2})月(\d{1,2})日$/.exec(s))) return { code: 'm"月"d"日"', w: 10 };
    if ((m = /^(\d{1,2}):(\d{2})(:\d{2})?$/.exec(s))) return { code: (m[1].length === 2 ? 'hh' : 'h') + ':mm' + (m[3] ? ':ss' : ''), w: 5 };
    return null;
  }
  // Learn display formats of formula / spill cells from ground-truth display strings.
  // Returns { c: {col: code}, x: {"r,c": code} } (column defaults + per-cell overrides).
  function inferFormats(gtRows, fspec, opts) {
    const year = (opts && opts.year) || 2000;
    const cells = [];
    for (const e of fspec.f || []) for (let r = e.r1; r <= e.r2; r++) cells.push([r, e.c]);
    for (const [c, r1, r2] of fspec.spill || []) for (let r = r1; r <= r2; r++) cells.push([r, c]);
    const votes = new Map();
    const info = [];
    for (const [r, c] of cells) {
      const s = gtRows[r] && gtRows[r][c];
      if (!s) continue;
      const k = classifyDisplay(s);
      if (!k) continue;
      info.push([r, c, s, k]);
      if (!votes.has(c)) votes.set(c, new Map());
      const vm = votes.get(c);
      vm.set(k.code, (vm.get(k.code) || 0) + k.w);
    }
    const fmt = { c: {}, x: {} };
    for (const [c, vm] of votes) {
      let best = 'General', bw = -1;
      for (const [code, w] of vm) if (w > bw) { best = code; bw = w; }
      if (best !== 'General') fmt.c[c] = best;
    }
    for (const [r, c, s, k] of info) {
      const def = fmt.c[c] || 'General';
      const v = parseNumLike(s, year);
      if (v === undefined) continue;
      if (fmtNum(v, def) === s) continue;
      fmt.x[r + ',' + c] = k.code;
    }
    if (opts && typeof opts.values === 'function') refineFormats(fmt, gtRows, cells, opts.values);
    return fmt;
  }
  function zeroHide(code) {
    if (code.indexOf(';') >= 0) return code;
    return code === 'General' ? 'General;-General;""' : code + ';-' + code + ';""';
  }
  function affixCode(s) {
    const m = /^([^\d]*?)(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)([^\d]*)$/.exec(s);
    if (!m || (!m[1] && !m[3])) return null;
    const k = classifyDisplay(m[2]);
    if (!k) return null;
    const q = (t) => (t ? '"' + t.replace(/"/g, '') + '"' : '');
    const base = k.code === 'General' ? '0' : k.code;
    return q(m[1]) + base + q(m[3]);
  }
  // Use computed values to pick, per column, the format code that reproduces most displays.
  function refineFormats(fmt, gtRows, cells, values) {
    const byCol = new Map();
    for (const [r, c] of cells) {
      const v = values(r, c);
      if (typeof v !== 'number') continue;
      const s = (gtRows[r] && gtRows[r][c]) || '';
      if (!byCol.has(c)) byCol.set(c, []);
      byCol.get(c).push([r, v, s]);
    }
    for (const [c, list] of byCol) {
      const old = fmt.c[c] || 'General';
      const ok = (v, s, code) => code && fmtNum(v, code) === s;
      const accept = list.map(([r, v, s]) => {
        const k = classifyDisplay(s);
        const cands = s === '' ? [] : [old, fmt.x[r + ',' + c], k && k.code, affixCode(s), 'General'];
        return [...new Set(cands.filter((code) => ok(v, s, code)))];
      });
      const count = new Map();
      accept.forEach((a) => a.forEach((code) => count.set(code, (count.get(code) || 0) + 1)));
      let def = old, best = count.get(old) || 0;
      for (const [code, n] of count) if (n > best) { def = code; best = n; }
      const zeros = list.filter(([, v]) => v === 0);
      if (zeros.length && zeros.every(([, , s]) => s === '')) def = zeroHide(def);
      if (def === 'General') delete fmt.c[c]; else fmt.c[c] = def;
      list.forEach(([r, v, s], i) => {
        const key = r + ',' + c;
        const prev = fmt.x[key];
        delete fmt.x[key];
        if (ok(v, s, def)) return;
        const alt = s === '' ? (v === 0 ? zeroHide(def) : null) : accept[i][0];
        if (alt && ok(v, s, alt)) { fmt.x[key] = alt; return; }
        // no code reproduces the display (e.g. volatile NOW()): keep the shape-based guess
        const k = classifyDisplay(s);
        const guess = prev || (k && k.code);
        if (guess && guess !== def) fmt.x[key] = guess;
      });
    }
  }
  // Learn display formats for a whole book from ground truth (two passes: shape-based, then value-based).
  // gtByTab: { [title]: displayRows }. Returns { [title]: fmt } and also stores fmt on book.tabs.
  function learnFormats(book, gtByTab, opts) {
    opts = opts || {};
    const year = opts.year || serialParts(Math.floor(dateToSerial(opts.now instanceof Date ? opts.now : new Date()))).y;
    for (const t of Object.keys(book.tabs)) book.tabs[t].fmt = inferFormats(gtByTab[t] || [], book.tabs[t].f || { f: [] }, { year });
    const e = new Engine(book, opts);
    for (const T of tabOrder(e)) for (const F of T.forms.values()) e.evalF(F);
    const out = {};
    for (const t of Object.keys(book.tabs)) {
      const T = e.tab(t);
      const values = (r, c) => { const k = r * CW + c; const F = T.forms.get(k); if (F) return F.spill ? F.v.d[0][0] : F.v; const o = T.own.get(k); return o ? o.F.v.d[o.i][o.j] : undefined; };
      const fs = book.tabs[t].f || { f: [] };
      const extra = [];
      for (const k of T.own.keys()) extra.push([k % CW, Math.floor(k / CW), Math.floor(k / CW)]);
      const spec = { f: fs.f, spill: (fs.spill || []).concat(extra) };
      out[t] = book.tabs[t].fmt = inferFormats(gtByTab[t] || [], spec, { year, values });
    }
    return out;
  }

  // ---------------------------------------------------------------- engine helpers
  function typeRank(v) { return typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : typeof v === 'boolean' ? 2 : 3; }
  function numEq(a, b) { return a === b || Math.abs(a - b) <= 5e-16 * Math.max(Math.abs(a), Math.abs(b)); }
  function cmpVals(a, b) { // Sheets comparison: returns -1/0/1
    const ta = typeof a;
    if (ta === typeof b) {
      if (ta === 'string') { if (a === b) return 0; const x = a.toLowerCase(), y = b.toLowerCase(); return x === y ? 0 : x < y ? -1 : 1; }
      if (ta === 'number') return numEq(a, b) ? 0 : a < b ? -1 : 1;
    }
    if (a === null && b === null) return 0;
    if (a === null) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0;
    if (b === null) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0;
    const ra = typeRank(a), rb = typeRank(b);
    if (ra !== rb) return ra < rb ? -1 : 1;
    if (ra === 0) return numEq(a, b) ? 0 : a < b ? -1 : 1;
    if (ra === 1) { const x = a.toLowerCase(), y = b.toLowerCase(); return x === y ? 0 : x < y ? -1 : 1; }
    return a === b ? 0 : a ? 1 : -1;
  }
  function numKey(n) { return 'n' + Number(n.toPrecision(15)); }
  function eqKey(v) {
    if (v === null || v === '') return 'b';
    if (typeof v === 'number') return numKey(v);
    if (typeof v === 'string') return 's' + v.toLowerCase();
    if (typeof v === 'boolean') return 'B' + v;
    return 'e' + v.code;
  }
  function wildRe(p) {
    let out = '';
    for (let i = 0; i < p.length; i++) {
      const ch = p[i];
      if (ch === '~' && i + 1 < p.length && '*?~'.includes(p[i + 1])) { out += '\\' + p[++i]; continue; }
      if (ch === '*') out += '[\\s\\S]*';
      else if (ch === '?') out += '[\\s\\S]';
      else out += ch.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
    }
    return new RegExp('^' + out + '$', 'i');
  }
  const hasWild = (s) => /[*?]/.test(s);

  // ---- criteria for *IF(S)
  const critCache = new Map();
  function compileCrit(c, year) {
    if (c instanceof FxErr) return { err: c };
    if (c === null) c = '';
    const ck = typeof c + ':' + String(c);
    let p = critCache.get(ck);
    if (p) return p;
    p = buildCrit(c, year);
    critCache.set(ck, p);
    return p;
  }
  function buildCrit(c, year) {
    if (typeof c === 'number') { const k = numKey(c); return { keys: [k], test: (v) => typeof v === 'number' && numEq(v, c) }; }
    if (typeof c === 'boolean') return { keys: ['B' + c], test: (v) => v === c };
    const m = /^(<=|>=|<>|<|>|=)?([\s\S]*)$/.exec(c);
    const op = m[1] || '', rest = m[2];
    const lo = rest.toLowerCase();
    const n = parseNumLike(rest, year);
    const isBool = /^(true|false)$/i.test(rest);
    const bv = /^true$/i.test(rest);
    if (op === '' || op === '=') {
      if (rest === '') return { keys: ['b'], test: (v) => v === null || v === '' };
      if (n !== undefined) return { keys: [numKey(n), 's' + lo], test: (v) => (typeof v === 'number' ? numEq(v, n) : typeof v === 'string' && v.toLowerCase() === lo) };
      if (isBool) return { keys: ['B' + bv, 's' + lo], test: (v) => v === bv || (typeof v === 'string' && v.toLowerCase() === lo) };
      if (hasWild(rest)) { const re = wildRe(rest); return { test: (v) => typeof v === 'string' && re.test(v) }; }
      return { keys: ['s' + lo], test: (v) => typeof v === 'string' && v.toLowerCase() === lo };
    }
    if (op === '<>') {
      if (rest === '') return { test: (v) => v !== null && v !== '' };
      if (n !== undefined) return { test: (v) => !(typeof v === 'number' ? numEq(v, n) : typeof v === 'string' && v.toLowerCase() === lo) };
      if (isBool) return { test: (v) => v !== bv };
      if (hasWild(rest)) { const re = wildRe(rest); return { test: (v) => !(typeof v === 'string' && re.test(v)) }; }
      return { test: (v) => !(typeof v === 'string' && v.toLowerCase() === lo) };
    }
    const cmp = op === '<' ? (x) => x < 0 : op === '>' ? (x) => x > 0 : op === '<=' ? (x) => x <= 0 : (x) => x >= 0;
    if (n !== undefined) return { test: (v) => typeof v === 'number' && cmp(numEq(v, n) ? 0 : v < n ? -1 : 1) };
    if (rest === '') return { test: () => false };
    return { test: (v) => typeof v === 'string' && cmp(v.toLowerCase() === lo ? 0 : v.toLowerCase() < lo ? -1 : 1) };
  }

  // ---------------------------------------------------------------- engine
  const CW = 32768; // column key width
  // Functions whose result may be an array (spills)
  const SPILL_FNS = new Set(['FILTER', 'SORT', 'SORTN', 'UNIQUE', 'QUERY', 'VSTACK', 'HSTACK', 'ARRAYFORMULA', 'MAP', 'BYROW', 'BYCOL',
    'MAKEARRAY', 'CHOOSECOLS', 'CHOOSEROWS', 'TRANSPOSE', 'SEQUENCE', 'SPLIT', 'FLATTEN', 'TOCOL', 'TOROW', 'IMPORTRANGE', 'WRAPROWS', 'WRAPCOLS']);
  const PASS_FNS = new Set(['IF', 'IFS', 'IFERROR', 'IFNA', 'SWITCH', 'LET', 'CHOOSE']);
  function mayArray(n) {
    switch (n.t) {
      case 'arr': return n.rows.length > 1 || n.rows[0].length > 1 || n.rows.some((r) => r.some(mayArray));
      case 'ref': return !(n.r1 === n.r2 && n.r1rel === n.r2rel && n.c1 === n.c2);
      case 'name': return true;
      case 'op': return mayArray(n.a) || mayArray(n.b);
      case 'neg': case 'pct': return mayArray(n.a);
      case 'call': return true;
      case 'fn':
        if (SPILL_FNS.has(n.name)) return true;
        if (n.name === 'LET') return mayArray(n.args[n.args.length - 1]);
        if (PASS_FNS.has(n.name)) return n.args.some(mayArray);
        if (n.name === 'INDEX') {
          const ra = n.args[1], ca = n.args[2];
          const zero = (a) => !a || a.t === 'empty' || (a.t === 'num' && a.v === 0);
          if (zero(ra)) return true;
          if (n.args.length >= 3 && zero(ca)) return true;
          return false;
        }
        if (n.name === 'ROW' || n.name === 'COLUMN') return n.args.length > 0 && mayArray(n.args[0]);
        return false;
      default: return false;
    }
  }

  // Mark row-independent subtrees (no relative refs, names, ROW()/COLUMN()) and memoize the maximal ones.
  function markInv(n, parentInv) {
    let inv;
    const kids = [];
    if (n.a) kids.push(n.a);
    if (n.b) kids.push(n.b);
    if (n.args) kids.push(...n.args);
    if (n.rows) n.rows.forEach((r) => kids.push(...r));
    switch (n.t) {
      case 'ref': inv = !n.r1rel && !n.r2rel; break;
      case 'name': case 'sref': case 'call': inv = false; break;
      case 'fn': inv = !((n.name === 'ROW' || n.name === 'COLUMN') && !n.args.length) && n.name !== 'RAND' && n.name !== 'LAMBDA' && n.name !== 'LET'; break;
      default: inv = true;
    }
    // children first (need their flags), then combine
    const flags = kids.map((k) => markInv(k, false));
    inv = inv && flags.every(Boolean);
    if (inv) kids.forEach((k) => clearMemo(k));
    if (inv && (n.t === 'fn' || n.t === 'op' || n.t === 'arr')) n.memo = new Map();
    return inv;
  }
  function clearMemo(n) { if (n.memo) delete n.memo; }

  class Engine {
    constructor(book, opts) {
      opts = opts || {};
      this.now = opts.now instanceof Date ? opts.now : new Date(opts.now || Date.now());
      this.nowSerial = dateToSerial(this.now);
      this.today = Math.floor(this.nowSerial);
      this.year = serialParts(this.today).y;
      this.tables = book.tables || {};
      this.names = book.names || {};
      this.tabs = new Map();
      this.tabsLower = new Map();
      this.matCache = new Map();
      this.astCache = new Map();
      for (const name of Object.keys(book.tabs)) {
        const src = book.tabs[name];
        const T = {
          name, rows: src.rows || [], fspec: src.f || { f: [] }, fmt: src.fmt || { c: {}, x: {} },
          forms: new Map(), spillers: [], own: new Map(), prior: new Set(), parsed: new Map(), nrows: 0, ncols: 0,
        };
        let nr = T.rows.length, nc = 0;
        for (const row of T.rows) if (row && row.length > nc) nc = row.length;
        for (const e of T.fspec.f || []) {
          const ent = { tpl: e.tpl, ast: null, perr: null, spiller: false };
          try {
            ent.ast = this.parseCached(e.tpl);
            ent.spiller = mayArray(ent.ast);
          } catch (err) { ent.perr = err; }
          for (let r = e.r1; r <= e.r2; r++) {
            const F = { T, r, c: e.c, ent, st: 0, v: null, spill: null };
            T.forms.set(r * CW + e.c, F);
            if (ent.spiller) T.spillers.push(F);
          }
          if (e.r2 + 1 > nr) nr = e.r2 + 1;
          if (e.c + 1 > nc) nc = e.c + 1;
        }
        const addPrior = (c, r1, r2) => { for (let r = r1; r <= r2; r++) T.prior.add(r * CW + c); if (r2 + 1 > nr) nr = r2 + 1; };
        for (const [c, r1, r2] of T.fspec.spill || []) addPrior(c, r1, r2);
        for (const [c, r1, r2] of src.spill || []) addPrior(c, r1, r2);
        T.txt = new Set();
        for (const [c, r1, r2] of (T.fspec.txt || []).concat(src.txt || [])) for (let r = r1; r <= r2; r++) T.txt.add(r * CW + c);
        T.nrows = Math.max(nr, src.nrows || 0, 1);
        T.ncols = Math.max(nc, src.ncols || 0, 1);
        T.spillers.sort((a, b) => a.r - b.r || a.c - b.c);
        this.tabs.set(name, T);
        this.tabsLower.set(name.toLowerCase(), T);
      }
    }
    parseCached(tpl) {
      let a = this.astCache.get(tpl);
      if (!a) { a = parse(tpl); markInv(a, false); this.astCache.set(tpl, a); }
      return a;
    }
    tab(name) { return this.tabs.get(name) || this.tabsLower.get(String(name).toLowerCase()) || null; }
    input(T, r, c) {
      const k = r * CW + c;
      if (T.prior.has(k)) return null;
      let v = T.parsed.get(k);
      if (v !== undefined) return v;
      const row = T.rows[r];
      const str = row ? row[c] : '';
      v = T.txt.has(k) && str !== '' && str !== undefined ? str : parseDisplay(str, this.year);
      T.parsed.set(k, v);
      return v;
    }
    get(T, r, c) {
      const k = r * CW + c;
      const F = T.forms.get(k);
      if (F) { this.evalF(F); return F.spill ? F.v.d[0][0] : F.v; }
      let o = T.own.get(k);
      if (o) return o.F.v.d[o.i][o.j];
      const v = this.input(T, r, c);
      if (v !== null) return v;
      if (T.spillers.length) {
        for (const S of T.spillers) {
          if (S.r > r) break;
          if (S.st === 0 && S.c <= c) this.evalF(S);
        }
        o = T.own.get(k);
        if (o) return o.F.v.d[o.i][o.j];
      }
      return null;
    }
    evalF(F) {
      if (F.st !== 0) return;
      F.st = 1;
      F.v = new FxErr('#REF!', 'Circular dependency detected');
      let v;
      if (F.ent.perr) v = ERR.ERROR;
      else {
        try {
          v = this.ev(F.ent.ast, { e: this, T: F.T, r: F.r, c: F.c, env: null, arr: false });
          v = this.finalize(v);
        } catch (e) {
          if (e instanceof FxErr) v = e;
          else if (e instanceof RangeError) v = new FxErr('#REF!', 'recursion too deep');
          else throw e;
        }
      }
      if (v instanceof Mat && (v.h > 1 || v.w > 1)) {
        const T = F.T;
        let blocked = false;
        for (let i = 0; i < v.h && !blocked; i++) {
          for (let j = 0; j < v.w; j++) {
            if (!i && !j) continue;
            const k = (F.r + i) * CW + F.c + j;
            if (T.forms.has(k) || T.own.has(k) || this.input(T, F.r + i, F.c + j) !== null) { blocked = true; break; }
          }
        }
        if (blocked) { F.v = new FxErr('#REF!', 'Array result was not expanded because it would overwrite data'); F.st = 2; return; }
        for (let i = 0; i < v.h; i++) for (let j = 0; j < v.w; j++) if (i || j) T.own.set((F.r + i) * CW + F.c + j, { F, i, j });
        F.spill = { h: v.h, w: v.w };
        F.v = v;
      } else F.v = v instanceof Mat ? v.d[0][0] : v;
      F.st = 2;
    }
    finalize(v) {
      if (v instanceof Ref) v = this.deref(v);
      if (v instanceof Lambda) return ERR.VALUE;
      if (v === EMPTY) return null;
      if (v instanceof Mat) {
        if (!v.h || !v.w) return ERR.REF;
        if (v.h === 1 && v.w === 1) return v.d[0][0];
      }
      return v;
    }
    matOf(R) {
      const n = R.h * R.w;
      const key = n >= 24 ? R.T.name + '|' + R.r1 + '|' + R.c1 + '|' + R.r2 + '|' + R.c2 : null;
      if (key) { const m = this.matCache.get(key); if (m) return m; }
      const d = new Array(R.h);
      for (let i = 0; i < R.h; i++) {
        const row = new Array(R.w);
        for (let j = 0; j < R.w; j++) row[j] = this.get(R.T, R.r1 + i, R.c1 + j);
        d[i] = row;
      }
      const m = new Mat(d);
      if (key) this.matCache.set(key, m);
      return m;
    }
    deref(v) {
      if (v instanceof Ref) return v.h === 1 && v.w === 1 ? this.get(v.T, v.r1, v.c1) : this.matOf(v);
      return v;
    }
    // ---- evaluation
    ev(n, ctx) {
      if (n.memo) { // row-independent subtree: evaluate once per tab
        let m = n.memo.get(ctx.T);
        if (m === undefined) { m = this.ev1(n, ctx); n.memo.set(ctx.T, m); }
        return m;
      }
      return this.ev1(n, ctx);
    }
    ev1(n, ctx) {
      switch (n.t) {
        case 'num': case 'str': case 'bool': return n.v;
        case 'err': return ERR_BY_CODE[n.v] || ERR.ERROR;
        case 'empty': return EMPTY;
        case 'ref': return this.refOf(n, ctx);
        case 'name': return this.lookupName(n.name, ctx);
        case 'sref': return this.sref(n, ctx);
        case 'arr': return this.arrLit(n, ctx);
        case 'neg': return lift1(this.deref(this.ev(n.a, ctx)), (x) => { const v = toNum(x); return isErr(v) ? v : -v; });
        case 'pct': return lift1(this.deref(this.ev(n.a, ctx)), (x) => { const v = toNum(x); return isErr(v) ? v : v / 100; });
        case 'op': {
          const a = this.deref(this.ev(n.a, ctx)), b = this.deref(this.ev(n.b, ctx));
          return binop(n.op, a, b);
        }
        case 'fn': return this.call(n, ctx);
        case 'call': {
          const f = this.ev(n.f, ctx);
          if (!(f instanceof Lambda)) return ERR.VALUE;
          return this.callLambda(f, n.args.map((a) => this.ev(a, ctx)), ctx);
        }
        default: throw new Error('bad node ' + n.t);
      }
    }
    refOf(n, ctx) {
      const T = n.sheet === null ? ctx.T : this.tab(n.sheet);
      if (!T) return new FxErr('#REF!', 'Unresolved sheet name ' + n.sheet);
      let r1 = n.r1rel ? ctx.r + n.r1 : n.r1;
      let r2 = n.r2rel ? ctx.r + n.r2 : n.r2;
      if (r2 === Infinity) r2 = Math.max(T.nrows - 1, r1);
      let c1 = n.c1, c2 = n.c2;
      if (r1 > r2) [r1, r2] = [r2, r1];
      if (c1 > c2) [c1, c2] = [c2, c1];
      if (r1 < 0 || c1 < 0) return ERR.REF;
      return new Ref(T, r1, c1, r2, c2);
    }
    lookupName(name, ctx) {
      for (let env = ctx.env; env; env = env.parent) if (env.vars.has(name.toUpperCase())) return env.vars.get(name.toUpperCase());
      const nm = this.names[name];
      if (nm) { try { return this.ev(this.parseCached(nm), ctx); } catch (e) { return ERR.NAME; } }
      if (this.tables[name]) return this.sref({ table: name, col: null, all: false, thisRow: false }, ctx);
      return new FxErr('#NAME?', 'Unknown range name: ' + name);
    }
    sref(n, ctx) {
      const tb = this.tables[n.table];
      if (!tb) return new FxErr('#NAME?', 'Unknown table ' + n.table);
      const T = this.tab(tb.tab);
      if (!T) return ERR.REF;
      let c1 = tb.c1, c2 = tb.c2;
      if (n.col !== null) {
        const j = tb.cols.indexOf(n.col);
        if (j < 0) return new FxErr('#REF!', 'Unknown table column ' + n.col);
        c1 = c2 = tb.c1 + j;
      }
      const r1 = n.all ? tb.r1 : tb.r1 + 1, r2 = tb.r2;
      if ((n.thisRow || (!ctx.arr && n.col !== null)) && ctx.T === T && ctx.r >= r1 && ctx.r <= r2) return new Ref(T, ctx.r, c1, ctx.r, c2);
      return new Ref(T, r1, c1, r2, c2);
    }
    arrLit(n, ctx) {
      const rows = n.rows.map((row) => hstack(row.map((x) => toMatV(this.deref(this.ev(x, ctx))))));
      for (const r of rows) if (isErr(r)) return r;
      const w = rows[0].w;
      if (rows.some((r) => r.w !== w)) return new FxErr('#VALUE!', 'Array literal rows have mismatched sizes');
      return vstack(rows);
    }
    call(n, ctx) {
      const def = FN[n.name];
      if (!def) return new FxErr('#NAME?', 'Unknown function: ' + n.name);
      if (def.lazy) return def.f.call(this, n.args, ctx);
      const args = new Array(n.args.length);
      for (let k = 0; k < n.args.length; k++) args[k] = n.args[k].t === 'empty' ? EMPTY : this.ev(n.args[k], ctx);
      return def.f.call(this, args, ctx);
    }
    callLambda(L, args, ctx) {
      if (args.length !== L.params.length) return new FxErr('#N/A', 'Wrong number of arguments to LAMBDA');
      const vars = new Map();
      L.params.forEach((p, k) => vars.set(p.toUpperCase(), args[k]));
      return this.ev(L.body, Object.assign({}, ctx, { env: { vars, parent: L.env } }));
    }
    mat(v) { // any value -> Mat (scalar errors propagate as FxErr)
      v = this.deref(v);
      if (v instanceof FxErr) return v;
      return toMatV(v);
    }
    sc(v, ctx) { // any value -> scalar
      if (v instanceof Ref) {
        if (v.h === 1 && v.w === 1) return this.get(v.T, v.r1, v.c1);
        if (ctx && v.w === 1 && ctx.T === v.T && ctx.r >= v.r1 && ctx.r <= v.r2) return this.get(v.T, ctx.r, v.c1);
        if (ctx && v.h === 1 && ctx.T === v.T && ctx.c >= v.c1 && ctx.c <= v.c2) return this.get(v.T, v.r1, ctx.c);
        return this.get(v.T, v.r1, v.c1);
      }
      if (v instanceof Mat) return v.h && v.w ? v.d[0][0] : null;
      if (v === EMPTY) return null;
      return v;
    }
  }

  // ---------------------------------------------------------------- value helpers
  function toMatV(v) { return v instanceof Mat ? v : new Mat([[v === EMPTY ? null : v]]); }
  function toNum(x) {
    if (typeof x === 'number') return x;
    if (x === null || x === EMPTY) return 0;
    if (typeof x === 'boolean') return x ? 1 : 0;
    if (x instanceof FxErr) return x;
    if (typeof x === 'string') {
      if (x === '') return 0;
      const n = parseNumLike(x, 0);
      return n === undefined ? new FxErr('#VALUE!', 'Cannot parse "' + x.slice(0, 20) + '" to a number') : n;
    }
    return ERR.VALUE;
  }
  function toStr(x) {
    if (x === null || x === EMPTY) return '';
    if (typeof x === 'string') return x;
    if (typeof x === 'number') return numText(x);
    if (typeof x === 'boolean') return x ? 'TRUE' : 'FALSE';
    if (x instanceof FxErr) return x;
    return '';
  }
  function truthy(x) {
    if (typeof x === 'boolean') return x;
    if (typeof x === 'number') return x !== 0;
    if (x === null || x === EMPTY) return false;
    if (x instanceof FxErr) return x;
    if (typeof x === 'string') {
      if (/^true$/i.test(x)) return true;
      if (/^false$/i.test(x) || x === '') return false;
      return new FxErr('#VALUE!', 'Text cannot be a condition');
    }
    return ERR.VALUE;
  }
  function lift1(a, f) {
    if (a instanceof Mat) return new Mat(a.d.map((r) => r.map(f)));
    return f(a);
  }
  function broadcast(args, f) {
    // args: values (Mat or scalar). Elementwise apply.
    if (args.length === 2) {
      const [a, b] = args, am = a instanceof Mat, bm = b instanceof Mat;
      if (am && !bm && a.w === 1) return new Mat(a.d.map((r) => [f(r[0], b)]));
      if (bm && !am && b.w === 1) return new Mat(b.d.map((r) => [f(a, r[0])]));
      if (am && bm && a.w === 1 && b.w === 1 && a.h === b.h) return new Mat(a.d.map((r, i) => [f(r[0], b.d[i][0])]));
    }
    let h = 1, w = 1, any = false;
    for (const a of args) if (a instanceof Mat) { any = true; if (a.h > h) h = a.h; if (a.w > w) w = a.w; }
    if (!any) return f(...args);
    const d = new Array(h);
    for (let i = 0; i < h; i++) {
      const row = new Array(w);
      for (let j = 0; j < w; j++) {
        const xs = args.map((a) => {
          if (!(a instanceof Mat)) return a;
          const ii = a.h === 1 ? 0 : i, jj = a.w === 1 ? 0 : j;
          return ii < a.h && jj < a.w ? a.d[ii][jj] : ERR.NA;
        });
        row[j] = f(...xs);
      }
      d[i] = row;
    }
    return new Mat(d);
  }
  function scalarOp(op, x, y) {
    if (x instanceof FxErr) return x;
    if (y instanceof FxErr) return y;
    switch (op) {
      case '&': return toStr(x) + toStr(y);
      case '=': return cmpVals(x, y) === 0;
      case '<>': return cmpVals(x, y) !== 0;
      case '<': return cmpVals(x, y) < 0;
      case '>': return cmpVals(x, y) > 0;
      case '<=': return cmpVals(x, y) <= 0;
      case '>=': return cmpVals(x, y) >= 0;
      default: break;
    }
    const a = toNum(x); if (isErr(a)) return a;
    const b = toNum(y); if (isErr(b)) return b;
    let r;
    switch (op) {
      case '+': r = a + b; break;
      case '-': r = a - b; break;
      case '*': r = a * b; break;
      case '/': if (b === 0) return new FxErr('#DIV/0!', 'Division by zero'); r = a / b; break;
      case '^': r = Math.pow(a, b); break;
      default: return ERR.ERROR;
    }
    return isFinite(r) ? r : ERR.NUM;
  }
  function binop(op, a, b) {
    if (a instanceof Lambda || b instanceof Lambda) return ERR.VALUE;
    if (a === EMPTY) a = null;
    if (b === EMPTY) b = null;
    if (a instanceof Mat || b instanceof Mat) return broadcast([a, b], (x, y) => scalarOp(op, x, y));
    return scalarOp(op, a, b);
  }
  function hstack(ms) {
    for (const m of ms) if (isErr(m)) return m;
    const h = Math.max(...ms.map((m) => m.h));
    const d = [];
    for (let i = 0; i < h; i++) {
      const row = [];
      for (const m of ms) for (let j = 0; j < m.w; j++) row.push(i < m.h ? m.d[i][j] : ERR.NA);
      d.push(row);
    }
    return new Mat(d);
  }
  function vstack(ms) {
    for (const m of ms) if (isErr(m)) return m;
    const w = Math.max(...ms.map((m) => m.w));
    const d = [];
    for (const m of ms) for (const r of m.d) d.push(r.length < w ? r.concat(new Array(w - r.length).fill(ERR.NA)) : r);
    return new Mat(d);
  }
  // Iterate values of args for aggregates: cb(value, fromRange)
  function eachVal(e, args, cb) {
    for (const a of args) {
      if (a === EMPTY) continue;
      if (a instanceof Ref || a instanceof Mat) {
        const m = a instanceof Ref ? e.matOf(a) : a;
        for (const row of m.d) for (const v of row) if (cb(v, true) === false) return;
      } else if (cb(a, false) === false) return;
    }
  }
  function numsOf(e, args) { // for SUM/MAX/MIN/AVERAGE; returns array or FxErr
    const out = [];
    let err = null;
    eachVal(e, args, (v, rng) => {
      if (v instanceof FxErr) { err = v; return false; }
      if (typeof v === 'number') out.push(v);
      else if (!rng) {
        if (typeof v === 'boolean') out.push(v ? 1 : 0);
        else if (typeof v === 'string') { const n = toNum(v); if (isErr(n)) { err = n; return false; } out.push(n); }
      }
      return true;
    });
    return err || out;
  }

  // ---------------------------------------------------------------- functions
  const FN = {};
  // eager function taking evaluated args (Refs kept)
  const def = (names, f) => { for (const n of names.split(',')) FN[n] = { f }; };
  const lazy = (names, f) => { for (const n of names.split(',')) FN[n] = { f, lazy: true }; };
  // scalar function auto-lifted over arrays; args dereferenced
  const sfn = (names, f) => def(names, function (args) {
    const xs = args.map((a) => (a === EMPTY ? EMPTY : this.deref(a)));
    if (!xs.some((x) => x instanceof Mat)) return f.apply(this, xs);
    return broadcast(xs, (...ys) => f.apply(this, ys));
  });
  const firstErr = (...xs) => xs.find((x) => x instanceof FxErr);
  const argOr = (x, d) => (x === undefined || x === EMPTY ? d : x);
  const intArg = (x, d) => { x = argOr(x, d); const n = toNum(x); return isErr(n) ? n : Math.trunc(n); };

  // ---- logic
  lazy('IF', function (a, ctx) {
    if (a.length < 2) return new FxErr('#N/A', 'Wrong number of arguments to IF');
    const c = this.deref(this.ev(a[0], ctx));
    const br = (k) => (a[k] === undefined ? (k === 2 ? false : null) : a[k].t === 'empty' ? null : this.ev(a[k], ctx));
    if (c instanceof Mat) {
      const t = this.deref(br(1)), f = this.deref(br(2));
      return broadcast([c, t, f], (x, y, z) => { const b = truthy(x); return isErr(b) ? b : b ? y : z; });
    }
    const b = truthy(c);
    if (isErr(b)) return b;
    return b ? br(1) : br(2);
  });
  lazy('IFS', function (a, ctx) {
    for (let k = 0; k + 1 < a.length; k += 2) {
      const c = this.deref(this.ev(a[k], ctx));
      const b = truthy(c instanceof Mat ? c.d[0][0] : c);
      if (isErr(b)) return b;
      if (b) return this.ev(a[k + 1], ctx);
    }
    return new FxErr('#N/A', 'No match in IFS');
  });
  lazy('IFERROR', function (a, ctx) { return ifErrImpl.call(this, a, ctx, false); });
  lazy('IFNA', function (a, ctx) { return ifErrImpl.call(this, a, ctx, true); });
  function ifErrImpl(a, ctx, naOnly) {
    const v = this.deref(this.ev(a[0], ctx));
    const hit = (x) => x instanceof FxErr && (!naOnly || x.code === '#N/A');
    const alt = () => (a.length < 2 || a[1].t === 'empty' ? null : this.deref(this.ev(a[1], ctx)));
    if (v instanceof Mat) {
      let any = false;
      for (const r of v.d) for (const x of r) if (hit(x)) any = true;
      if (!any) return v;
      const al = alt();
      return broadcast([v, al], (x, y) => (hit(x) ? y : x));
    }
    return hit(v) ? alt() : v;
  }
  lazy('SWITCH', function (a, ctx) {
    const v = this.sc(this.ev(a[0], ctx), ctx);
    if (isErr(v)) return v;
    let k = 1;
    for (; k + 1 < a.length; k += 2) {
      const c = this.sc(this.ev(a[k], ctx), ctx);
      if (!isErr(c) && cmpVals(v, c) === 0 && typeRank(v === null ? c : v) === typeRank(c === null ? v : c)) return this.ev(a[k + 1], ctx);
    }
    if (k < a.length) return this.ev(a[k], ctx);
    return new FxErr('#N/A', 'No match in SWITCH');
  });
  lazy('LET', function (a, ctx) {
    const vars = new Map();
    const c2 = Object.assign({}, ctx, { env: { vars, parent: ctx.env } });
    for (let k = 0; k + 1 < a.length; k += 2) {
      if (a[k].t !== 'name') return new FxErr('#ERROR!', 'LET expects names');
      vars.set(a[k].name.toUpperCase(), this.ev(a[k + 1], c2));
    }
    return this.ev(a[a.length - 1], c2);
  });
  lazy('LAMBDA', function (a, ctx) {
    const params = a.slice(0, -1).map((p) => (p.t === 'name' ? p.name : '?'));
    return new Lambda(params, a[a.length - 1], ctx.env);
  });
  const boolAgg = (kind) => function (args) {
    let res = kind === 'AND', cnt = 0, err = null;
    eachVal(this, args, (v, rng) => {
      if (v instanceof FxErr) { err = v; return false; }
      let b;
      if (typeof v === 'boolean') b = v;
      else if (typeof v === 'number') b = v !== 0;
      else if (v === null || v === EMPTY) return true;
      else if (typeof v === 'string') {
        if (rng || v === '') return true;
        if (/^(true|false)$/i.test(v)) b = /^true$/i.test(v);
        else { err = new FxErr('#VALUE!', 'AND/OR expects boolean values'); return false; }
      } else return true;
      cnt++;
      if (kind === 'AND') res = res && b;
      else if (kind === 'OR') res = res || b;
      else res = res !== b;
      return true;
    });
    if (err) return err;
    if (!cnt) return new FxErr('#VALUE!', 'No boolean arguments');
    return res;
  };
  FN.AND = { f: boolAgg('AND') };
  FN.OR = { f: boolAgg('OR') };
  FN.XOR = { f: boolAgg('XOR') };
  sfn('NOT', (x) => { const b = truthy(x); return isErr(b) ? b : !b; });
  def('TRUE', () => true);
  def('FALSE', () => false);

  // ---- info
  sfn('ISNUMBER', (x) => typeof x === 'number');
  sfn('ISTEXT', (x) => typeof x === 'string');
  sfn('ISNONTEXT', (x) => typeof x !== 'string');
  sfn('ISLOGICAL', (x) => typeof x === 'boolean');
  sfn('ISBLANK', (x) => x === null || x === EMPTY);
  sfn('ISERROR', (x) => x instanceof FxErr);
  sfn('ISERR', (x) => x instanceof FxErr && x.code !== '#N/A');
  sfn('ISNA', (x) => x instanceof FxErr && x.code === '#N/A');
  sfn('N', (x) => (typeof x === 'number' ? x : typeof x === 'boolean' ? (x ? 1 : 0) : x instanceof FxErr ? x : 0));
  sfn('NA', () => ERR.NA);
  def('ISREF', (a) => a[0] instanceof Ref);
  sfn('TYPE', (x) => (typeof x === 'number' || x === null ? 1 : typeof x === 'string' ? 2 : typeof x === 'boolean' ? 4 : x instanceof FxErr ? 16 : 64));

  // ---- math
  def('SUM', function (args) { const v = numsOf(this, args); return isErr(v) ? v : v.reduce((s, x) => s + x, 0); });
  def('PRODUCT', function (args) { const v = numsOf(this, args); return isErr(v) ? v : v.reduce((s, x) => s * x, 1); });
  def('MAX', function (args) { const v = numsOf(this, args); return isErr(v) ? v : v.length ? Math.max(...v) : 0; });
  def('MIN', function (args) { const v = numsOf(this, args); return isErr(v) ? v : v.length ? Math.min(...v) : 0; });
  def('AVERAGE', function (args) { const v = numsOf(this, args); if (isErr(v)) return v; return v.length ? v.reduce((s, x) => s + x, 0) / v.length : new FxErr('#DIV/0!', 'AVERAGE of no numbers'); });
  def('COUNT', function (args) {
    let n = 0;
    eachVal(this, args, (v, rng) => { if (typeof v === 'number') n++; else if (!rng && typeof v === 'string' && !isErr(toNum(v)) && v !== '') n++; });
    return n;
  });
  def('COUNTA', function (args) {
    let n = 0;
    eachVal(this, args, (v, rng) => { if (rng ? v !== null : v !== EMPTY) n++; });
    return n;
  });
  def('COUNTBLANK', function (args) { let n = 0; eachVal(this, args, (v) => { if (v === null || v === '') n++; }); return n; });
  def('SUMPRODUCT', function (args) {
    const ms = args.map((a) => this.mat(a));
    for (const m of ms) if (isErr(m)) return m;
    const h = ms[0].h, w = ms[0].w;
    if (ms.some((m) => m.h !== h || m.w !== w)) return new FxErr('#VALUE!', 'SUMPRODUCT has mismatched range sizes');
    let s = 0;
    for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) {
      let p = 1;
      for (const m of ms) {
        const v = m.d[i][j];
        if (v instanceof FxErr) return v;
        p *= typeof v === 'number' ? v : 0;
      }
      s += p;
    }
    return s;
  });
  const rnd = (mode) => (x, d) => {
    const e = firstErr(x, d); if (e) return e;
    const v = toNum(x), n = intArg(d, 0);
    if (isErr(v)) return v; if (isErr(n)) return n;
    const f = Math.pow(10, n);
    const a = Math.abs(v), sg = v < 0 ? -1 : 1;
    const y = Number((a * f).toPrecision(15));
    let r;
    if (mode === 0) r = Math.round(y); else if (mode === 1) r = Math.ceil(y); else r = Math.floor(y);
    if (mode === 0 && y - Math.floor(y) === 0.5) r = Math.floor(y) + 1;
    return sg * r / f;
  };
  sfn('ROUND', rnd(0));
  sfn('ROUNDUP', rnd(1));
  sfn('ROUNDDOWN,TRUNC', rnd(2));
  sfn('INT', (x) => { const v = toNum(x); return isErr(v) ? v : Math.floor(Number(v.toPrecision(15))); });
  sfn('ABS', (x) => { const v = toNum(x); return isErr(v) ? v : Math.abs(v); });
  sfn('SIGN', (x) => { const v = toNum(x); return isErr(v) ? v : Math.sign(v); });
  sfn('SQRT', (x) => { const v = toNum(x); return isErr(v) ? v : v < 0 ? ERR.NUM : Math.sqrt(v); });
  sfn('POWER', (x, y) => scalarOp('^', x, y));
  sfn('MOD', (x, y) => {
    const a = toNum(x), b = toNum(y); const e = firstErr(a, b); if (e) return e;
    if (b === 0) return ERR.DIV0;
    const r = a - b * Math.floor(a / b); return Number(r.toPrecision(15));
  });
  sfn('CEILING', (x, s) => { const a = toNum(x), b = toNum(argOr(s, 1)); const e = firstErr(a, b); if (e) return e; return b === 0 ? 0 : Math.ceil(Number((a / b).toPrecision(15))) * b; });
  sfn('FLOOR', (x, s) => { const a = toNum(x), b = toNum(argOr(s, 1)); const e = firstErr(a, b); if (e) return e; return b === 0 ? 0 : Math.floor(Number((a / b).toPrecision(15))) * b; });
  def('RAND', () => Math.random());

  // ---- text
  sfn('LEN', (x) => { const s = toStr(x); return isErr(s) ? s : s.length; });
  sfn('LEFT', (x, n) => { const s = toStr(x), k = intArg(n, 1); const e = firstErr(s, k); if (e) return e; return k < 0 ? ERR.VALUE : s.slice(0, k); });
  sfn('RIGHT', (x, n) => { const s = toStr(x), k = intArg(n, 1); const e = firstErr(s, k); if (e) return e; return k < 0 ? ERR.VALUE : k === 0 ? '' : s.slice(-k); });
  sfn('MID', (x, st, n) => { const s = toStr(x), a = intArg(st, 1), k = intArg(n, 0); const e = firstErr(s, a, k); if (e) return e; if (a < 1 || k < 0) return ERR.VALUE; return s.substr(a - 1, k); });
  sfn('TRIM', (x) => { const s = toStr(x); return isErr(s) ? s : s.replace(/^ +| +$/g, '').replace(/ {2,}/g, ' '); });
  sfn('UPPER', (x) => { const s = toStr(x); return isErr(s) ? s : s.toUpperCase(); });
  sfn('LOWER', (x) => { const s = toStr(x); return isErr(s) ? s : s.toLowerCase(); });
  sfn('PROPER', (x) => { const s = toStr(x); return isErr(s) ? s : s.toLowerCase().replace(/(^|[^a-z])([a-z])/g, (m, p, c) => p + c.toUpperCase()); });
  sfn('REPT', (x, n) => { const s = toStr(x), k = intArg(n, 0); const e = firstErr(s, k); if (e) return e; return k < 0 ? ERR.VALUE : s.repeat(k); });
  sfn('SUBSTITUTE', (x, o, nw, inst) => {
    const s = toStr(x), a = toStr(o), b = toStr(nw); const e = firstErr(s, a, b); if (e) return e;
    if (a === '') return s;
    if (inst === undefined || inst === EMPTY) return s.split(a).join(b);
    const k = intArg(inst, 1); let idx = -1;
    for (let j = 0; j < k; j++) { idx = s.indexOf(a, idx + 1); if (idx < 0) return s; }
    return s.slice(0, idx) + b + s.slice(idx + a.length);
  });
  const findImpl = (ci) => (f, w, st) => {
    const a = toStr(f), s = toStr(w), k = intArg(st, 1); const e = firstErr(a, s, k); if (e) return e;
    if (k < 1 || k > s.length + 1) return new FxErr('#VALUE!', 'start out of range');
    let pos;
    if (ci) {
      if (hasWild(a)) {
        const re = new RegExp(wildRe(a).source.slice(1, -1), 'i');
        const m = re.exec(s.slice(k - 1));
        pos = m ? m.index + k - 1 : -1;
      } else pos = s.toLowerCase().indexOf(a.toLowerCase(), k - 1);
    } else pos = s.indexOf(a, k - 1);
    return pos < 0 ? new FxErr('#VALUE!', 'Text "' + a.slice(0, 20) + '" not found') : pos + 1;
  };
  sfn('SEARCH', findImpl(true));
  sfn('FIND', findImpl(false));
  def('CONCATENATE', function (args) {
    let s = '', err = null;
    eachVal(this, args, (v) => { const t = toStr(v); if (isErr(t)) { err = t; return false; } s += t; return true; });
    return err || s;
  });
  sfn('CONCAT', (a, b) => scalarOp('&', a, b));
  def('TEXTJOIN', function (args) {
    const d = toStr(this.sc(args[0])), ign = truthy(this.sc(args[1]));
    const e = firstErr(d, ign); if (e) return e;
    const parts = []; let err = null;
    eachVal(this, args.slice(2), (v) => {
      if (v instanceof FxErr) { err = v; return false; }
      const t = toStr(v); if (ign && t === '') return true; parts.push(t); return true;
    });
    return err || parts.join(d);
  });
  sfn('TEXT', function (x, f) {
    const e = firstErr(x, f); if (e) return e;
    const code = toStr(f);
    let v = x;
    if (typeof v === 'string') { const n = parseNumLike(v, this.year); if (n === undefined) return v; v = n; }
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    if (v === null || v === EMPTY) v = 0;
    return fmtNum(v, code);
  });
  sfn('VALUE', function (x) {
    if (typeof x === 'number') return x;
    if (x === null || x === EMPTY) return 0;
    if (typeof x === 'boolean') return new FxErr('#VALUE!', 'VALUE expects text');
    if (isErr(x)) return x;
    const n = parseNumLike(String(x), this.year);
    return n === undefined ? new FxErr('#VALUE!', 'VALUE parameter cannot be parsed to a number') : n;
  });
  sfn('TO_TEXT', (x) => toStr(x));
  sfn('CHAR', (x) => { const v = toNum(x); return isErr(v) ? v : String.fromCharCode(v); });
  sfn('CODE', (x) => { const s = toStr(x); return isErr(s) ? s : s.length ? s.charCodeAt(0) : ERR.VALUE; });
  sfn('EXACT', (a, b) => toStr(a) === toStr(b));
  const reOf = (p) => { let f = ''; p = p.replace(/^\(\?([a-z]+)\)/, (m, g) => { f = g.replace(/[^imsu]/g, ''); return ''; }); return new RegExp(p, f); };
  sfn('REGEXMATCH', (t, p) => { const s = toStr(t), q = toStr(p); const e = firstErr(s, q); if (e) return e; try { return reOf(q).test(s); } catch (x) { return ERR.VALUE; } });
  sfn('REGEXEXTRACT', (t, p) => { const s = toStr(t), q = toStr(p); const e = firstErr(s, q); if (e) return e; let m; try { m = reOf(q).exec(s); } catch (x) { return ERR.VALUE; } return m ? (m.length > 1 ? m[1] : m[0]) : ERR.NA; });
  sfn('REGEXREPLACE', (t, p, r) => { const s = toStr(t), q = toStr(p), w = toStr(r); const e = firstErr(s, q, w); if (e) return e; try { const re = reOf(q); return s.replace(new RegExp(re.source, re.flags + 'g'), w.replace(/\\(\d)/g, '$$$1')); } catch (x) { return ERR.VALUE; } });
  sfn('HYPERLINK', (u, l) => { if (l === undefined || l === EMPTY) return toStr(u); return l === null ? '' : isErr(l) ? l : typeof l === 'number' ? l : toStr(l); });
  def('SPARKLINE', () => '');
  def('IMAGE', () => '');

  // ---- date
  def('TODAY', function () { return this.today; });
  def('NOW', function () { return this.nowSerial; });
  sfn('DATE', (y, m, d) => {
    let a = intArg(y), b = intArg(m), c = intArg(d); const e = firstErr(a, b, c); if (e) return e;
    if (a < 1900) a += 1900;
    const s = ymdSerial(a, b, c);
    return s < 0 ? ERR.NUM : s;
  });
  sfn('TIME', (h, m, s) => { const a = toNum(h), b = toNum(m), c = toNum(s); const e = firstErr(a, b, c); if (e) return e; return ((a * 3600 + b * 60 + c) / 86400) % 1; });
  const dpart = (k) => (x) => { const v = toNum(x); if (isErr(v)) return v; if (v < 0) return ERR.NUM; return serialParts(v)[k]; };
  sfn('YEAR', dpart('y'));
  sfn('MONTH', dpart('m'));
  sfn('DAY', dpart('d'));
  sfn('HOUR', (x) => { const v = toNum(x); return isErr(v) ? v : Math.floor(((v % 1) * 86400 + 1e-6) / 3600); });
  sfn('MINUTE', (x) => { const v = toNum(x); return isErr(v) ? v : Math.floor((((v % 1) * 86400 + 1e-6) % 3600) / 60); });
  sfn('SECOND', (x) => { const v = toNum(x); return isErr(v) ? v : Math.floor(((v % 1) * 86400 + 1e-6) % 60); });
  sfn('WEEKDAY', (x, t) => {
    const v = toNum(x), k = intArg(t, 1); const e = firstErr(v, k); if (e) return e;
    const wd = serialParts(v).wd; // 0=Sun
    if (k === 1) return wd + 1;
    if (k === 2) return ((wd + 6) % 7) + 1;
    if (k === 3) return (wd + 6) % 7;
    return ERR.NUM;
  });
  sfn('EOMONTH', (x, m) => {
    const v = toNum(x), k = intArg(m, 0); const e = firstErr(v, k); if (e) return e;
    const p = serialParts(v); return ymdSerial(p.y, p.m + k + 1, 0);
  });
  sfn('EDATE', (x, m) => {
    const v = toNum(x), k = intArg(m, 0); const e = firstErr(v, k); if (e) return e;
    const p = serialParts(v); const last = serialParts(ymdSerial(p.y, p.m + k + 1, 0)).d;
    return ymdSerial(p.y, p.m + k, Math.min(p.d, last));
  });
  sfn('DAYS', (a, b) => { const x = toNum(a), y = toNum(b); const e = firstErr(x, y); return e || Math.floor(x) - Math.floor(y); });
  sfn('DATEDIF', (a, b, u) => {
    const s = toNum(a), t = toNum(b), unit = toStr(u).toUpperCase(); const e = firstErr(s, t, unit); if (e) return e;
    if (s > t) return new FxErr('#NUM!', 'start date after end date');
    const P = serialParts(s), Q = serialParts(t);
    let months = (Q.y - P.y) * 12 + (Q.m - P.m); if (Q.d < P.d) months--;
    switch (unit) {
      case 'D': return Math.floor(t) - Math.floor(s);
      case 'M': return months;
      case 'Y': return Math.floor(months / 12);
      case 'YM': return months % 12;
      case 'MD': { let d = Q.d - P.d; if (d < 0) d += serialParts(ymdSerial(Q.y, Q.m, 0)).d; return d; }
      case 'YD': { let y = Q.y; let st = ymdSerial(y, P.m, P.d); if (st > Math.floor(t)) st = ymdSerial(y - 1, P.m, P.d); return Math.floor(t) - st; }
      default: return ERR.NUM;
    }
  });
  sfn('DATEVALUE', function (x) { if (typeof x === 'number') return Math.floor(x); const n = parseNumLike(toStr(x), this.year); return n === undefined ? ERR.VALUE : Math.floor(n); });

  // ---- reference / shape
  def('ROW', function (args, ctx) {
    if (!args.length || args[0] === EMPTY) return ctx.r + 1;
    const a = args[0];
    if (!(a instanceof Ref)) return isErr(a) ? a : ERR.VALUE;
    if (a.h === 1) return a.r1 + 1;
    return new Mat(Array.from({ length: a.h }, (_, i) => [a.r1 + i + 1]));
  });
  def('COLUMN', function (args, ctx) {
    if (!args.length || args[0] === EMPTY) return ctx.c + 1;
    const a = args[0];
    if (!(a instanceof Ref)) return isErr(a) ? a : ERR.VALUE;
    if (a.w === 1) return a.c1 + 1;
    return new Mat([Array.from({ length: a.w }, (_, j) => a.c1 + j + 1)]);
  });
  def('ROWS', function (args) { const a = args[0]; if (a instanceof Ref || a instanceof Mat) return a.h; return isErr(a) ? a : 1; });
  def('COLUMNS', function (args) { const a = args[0]; if (a instanceof Ref || a instanceof Mat) return a.w; return isErr(a) ? a : 1; });
  def('INDEX', function (args) {
    const a = args[0];
    if (isErr(a)) return a;
    const rr = args.length > 1 && args[1] !== EMPTY ? this.sc(args[1]) : 0;
    const cc = args.length > 2 && args[2] !== EMPTY ? this.sc(args[2]) : 0;
    let r = toNum(rr), c = toNum(cc); const e = firstErr(r, c); if (e) return e;
    r = Math.trunc(r); c = Math.trunc(c);
    const src = a instanceof Ref || a instanceof Mat ? a : toMatV(a);
    const h = src.h, w = src.w;
    if (h === 1 && args.length === 2 && w > 1) { c = r; r = 1; } // 1-row range: index counts columns
    if (r < 0 || c < 0 || r > h || c > w) return new FxErr('#REF!', 'INDEX out of range');
    if (src instanceof Ref) {
      const r1 = r ? src.r1 + r - 1 : src.r1, r2 = r ? r1 : src.r2;
      const c1 = c ? src.c1 + c - 1 : src.c1, c2 = c ? c1 : src.c2;
      return new Ref(src.T, r1, c1, r2, c2);
    }
    if (r && c) return src.d[r - 1][c - 1];
    if (r) return new Mat([src.d[r - 1].slice()]);
    if (c) return new Mat(src.d.map((row) => [row[c - 1]]));
    return src;
  });
  def('CHOOSE', function (args) {
    const k = toNum(this.sc(args[0])); if (isErr(k)) return k;
    const i = Math.trunc(k); if (i < 1 || i >= args.length) return ERR.VALUE;
    return args[i];
  });
  function firstIndex(m, key) { // exact first-occurrence index on a vector Mat
    if (!m._first) {
      const mp = new Map(); const f = m.flat();
      for (let i = 0; i < f.length; i++) { const k = eqKey(f[i]); if (!mp.has(k)) mp.set(k, i); }
      m._first = mp;
    }
    const i = m._first.get(key);
    return i === undefined ? -1 : i;
  }
  function approxIndex(vec, x, desc) {
    // binary search: largest <= x (asc) / smallest >= x (desc), same type only
    let lo = 0, hi = vec.length - 1, ans = -1;
    const rk = typeRank(x);
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const v = vec[mid];
      let c;
      if (v === null || typeRank(v) !== rk) c = typeRank(v === null ? '' : v) < rk ? -1 : 1;
      else c = cmpVals(v, x);
      if (!desc) { if (c <= 0) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
      else { if (c >= 0) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
    }
    return ans;
  }
  // lookups vectorize over an array of lookup values
  const vecLookup = (f) => function (args, ctx) {
    const a0 = this.deref(args[0]);
    if (a0 instanceof Mat) return lift1(a0, (x) => f.call(this, [x].concat(args.slice(1)), ctx));
    return f.call(this, args, ctx);
  };
  def('MATCH', function (args) {
    const x = this.sc(args[0]);
    if (isErr(x)) return x;
    const m = this.mat(args[1]);
    if (isErr(m)) return m;
    const t = args.length > 2 && args[2] !== EMPTY ? toNum(this.sc(args[2])) : 1;
    if (isErr(t)) return t;
    if (m.h > 1 && m.w > 1) return new FxErr('#N/A', 'MATCH range must be a single row or column');
    const vec = m.flat();
    if (x === null) return ERR.NA;
    let i = -1;
    if (t === 0) {
      if (typeof x === 'string' && hasWild(x)) { const re = wildRe(x); i = vec.findIndex((v) => typeof v === 'string' && re.test(v)); }
      else i = firstIndex(m, eqKey(x));
    } else i = approxIndex(vec, x, t < 0);
    return i < 0 ? new FxErr('#N/A', 'Did not find value in MATCH evaluation.') : i + 1;
  });
  const lookupImpl = (horiz) => function (args) {
    const x = this.sc(args[0]);
    if (isErr(x)) return x;
    let m = this.mat(args[1]);
    if (isErr(m)) return m;
    const k = toNum(this.sc(args[2]));
    if (isErr(k)) return k;
    const sorted = args.length > 3 && args[3] !== EMPTY ? truthy(this.sc(args[3])) : true;
    if (horiz) {
      if (!m._t) m._t = new Mat(m.d[0].map((_, j) => m.d.map((r) => r[j])));
      m = m._t;
    }
    if (k < 1) return ERR.VALUE;
    if (k > m.w) return new FxErr('#REF!', 'VLOOKUP evaluates to an out of bounds range.');
    if (!m._c0) m._c0 = new Mat(m.d.map((r) => [r[0]]));
    let i;
    if (!sorted) {
      if (typeof x === 'string' && hasWild(x)) { const re = wildRe(x); i = m._c0.flat().findIndex((v) => typeof v === 'string' && re.test(v)); }
      else i = firstIndex(m._c0, eqKey(x));
    } else i = approxIndex(m._c0.flat(), x, false);
    if (i < 0) return new FxErr('#N/A', 'Did not find value in VLOOKUP evaluation.');
    return m.d[i][Math.trunc(k) - 1];
  };
  FN.VLOOKUP = { f: vecLookup(lookupImpl(false)) };
  FN.HLOOKUP = { f: vecLookup(lookupImpl(true)) };
  FN.MATCH.f = vecLookup(FN.MATCH.f);
  def('XLOOKUP', function (args) {
    const x = this.sc(args[0]);
    if (isErr(x)) return x;
    const lm = this.mat(args[1]), rm = this.mat(args[2]);
    const nf = args.length > 3 && args[3] !== EMPTY ? args[3] : undefined;
    const mode = args.length > 4 && args[4] !== EMPTY ? toNum(this.sc(args[4])) : 0;
    const vec = lm.flat();
    let i = -1;
    if (mode === 2 && typeof x === 'string') { const re = wildRe(x); i = vec.findIndex((v) => typeof v === 'string' && re.test(v)); }
    else if (mode === 0 || mode === 2) i = firstIndex(lm, eqKey(x));
    else {
      let best = -1;
      vec.forEach((v, j) => {
        if (typeRank(v) !== typeRank(x)) return;
        const c = cmpVals(v, x);
        if (c === 0 && best < 0) { best = j; return; }
        if (mode === -1 && c < 0 && (best < 0 || (cmpVals(v, vec[best]) > 0 && cmpVals(vec[best], x) !== 0))) best = j;
        if (mode === 1 && c > 0 && (best < 0 || (cmpVals(v, vec[best]) < 0 && cmpVals(vec[best], x) !== 0))) best = j;
      });
      i = best;
    }
    if (i < 0) return nf !== undefined ? nf : new FxErr('#N/A', 'Did not find value in XLOOKUP evaluation.');
    if (lm.w === 1) return rm.w === 1 ? rm.d[i][0] : new Mat([rm.d[i].slice()]);
    return rm.h === 1 ? rm.d[0][i] : new Mat(rm.d.map((r) => [r[i]]));
  });

  // ---- *IF(S)
  function matchIdx(e, pairs) {
    // pairs: [[rangeValue, critValue], ...] -> array of flat indices (or FxErr)
    const ms = [], preds = [];
    for (const [rg, cr] of pairs) {
      const m = e.mat(rg);
      if (isErr(m)) return m;
      ms.push(m);
      const c = e.sc(cr);
      const p = compileCrit(c, e.year);
      if (p.err) return p.err;
      preds.push(p);
    }
    const n = ms[0].h * ms[0].w;
    for (const m of ms) if (m.h * m.w !== n) return new FxErr('#VALUE!', 'Array arguments to COUNTIFS are of different size.');
    const flats = ms.map((m) => m.flat());
    let cand = null;
    for (let k = 0; k < preds.length; k++) {
      const p = preds[k];
      if (!p.keys) continue;
      const m = ms[k];
      if (!m._eq) {
        const mp = new Map(); const f = flats[k];
        for (let i = 0; i < f.length; i++) { const key = eqKey(f[i]); let a = mp.get(key); if (!a) mp.set(key, (a = [])); a.push(i); }
        m._eq = mp;
      }
      let list;
      if (p.keys.length === 1) list = m._eq.get(p.keys[0]) || [];
      else { const set = new Set(); for (const key of p.keys) for (const i of m._eq.get(key) || []) set.add(i); list = [...set].sort((a, b) => a - b); }
      if (!cand || list.length < cand.length) cand = list;
    }
    const out = [];
    const test = (i) => { for (let k = 0; k < preds.length; k++) if (!preds[k].test(flats[k][i])) return false; return true; };
    if (cand) { for (const i of cand) if (test(i)) out.push(i); }
    else for (let i = 0; i < n; i++) if (test(i)) out.push(i);
    return out;
  }
  function sumRange(e, rg, like) { // SUMIF sum_range resized to criteria range shape
    if (rg instanceof Ref && like instanceof Ref && (rg.h !== like.h || rg.w !== like.w)) return new Ref(rg.T, rg.r1, rg.c1, rg.r1 + like.h - 1, rg.c1 + like.w - 1);
    return rg;
  }
  function pairsOf(args, from) { const p = []; for (let k = from; k + 1 < args.length; k += 2) p.push([args[k], args[k + 1]]); return p; }
  def('COUNTIF', function (a) { const ix = matchIdx(this, [[a[0], a[1]]]); return isErr(ix) ? ix : ix.length; });
  def('COUNTIFS', function (a) { const ix = matchIdx(this, pairsOf(a, 0)); return isErr(ix) ? ix : ix.length; });
  function aggIfs(e, valRange, ix, kind) {
    if (isErr(ix)) return ix;
    const f = e.mat(valRange).flat();
    let s = 0, n = 0, mx = -Infinity, mn = Infinity;
    for (const i of ix) {
      const v = f[i];
      if (v instanceof FxErr) return v;
      if (typeof v !== 'number') continue;
      s += v; n++; if (v > mx) mx = v; if (v < mn) mn = v;
    }
    if (kind === 'sum') return s;
    if (kind === 'avg') return n ? s / n : new FxErr('#DIV/0!', 'No matches');
    if (kind === 'max') return n ? mx : 0;
    return n ? mn : 0;
  }
  def('SUMIF', function (a) { const sr = a.length > 2 && a[2] !== EMPTY ? sumRange(this, a[2], a[0]) : a[0]; return aggIfs(this, sr, matchIdx(this, [[a[0], a[1]]]), 'sum'); });
  def('AVERAGEIF', function (a) { const sr = a.length > 2 && a[2] !== EMPTY ? sumRange(this, a[2], a[0]) : a[0]; return aggIfs(this, sr, matchIdx(this, [[a[0], a[1]]]), 'avg'); });
  def('SUMIFS', function (a) { return aggIfs(this, a[0], matchIdx(this, pairsOf(a, 1)), 'sum'); });
  def('AVERAGEIFS', function (a) { return aggIfs(this, a[0], matchIdx(this, pairsOf(a, 1)), 'avg'); });
  def('MAXIFS', function (a) { return aggIfs(this, a[0], matchIdx(this, pairsOf(a, 1)), 'max'); });
  def('MINIFS', function (a) { return aggIfs(this, a[0], matchIdx(this, pairsOf(a, 1)), 'min'); });

  // ---- arrays
  lazy('ARRAYFORMULA', function (a, ctx) { return this.deref(this.ev(a[0], Object.assign({}, ctx, { arr: true }))); });
  def('FILTER', function (args) {
    const m = this.mat(args[0]);
    if (isErr(m)) return m;
    let keepR = new Array(m.h).fill(true), keepC = new Array(m.w).fill(true), byRow = false, byCol = false;
    for (const a of args.slice(1)) {
      const c = this.mat(a);
      if (isErr(c)) return c;
      if (c.w === 1 && c.h === m.h) { byRow = true; for (let i = 0; i < m.h; i++) { const t = c.d[i][0]; if (isErr(t)) return t; if (!(t === true || (typeof t === 'number' && t !== 0))) keepR[i] = false; } }
      else if (c.h === 1 && c.w === m.w) { byCol = true; for (let j = 0; j < m.w; j++) { const t = c.d[0][j]; if (isErr(t)) return t; if (!(t === true || (typeof t === 'number' && t !== 0))) keepC[j] = false; } }
      else return new FxErr('#VALUE!', 'FILTER has mismatched range sizes.');
    }
    let d = m.d;
    if (byRow) d = d.filter((_, i) => keepR[i]);
    if (byCol) d = d.map((r) => r.filter((_, j) => keepC[j]));
    if (!d.length || !d[0].length) return new FxErr('#N/A', 'No matches are found in FILTER evaluation.');
    return new Mat(d);
  });
  function sortCmp(a, b, asc) {
    const ba = a === null || a === '', bb = b === null || b === '';
    if (ba || bb) return ba && bb ? 0 : ba ? 1 : -1; // blanks last
    const ea = a instanceof FxErr, eb = b instanceof FxErr;
    if (ea || eb) return ea && eb ? 0 : ea ? 1 : -1;
    const c = cmpVals(a, b);
    return asc ? c : -c;
  }
  def('SORT', function (args) {
    const m = this.mat(args[0]);
    if (isErr(m)) return m;
    const keys = [];
    if (args.length <= 1) keys.push({ col: 0, asc: true });
    for (let k = 1; k < args.length; k += 2) {
      const ka = args[k];
      const asc = k + 1 < args.length && args[k + 1] !== EMPTY ? truthy(this.sc(args[k + 1])) : true;
      if (isErr(asc)) return asc;
      if (ka instanceof Ref || ka instanceof Mat) {
        const km = this.mat(ka);
        if (km.h === m.h && km.w === 1 && !(ka instanceof Ref && km.h === 1)) { keys.push({ ext: km.flat(), asc }); continue; }
      }
      const col = toNum(this.sc(ka));
      if (isErr(col)) return col;
      if (col < 1 || col > m.w) return new FxErr('#VALUE!', 'SORT column out of range');
      keys.push({ col: Math.trunc(col) - 1, asc });
    }
    const idx = m.d.map((_, i) => i);
    idx.sort((i, j) => {
      for (const k of keys) {
        const a = k.ext ? k.ext[i] : m.d[i][k.col], b = k.ext ? k.ext[j] : m.d[j][k.col];
        const c = sortCmp(a, b, k.asc);
        if (c) return c;
      }
      return i - j;
    });
    return new Mat(idx.map((i) => m.d[i]));
  });
  def('SORTN', function (args) {
    const n = args.length > 1 && args[1] !== EMPTY ? toNum(this.sc(args[1])) : 1;
    const rest = [args[0]].concat(args.slice(3));
    const s = FN.SORT.f.call(this, rest);
    if (isErr(s)) return s;
    return new Mat(s.d.slice(0, Math.max(0, n)));
  });
  def('UNIQUE', function (args) {
    const m = this.mat(args[0]);
    if (isErr(m)) return m;
    const seen = new Set(), d = [];
    for (const r of m.d) { const k = r.map((v) => eqKey(v)).join('\u0001'); if (!seen.has(k)) { seen.add(k); d.push(r); } }
    return new Mat(d);
  });
  const chooseImpl = (cols) => function (args) {
    const m = this.mat(args[0]);
    if (isErr(m)) return m;
    const n = cols ? m.w : m.h, sel = [];
    for (const a of args.slice(1)) {
      const im = this.mat(a);
      for (const v of im.flat()) {
        const k = toNum(v); if (isErr(k)) return k;
        let i = Math.trunc(k);
        if (i < 0) i = n + i + 1;
        if (i < 1 || i > n) return new FxErr('#VALUE!', (cols ? 'CHOOSECOLS' : 'CHOOSEROWS') + ' index out of range');
        sel.push(i - 1);
      }
    }
    if (cols) return new Mat(m.d.map((r) => sel.map((j) => r[j])));
    return new Mat(sel.map((i) => m.d[i]));
  };
  FN.CHOOSECOLS = { f: chooseImpl(true) };
  FN.CHOOSEROWS = { f: chooseImpl(false) };
  def('HSTACK', function (args) { return hstack(args.map((a) => toMatV(this.deref(a)))); });
  def('VSTACK', function (args) { return vstack(args.map((a) => toMatV(this.deref(a)))); });
  def('TRANSPOSE', function (args) { const m = this.mat(args[0]); if (isErr(m)) return m; return new Mat(m.d[0].map((_, j) => m.d.map((r) => r[j]))); });
  def('FLATTEN,TOCOL', function (args) { const out = []; for (const a of args) for (const v of this.mat(a).flat()) out.push([v]); return new Mat(out); });
  def('SEQUENCE', function (args) {
    const r = intArg(this.sc(args[0]), 1), c = intArg(args.length > 1 ? this.sc(args[1]) : EMPTY, 1);
    const st = toNum(argOr(args.length > 2 ? this.sc(args[2]) : EMPTY, 1)), sp = toNum(argOr(args.length > 3 ? this.sc(args[3]) : EMPTY, 1));
    const e = firstErr(r, c, st, sp); if (e) return e;
    const d = []; let v = st;
    for (let i = 0; i < r; i++) { const row = []; for (let j = 0; j < c; j++) { row.push(v); v += sp; } d.push(row); }
    return new Mat(d);
  });
  def('MAP', function (args, ctx) {
    const L = args[args.length - 1];
    if (!(L instanceof Lambda)) return new FxErr('#VALUE!', 'MAP expects a LAMBDA');
    const ms = args.slice(0, -1).map((a) => this.mat(a));
    for (const m of ms) if (isErr(m)) return m;
    const h = ms[0].h, w = ms[0].w;
    const d = [];
    for (let i = 0; i < h; i++) {
      const row = [];
      for (let j = 0; j < w; j++) {
        let v = this.deref(this.callLambda(L, ms.map((m) => (i < m.h && j < m.w ? m.d[i][j] : null)), ctx));
        if (v instanceof Mat) v = v.d[0][0];
        row.push(v === EMPTY ? null : v);
      }
      d.push(row);
    }
    return new Mat(d);
  });
  const byImpl = (rows) => function (args, ctx) {
    const m = this.mat(args[0]), L = args[1];
    if (!(L instanceof Lambda)) return ERR.VALUE;
    const out = [];
    const n = rows ? m.h : m.w;
    for (let i = 0; i < n; i++) {
      const part = rows ? new Mat([m.d[i]]) : new Mat(m.d.map((r) => [r[i]]));
      let v = this.deref(this.callLambda(L, [part], ctx));
      if (v instanceof Mat) v = v.d[0][0];
      out.push(v);
    }
    return rows ? new Mat(out.map((v) => [v])) : new Mat([out]);
  };
  FN.BYROW = { f: byImpl(true) };
  FN.BYCOL = { f: byImpl(false) };

  // ---- QUERY (subset: select / where / group by / order by / limit / offset / label)
  function qTokens(q) {
    const toks = []; let i = 0;
    while (i < q.length) {
      const ch = q[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === "'" || ch === '"') { const j = q.indexOf(ch, i + 1); toks.push({ t: 's', v: q.slice(i + 1, j < 0 ? q.length : j) }); i = j < 0 ? q.length : j + 1; continue; }
      if (ch === '`') { const j = q.indexOf('`', i + 1); toks.push({ t: 'id', v: q.slice(i + 1, j) }); i = j + 1; continue; }
      let m;
      if ((m = /^\d+(\.\d+)?/.exec(q.slice(i)))) { toks.push({ t: 'n', v: parseFloat(m[0]) }); i += m[0].length; continue; }
      if ((m = /^(<=|>=|<>|!=|=|<|>|\(|\)|,|\*|\+|-|\/)/.exec(q.slice(i)))) { toks.push({ t: 'p', v: m[0] }); i += m[0].length; continue; }
      if ((m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(q.slice(i)))) { toks.push({ t: 'w', v: m[0] }); i += m[0].length; continue; }
      throw new FxErr('#VALUE!', 'QUERY: unexpected ' + ch);
    }
    return toks;
  }
  const QAGG = new Set(['count', 'sum', 'avg', 'min', 'max']);
  function runQuery(m, q, headers, colOf) {
    const toks = qTokens(q); let p = 0;
    const kw = (w) => toks[p] && toks[p].t === 'w' && toks[p].v.toLowerCase() === w;
    const kw2 = (a, b) => kw(a) && toks[p + 1] && toks[p + 1].t === 'w' && toks[p + 1].v.toLowerCase() === b;
    const expect = (v) => { if (!toks[p] || toks[p].v !== v) throw new FxErr('#VALUE!', 'QUERY: expected ' + v); p++; };
    const hdr = m.d.slice(0, headers), data = m.d.slice(headers);
    // column typing: majority type; others -> null
    const types = [];
    for (let j = 0; j < m.w; j++) {
      let nn = 0, ns = 0, nb = 0;
      for (const r of data) { const v = r[j]; if (typeof v === 'number') nn++; else if (typeof v === 'boolean') nb++; else if (typeof v === 'string' && v !== '') ns++; }
      types.push(nn >= ns && nn >= nb && nn > 0 ? 'n' : nb > ns ? 'b' : 's');
    }
    const rows = data.map((r) => r.map((v, j) => {
      if (v === null || v === '' || v instanceof FxErr) return null;
      const t = types[j];
      if (t === 'n') return typeof v === 'number' ? v : null;
      if (t === 'b') return typeof v === 'boolean' ? v : null;
      return typeof v === 'string' ? v : null;
    }));
    function colRef() {
      const tk = toks[p];
      if (!tk) throw new FxErr('#VALUE!', 'QUERY: column expected');
      p++;
      const j = colOf(tk.v);
      if (j < 0 || j >= m.w) throw new FxErr('#VALUE!', 'QUERY: unknown column ' + tk.v);
      return j;
    }
    function selItem() {
      const tk = toks[p];
      if (tk && tk.t === 'w' && QAGG.has(tk.v.toLowerCase()) && toks[p + 1] && toks[p + 1].v === '(') {
        p += 2; const j = colRef(); expect(')');
        return { agg: tk.v.toLowerCase(), j, key: tk.v.toLowerCase() + '(' + j + ')' };
      }
      const j = colRef();
      return { j, key: 'c' + j };
    }
    // where expression
    function wPrimary() {
      if (toks[p] && toks[p].v === '(') { p++; const e = wOr(); expect(')'); return e; }
      if (kw('not')) { p++; const e = wPrimary(); return (r) => !e(r); }
      const j = colRef();
      if (kw2('is', 'null')) { p += 2; return (r) => r[j] === null; }
      if (kw('is') && toks[p + 1] && toks[p + 1].v.toLowerCase() === 'not') { p += 3; return (r) => r[j] !== null; }
      let op;
      if (kw('contains')) { p++; op = 'contains'; }
      else if (kw2('starts', 'with')) { p += 2; op = 'starts'; }
      else if (kw2('ends', 'with')) { p += 2; op = 'ends'; }
      else if (kw('matches')) { p++; op = 'matches'; }
      else if (kw('like')) { p++; op = 'like'; }
      else { op = toks[p].v; p++; }
      let rhs;
      const tk = toks[p];
      if (tk.t === 's' || tk.t === 'n') { p++; rhs = () => tk.v; }
      else if (tk.t === 'w' && /^(true|false)$/i.test(tk.v)) { p++; const b = /^true$/i.test(tk.v); rhs = () => b; }
      else if (tk.t === 'w' && /^date$/i.test(tk.v)) { p++; const s = toks[p++].v; const n = parseNumLike(s, 2000); rhs = () => n; }
      else { const k = colRef(); rhs = (r) => r[k]; }
      return (r) => {
        const a = r[j], b = rhs(r);
        if (a === null) return op === '!=' || op === '<>' ? b !== null : false;
        switch (op) {
          case '=': return cmpVals(a, b) === 0 && typeRank(a) === typeRank(b);
          case '!=': case '<>': return !(cmpVals(a, b) === 0 && typeRank(a) === typeRank(b));
          case '<': return typeRank(a) === typeRank(b) && cmpVals(a, b) < 0;
          case '>': return typeRank(a) === typeRank(b) && cmpVals(a, b) > 0;
          case '<=': return typeRank(a) === typeRank(b) && cmpVals(a, b) <= 0;
          case '>=': return typeRank(a) === typeRank(b) && cmpVals(a, b) >= 0;
          case 'contains': return String(a).includes(String(b));
          case 'starts': return String(a).startsWith(String(b));
          case 'ends': return String(a).endsWith(String(b));
          case 'matches': return new RegExp('^(?:' + b + ')$').test(String(a));
          case 'like': return new RegExp('^' + String(b).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$').test(String(a));
          default: return false;
        }
      };
    }
    function wAnd() { let e = wPrimary(); while (kw('and')) { p++; const a = e, b = wPrimary(); e = (r) => a(r) && b(r); } return e; }
    function wOr() { let e = wAnd(); while (kw('or')) { p++; const a = e, b = wAnd(); e = (r) => a(r) || b(r); } return e; }

    let sel = null, where = null, group = null, order = null, limit = -1, offset = 0;
    const labels = new Map();
    while (p < toks.length) {
      if (kw('select')) {
        p++;
        if (toks[p] && toks[p].v === '*') { p++; sel = null; }
        else { sel = [selItem()]; while (toks[p] && toks[p].v === ',') { p++; sel.push(selItem()); } }
      } else if (kw('where')) { p++; where = wOr(); }
      else if (kw2('group', 'by')) { p += 2; group = [colRef()]; while (toks[p] && toks[p].v === ',') { p++; group.push(colRef()); } }
      else if (kw2('order', 'by')) {
        p += 2; order = [];
        for (;;) { const it = selItem(); let asc = true; if (kw('desc')) { p++; asc = false; } else if (kw('asc')) p++; order.push({ it, asc }); if (toks[p] && toks[p].v === ',') { p++; continue; } break; }
      } else if (kw('limit')) { p++; limit = toks[p++].v; }
      else if (kw('offset')) { p++; offset = toks[p++].v; }
      else if (kw('label')) {
        p++;
        for (;;) { const it = selItem(); const s = toks[p++]; labels.set(it.key, s.v); if (toks[p] && toks[p].v === ',') { p++; continue; } break; }
      } else if (kw('format') || kw('options')) { p = toks.length; }
      else throw new FxErr('#VALUE!', 'QUERY: unsupported clause ' + toks[p].v);
    }
    if (!sel) sel = Array.from({ length: m.w }, (_, j) => ({ j, key: 'c' + j }));
    let rs = where ? rows.filter(where) : rows;
    const hasAgg = sel.some((s) => s.agg) || group;
    const aggv = (agg, vals) => {
      const nn = vals.filter((v) => v !== null);
      if (agg === 'count') return nn.length;
      if (!nn.length) return null;
      if (agg === 'sum') return nn.reduce((a, b) => a + (typeof b === 'number' ? b : 0), 0);
      if (agg === 'avg') return nn.reduce((a, b) => a + b, 0) / nn.length;
      if (agg === 'min') return nn.reduce((a, b) => (cmpVals(b, a) < 0 ? b : a));
      return nn.reduce((a, b) => (cmpVals(b, a) > 0 ? b : a));
    };
    let out;
    const evalItem = (it, grpRows, r) => (it.agg ? aggv(it.agg, grpRows.map((x) => x[it.j])) : r[it.j]);
    if (hasAgg) {
      const groups = new Map();
      for (const r of rs) {
        const k = (group || []).map((j) => eqKey(r[j])).join('\u0001');
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(r);
      }
      let gl = [...groups.values()];
      if (group) gl.sort((a, b) => { for (const j of group) { const c = sortCmp(a[0][j], b[0][j], true); if (c) return c; } return 0; });
      if (!group && !gl.length) gl = [[]];
      out = gl.map((g) => ({ g, r: g[0] || [] }));
    } else out = rs.map((r) => ({ g: [r], r }));
    if (order) {
      out.sort((a, b) => {
        for (const o of order) { const c = sortCmp(evalItem(o.it, a.g, a.r), evalItem(o.it, b.g, b.r), o.asc); if (c) return c; }
        return 0;
      });
    }
    if (offset) out = out.slice(offset);
    if (limit >= 0) out = out.slice(0, limit);
    const body = out.map((o) => sel.map((it) => evalItem(it, o.g, o.r)));
    const head = sel.map((it) => {
      if (labels.has(it.key)) return labels.get(it.key);
      const h = hdr.map((r) => r[it.j]).filter((v) => v !== null && v !== '').join(' ');
      return it.agg ? (it.agg + ' ' + h).trim() : h;
    });
    const showHead = head.some((h) => h !== '');
    const d = showHead ? [head].concat(body) : body;
    if (!d.length) return new FxErr('#N/A', 'Query completed with an empty output.');
    return new Mat(d);
  }
  def('QUERY', function (args) {
    const src = args[0];
    const m = this.mat(src);
    if (isErr(m)) return m;
    const q = toStr(this.sc(args[1]));
    if (isErr(q)) return q;
    let headers = args.length > 2 && args[2] !== EMPTY ? toNum(this.sc(args[2])) : -1;
    if (headers < 0) headers = m.h > 1 && m.d[0].every((v) => typeof v === 'string' || v === null) && m.d[1].some((v) => typeof v === 'number') ? 1 : 0;
    const colOf = (id) => {
      const mm = /^Col(\d+)$/i.exec(id);
      if (mm) return +mm[1] - 1;
      if (src instanceof Ref && /^[A-Za-z]{1,3}$/.test(id)) return colIdx(id) - src.c1;
      return -1;
    };
    try { return runQuery(m, q, headers, colOf); } catch (e) { if (e instanceof FxErr) return e; throw e; }
  });

  // ---------------------------------------------------------------- recalc
  // book: { tabs: { [title]: { rows, f: fspec, fmt?, spill?, nrows? } }, tables?, names? }
  // opts: { now: Date, spillOut?: {} }
  function recalc(book, opts) {
    opts = opts || {};
    const e = new Engine(book, opts);
    // Evaluate tabs in dependency order (tabs referenced first) to keep recursion shallow.
    const order = tabOrder(e);
    for (const T of order) for (const F of T.forms.values()) e.evalF(F);
    const out = {};
    for (const [name, T] of e.tabs) {
      const rows = T.rows.map((r) => (r ? r.slice() : []));
      const put = (r, c, s) => {
        while (rows.length <= r) rows.push([]);
        const row = rows[r];
        while (row.length < c) row.push('');
        row[c] = s;
      };
      for (const k of T.prior) { const r = Math.floor(k / CW), c = k % CW; if (rows[r] && c < rows[r].length) rows[r][c] = ''; }
      const fx = T.fmt.x || {}, fc = T.fmt.c || {};
      const code = (r, c) => fx[r + ',' + c] || fc[c] || 'General';
      for (const F of T.forms.values()) put(F.r, F.c, formatValue(F.spill ? F.v.d[0][0] : F.v, code(F.r, F.c)));
      const spill = [];
      for (const [k, o] of T.own) {
        const r = Math.floor(k / CW), c = k % CW;
        put(r, c, formatValue(o.F.v.d[o.i][o.j], code(r, c)));
      }
      for (const F of T.forms.values()) if (F.spill) for (let j = 0; j < F.spill.w; j++) spill.push([F.c + j, F.r + (j ? 0 : 1), F.r + F.spill.h - 1]);
      if (opts.spillOut) opts.spillOut[name] = spill.filter((s) => s[1] <= s[2]);
      out[name] = rows;
    }
    if (opts.detail) opts.detail.engine = e;
    return out;
  }
  function tabOrder(e) {
    const deps = new Map();
    for (const T of e.tabs.values()) {
      const s = new Set();
      const seen = new Set();
      for (const F of T.forms.values()) {
        if (seen.has(F.ent)) continue;
        seen.add(F.ent);
        if (F.ent.ast) walk(F.ent.ast, (n) => { if (n.t === 'ref' && n.sheet !== null) { const U = e.tab(n.sheet); if (U && U !== T) s.add(U); } if (n.t === 'sref' && e.tables[n.table]) { const U = e.tab(e.tables[n.table].tab); if (U && U !== T) s.add(U); } });
      }
      deps.set(T, s);
    }
    const out = [], mark = new Map();
    const visit = (T) => { if (mark.get(T)) return; mark.set(T, 1); for (const U of deps.get(T)) visit(U); out.push(T); };
    for (const T of e.tabs.values()) visit(T);
    return out;
  }
  function walk(n, f) {
    f(n);
    if (n.a) walk(n.a, f);
    if (n.b) walk(n.b, f);
    if (n.args) n.args.forEach((x) => walk(x, f));
    if (n.rows) n.rows.forEach((r) => r.forEach((x) => walk(x, f)));
    if (n.f && typeof n.f === 'object') walk(n.f, f);
  }

  const api = {
    parse, extract, expand, recalc, inferFormats, learnFormats, formatValue, fmtNum, parseDisplay, parseNumLike,
    toTemplate, fromTemplate, Engine, FxErr, Mat, FUNCTIONS: Object.keys(FN).filter((k) => FN[k] && FN[k].f).sort(),
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.__FX = api;
  else if (root) root.__FX = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
