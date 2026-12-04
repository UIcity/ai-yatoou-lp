// unit.test.js - synthetic-data tests for formula.js. Run: node unit.test.js
'use strict';
const FX = require('./formula.js');

let pass = 0, fail = 0;
function eq(name, got, exp) {
  const g = JSON.stringify(got), e = JSON.stringify(exp);
  if (g === e) pass++;
  else { fail++; console.log('FAIL', name, '\n   expected', e, '\n   got     ', g); }
}
const NOW = new Date('2026-12-04T03:00:00Z'); // 12:00 in Tokyo

// Build a book from { tab: rows } where cells starting with "=" are formulas.
function book(spec, extra) {
  const tabs = {};
  for (const [name, rows] of Object.entries(spec)) {
    const grid = rows.map((r) => r.map((v) => (typeof v === 'string' && v[0] === '=' ? { formulaValue: v } : v === '' ? null : { stringValue: String(v) })));
    tabs[name] = { rows: rows.map((r) => r.map((v) => (typeof v === 'string' && v[0] === '=' ? '' : String(v)))), f: FX.extract(grid) };
  }
  return Object.assign({ tabs }, extra || {});
}
function calc(spec, opts, extra) { return FX.recalc(book(spec, extra), Object.assign({ now: NOW }, opts || {})); }
// Evaluate one formula in a tiny sheet. Returns the display string.
function ev(f, rows, fmt) {
  const data = (rows || []).map((r) => r.slice());
  const r = data.length;
  data.push([f]);
  const b = book({ S: data });
  if (fmt) b.tabs.S.fmt = { c: { 0: fmt }, x: {} };
  return FX.recalc(b, { now: NOW }).S[r][0];
}

// ------------------------------------------------------------ parser
{
  const a = FX.parse('=1+2*3^2');
  eq('precedence', a.t + a.op + a.b.op + a.b.b.op, 'op+*^');
  eq('unary minus binds tighter than ^', ev('=-2^2'), '4');
  eq('percent postfix', ev('=50%*4'), '2');
  eq('concat lower than +', ev('="a"&1+2'), 'a3');
  eq('comparison lowest', ev('=1+1=2'), 'TRUE');
  const r = FX.parse("='Sheet 1｜x'!$A$2:B");
  eq('quoted sheet open range', [r.sheet, r.c1, r.r1, r.c2, r.r2], ['Sheet 1｜x', 0, 1, 1, Infinity]);
  const w = FX.parse('=$H:$H');
  eq('whole column', [w.c1, w.r1, w.r2], [7, 0, Infinity]);
  const q = FX.parse("='it''s'!A1");
  eq('escaped quote in sheet', q.sheet, "it's");
  eq('unquoted sheet', FX.parse('=Data!B3').sheet, 'Data');
  eq('string escape', FX.parse('="a""b"').v, 'a"b');
  const arr = FX.parse('={1,2;3,4}');
  eq('array literal shape', [arr.rows.length, arr.rows[0].length], [2, 2]);
  eq('empty args', FX.parse('=INDEX(A1:B2,,2)').args[1].t, 'empty');
  eq('function vs ref (LOG10)', FX.parse('=LOG10(A1)').name, 'LOG10');
  const s = FX.parse('=Tbl[Amount]');
  eq('structured ref', [s.t, s.table, s.col], ['sref', 'Tbl', 'Amount']);
  let msg = '';
  try { FX.parse('=SUM(1,2'); } catch (e) { msg = e.name; }
  eq('syntax error throws', msg, 'FxSyntaxError');
  try { msg = ''; FX.parse('=1+)'); } catch (e) { msg = e.name; }
  eq('syntax error 2', msg, 'FxSyntaxError');
  eq('syntax error displays #ERROR!', ev('=IF(1,2))'), '#ERROR!');
  eq('unknown function', ev('=FOOBAR(1)'), '#NAME?');
  eq('error literal', ev('=ISNA(#N/A)'), 'TRUE');
}

// ------------------------------------------------------------ coercion of display strings
{
  const P = (s) => FX.parseDisplay(s, 2026);
  eq('int', P('1234'), 1234);
  eq('thousands', P('1,234'), 1234);
  eq('negative', P('-5'), -5);
  eq('decimal', P('12.5'), 12.5);
  eq('yen', P('¥1,234'), 1234);
  eq('neg yen', P('-¥1,234'), -1234);
  eq('percent', P('50%'), 0.5);
  eq('date iso', P('2026-12-04'), 46360);
  eq('date slash', P('2026/12/04'), 46360);
  eq('date slash short', P('2026/1/5'), 46027);
  eq('datetime', P('2026/12/04 13:05'), 46360 + (13 * 60 + 5) / 1440);
  eq('jp date', P('2026年12月4日'), 46360);
  eq('m/d uses current year', P('12/4'), 46360);
  eq('time', P('13:05'), (13 * 60 + 5) / 1440);
  eq('bool', [P('TRUE'), P('FALSE')], [true, false]);
  eq('empty', P(''), null);
  eq('leading zero stays text', P('0012'), '0012');
  eq('phone stays text', P('090-1234-5678'), '090-1234-5678');
  eq('text', P('abc'), 'abc');
  eq('arith on display numbers', ev('=A1+A2', [['1,000'], ['¥250']]), '1250');
  // text-typed hint (fspec.txt) keeps numeric-looking text as text
  const b = book({ S: [['5'], ['=ISNUMBER(A1)']] });
  b.tabs.S.f.txt = [[0, 0, 0]];
  eq('txt hint', FX.recalc(b, { now: NOW }).S[1][0], 'FALSE');
}

// ------------------------------------------------------------ operators & comparisons
{
  eq('blank = ""', ev('=A1=""', [['']]), 'TRUE');
  eq('blank = 0', ev('=A1=0', [['']]), 'TRUE');
  eq('text vs number', ev('="1"=1'), 'FALSE');
  eq('case-insensitive =', ev('="ABC"="abc"'), 'TRUE');
  eq('text > number', ev('="a">99999'), 'TRUE');
  eq('float equality', ev('=0.1+0.2=0.3'), 'TRUE');
  eq('div0', ev('=1/0'), '#DIV/0!');
  eq('text arithmetic error', ev('="x"+1'), '#VALUE!');
  eq('numeric text arithmetic', ev('="3"*2'), '6');
  eq('blank ref displays empty', ev('=A1', [['']]), '');
  eq('concat number', ev('=1/4&""'), '0.25');
  eq('concat date serial', ev('=A1&""', [['2026/12/04']]), '46360');
  eq('concat bool', ev('=TRUE&"x"'), 'TRUEx');
}

// ------------------------------------------------------------ logic / info / text / math
{
  eq('IF lazy', ev('=IF(TRUE,1,1/0)'), '1');
  eq('IF no else', ev('=IF(FALSE,1)'), 'FALSE');
  eq('IFS', ev('=IFS(1>2,"a",2>1,"b")'), 'b');
  eq('IFS no match', ev('=IFS(FALSE,1)'), '#N/A');
  eq('IFERROR', ev('=IFERROR(1/0,"x")'), 'x');
  eq('IFNA passes other errors', ev('=IFNA(1/0,"x")'), '#DIV/0!');
  eq('AND range ignores text', ev('=AND(A1:A3)', [[true], ['x'], [1]]), 'TRUE');
  eq('OR', ev('=OR(FALSE,0,1)'), 'TRUE');
  eq('NOT', ev('=NOT(0)'), 'TRUE');
  eq('SWITCH', ev('=SWITCH(2,1,"a",2,"b","z")'), 'b');
  eq('SWITCH default', ev('=SWITCH(9,1,"a","z")'), 'z');
  eq('N', ev('=N("x")+N(TRUE)+N(5)'), '6');
  eq('ISNUMBER date', ev('=ISNUMBER(A1)', [['2026/01/01']]), 'TRUE');
  eq('ISBLANK', ev('=ISBLANK(A1)', [['']]), 'TRUE');
  eq('SEARCH ci', ev('=SEARCH("b","ABC")'), '2');
  eq('SEARCH wildcard', ev('=SEARCH("a?c","xxabc")'), '3');
  eq('SEARCH not found', ev('=SEARCH("z","abc")'), '#VALUE!');
  eq('FIND cs', ev('=FIND("B","abcB")'), '4');
  eq('LEN/LEFT/RIGHT/MID', ev('=LEN("あいう")&LEFT("abc",2)&RIGHT("abc")&MID("abcdef",2,3)'), '3abcbcd');
  eq('TRIM', ev('=TRIM("  a   b ")'), 'a b');
  eq('REPT', ev('=REPT("█",3)'), '███');
  eq('CONCATENATE range', ev('=CONCATENATE(A1:A2,"!")', [['a'], ['b']]), 'ab!');
  eq('TEXTJOIN', ev('=TEXTJOIN("、",TRUE,A1:A3)', [['a'], [''], ['c']]), 'a、c');
  eq('VALUE', ev('=VALUE("1,234")+1'), '1235');
  eq('VALUE error', ev('=VALUE("abc")'), '#VALUE!');
  eq('ROUND half up', ev('=ROUND(2.5)&","&ROUND(-2.5)&","&ROUND(1.005,2)'), '3,-3,1.01');
  eq('ROUNDUP/DOWN', ev('=ROUNDUP(1.21,1)&","&ROUNDDOWN(-1.29,1)'), '1.3,-1.2');
  eq('INT negative', ev('=INT(-1.5)'), '-2');
  eq('ABS', ev('=ABS(-3)'), '3');
  eq('MAX/MIN empty', ev('=MAX(A1:A2)&","&MIN(A1:A2)', [[''], ['x']]), '0,0');
  eq('SUM ignores text in range', ev('=SUM(A1:A3)', [['1'], ['x'], ['2']]), '3');
  eq('SUM text arg', ev('=SUM("x")'), '#VALUE!');
  eq('AVERAGE', ev('=AVERAGE(A1:A3)', [['1'], ['2'], ['6']]), '3');
  eq('COUNT/COUNTA', ev('=COUNT(A1:A4)&","&COUNTA(A1:A4)', [['1'], ['x'], [''], ['2026/1/1']]), '2,3');
  eq('COUNTA counts formula ""', calc({ S: [['=""'], ['=COUNTA(A1)']] }).S[1][0], '1');
  eq('SUMPRODUCT', ev('=SUMPRODUCT((A1:A3="x")*B1:B3)', [['x', '2'], ['y', '3'], ['X', '4']]), '6');
  eq('SUMPRODUCT --', ev('=SUMPRODUCT(--(A1:A3<>""))', [['x'], [''], ['1']]), '2');
  eq('REGEXMATCH', ev('=REGEXMATCH("abc123","\\d+")'), 'TRUE');
  eq('HYPERLINK shows label', ev('=HYPERLINK("https://x","open")'), 'open');
  eq('SPARKLINE blank', ev('=SPARKLINE(1,{"charttype","bar"})'), '');
}

// ------------------------------------------------------------ dates
{
  eq('TODAY (Tokyo)', ev('=TODAY()', null, 'yyyy/mm/dd'), '2026/12/04');
  const late = FX.recalc(book({ S: [['=TODAY()']] }), { now: new Date('2026-12-04T16:00:00Z') }).S[0][0];
  eq('TODAY rolls over at Tokyo midnight', late, '46361');
  eq('NOW', ev('=NOW()', null, 'yyyy/mm/dd hh:mm'), '2026/12/04 12:00');
  eq('DATE overflow', ev('=DATE(2026,13,1)', null, 'yyyy-mm-dd'), '2027-01-01');
  eq('EOMONTH', ev('=EOMONTH("2026/02/10",0)', null, 'yyyy/mm/dd'), '2026/02/28');
  eq('EOMONTH neg', ev('=EOMONTH(DATE(2026,3,31),-1)', null, 'yyyy/m/d'), '2026/2/28');
  eq('EDATE clamp', ev('=EDATE(DATE(2026,1,31),1)', null, 'yyyy/mm/dd'), '2026/02/28');
  eq('YEAR/MONTH/DAY', ev('=YEAR(A1)&"-"&MONTH(A1)&"-"&DAY(A1)', [['2026年12月4日']]), '2026-12-4');
  eq('WEEKDAY', ev('=WEEKDAY(DATE(2026,12,4))&WEEKDAY(DATE(2026,12,4),2)'), '65');
  eq('DATEDIF', ev('=DATEDIF(DATE(2020,5,15),DATE(2026,12,4),"Y")&","&DATEDIF(DATE(2026,1,31),DATE(2026,3,1),"M")&","&DATEDIF(DATE(2026,1,1),DATE(2026,12,4),"D")'), '6,1,337');
  eq('date arithmetic', ev('=A1-A2', [['2026/12/04'], ['2026/11/30']]), '4');
  eq('TEXT date', ev('=TEXT(DATE(2026,12,4),"yyyy/mm/dd(ddd)")'), '2026/12/04(金)');
  eq('TEXT YYYY/MM upper', ev('=TEXT(46360,"YYYY/MM")'), '2026/12');
  eq('TEXT time', ev('=TEXT(0.5+1/1440,"h:mm")'), '12:01');
}

// ------------------------------------------------------------ criteria
{
  const rows = [['a', '1'], ['b', '5'], ['', '10'], ['A', '2026/01/01'], ['ab', 'x'], ['5', '']];
  const C = (crit) => ev(`=COUNTIF(A1:A6,${crit})`, rows);
  const D = (crit) => ev(`=COUNTIF(B1:B6,${crit})`, rows);
  eq('crit text ci', C('"a"'), '2');
  eq('crit <>', C('"<>"'), '5');
  eq('crit blank', C('""'), '1');
  eq('crit <>x', C('"<>a"'), '4');
  eq('crit wildcard *', C('"a*"'), '3');
  eq('crit wildcard ? (text only)', C('"?"'), '3');
  eq('crit ?* (text only)', C('"?*"'), '4');
  eq('crit number', D('5'), '1');
  eq('crit >5', D('">5"'), '2');
  eq('crit <=date', D('"<=2026-01-01"'), '4');
  eq('crit <date', D('"<2026/01/01"'), '3');
  eq('crit >=date concat', D('">="&DATE(2026,1,1)'), '1');
  eq('crit numeric string matches number', D('"10"'), '1');
  eq('crit numeric string matches text', C('"5"'), '1');
  eq('crit ">0" ignores text', D('">0"'), '4');
  eq('crit escaped ~*', ev('=COUNTIF(A1:A2,"a~*")', [['a*'], ['ab']]), '1');
  eq('SUMIF', ev('=SUMIF(A1:A3,"x",B1:B3)', [['x', '1'], ['y', '2'], ['X', '3']]), '4');
  eq('SUMIF no sum range', ev('=SUMIF(A1:A3,">1")', [['1'], ['2'], ['3']]), '5');
  eq('SUMIFS', ev('=SUMIFS(C1:C4,A1:A4,"x",B1:B4,">=2")', [['x', '1', '10'], ['x', '2', '20'], ['y', '3', '30'], ['x', '3', '40']]), '60');
  eq('COUNTIFS multi', ev('=COUNTIFS(A1:A4,"x",B1:B4,"<>")', [['x', '1'], ['x', ''], ['y', '1'], ['x', 'z']]), '2');
  eq('MAXIFS', ev('=MAXIFS(B1:B3,A1:A3,"x")', [['x', '2026/1/5'], ['x', '2026/2/1'], ['y', '2027/1/1']], 'yyyy/mm/dd'), '2026/02/01');
  eq('MAXIFS none', ev('=MAXIFS(B1:B2,A1:A2,"z")', [['x', '1'], ['y', '2']]), '0');
  eq('COUNTIFS size mismatch', ev('=COUNTIFS(A1:A2,"x",B1:B3,"y")', [['x', 'y'], ['x', 'y'], ['', '']]), '#VALUE!');
}

// ------------------------------------------------------------ lookups
{
  const t = [['id', 'name', 'n'], ['K1', 'alpha', '10'], ['K2', 'beta', '20'], ['k3', 'gamma', '30'], ['5', 'num', '50']];
  eq('VLOOKUP exact', ev('=VLOOKUP("K2",A1:C5,2,FALSE)', t), 'beta');
  eq('VLOOKUP ci', ev('=VLOOKUP("K3",A1:C5,3,FALSE)', t), '30');
  eq('VLOOKUP not found', ev('=VLOOKUP("zz",A1:C5,2,FALSE)', t), '#N/A');
  eq('VLOOKUP number vs text', ev('=VLOOKUP(5,A1:C5,2,FALSE)', t), 'num');
  eq('VLOOKUP col out of range', ev('=VLOOKUP("K1",A1:C5,9,FALSE)', t), '#REF!');
  eq('VLOOKUP approx', ev('=VLOOKUP(25,A1:B4,2)', [['0', 'a'], ['10', 'b'], ['20', 'c'], ['30', 'd']]), 'c');
  eq('MATCH exact', ev('=MATCH("gamma",B1:B5,0)', t), '4');
  eq('MATCH wildcard', ev('=MATCH("b*",B1:B5,0)', t), '3');
  eq('MATCH approx', ev('=MATCH(15,{0,10,20})'), '2');
  eq('MATCH array lookup', ev('=SUM(IFNA(MATCH({"x","b"},{"a","b"},0),0))'), '2');
  eq('INDEX/MATCH whole col', ev('=INDEX($C:$C,MATCH("K2",$A:$A,0))', t), '20');
  eq('INDEX 2d', ev('=INDEX(A1:C5,3,2)', t), 'beta');
  eq('INDEX out of range', ev('=INDEX(A1:C5,9,1)', t), '#REF!');
  eq('INDEX single row', ev('=INDEX(A1:C1,2)', t), 'name');
  eq('XLOOKUP', ev('=XLOOKUP("k2",A2:A5,C2:C5,"none")', t), '20');
  eq('XLOOKUP not found', ev('=XLOOKUP("q",A2:A5,C2:C5,"none")', t), 'none');
  eq('ROW()/COLUMN()', calc({ S: [['', ''], ['', '=ROW()&","&COLUMN()']] }).S[1][1], '2,2');
  eq('ROWS', ev('=ROWS(A1:A10)'), '10');
}

// ------------------------------------------------------------ arrays & spills
{
  const out = calc({ S: [['n', 'v', ''], ['b', '2', '=FILTER(A2:B4,B2:B4>1)'], ['a', '3', ''], ['c', '1', '']] }).S;
  eq('FILTER spill', [out[1][2], out[1][3], out[2][2], out[2][3]], ['b', '2', 'a', '3']);
  eq('FILTER no match', ev('=FILTER(A1:A2,A1:A2="z")', [['x'], ['y']]), '#N/A');
  eq('IFERROR FILTER', ev('=IFERROR(FILTER(A1:A2,A1:A2="z"),"none")', [['x'], ['y']]), 'none');
  const s2 = calc({ S: [['3', 'c', '=SORT(A1:B3,1,FALSE)'], ['1', 'a', ''], ['2', 'b', '']] }).S;
  eq('SORT desc', [s2[0][2], s2[1][2], s2[2][2], s2[2][3]], ['3', '2', '1', 'a']);
  const s3 = calc({ S: [['b', '=SORT(A1:A4)'], [''], ['a'], ['10']] }).S;
  eq('SORT numbers<text, blanks last', [s3[0][1], s3[1][1], s3[2][1], s3[3][1]], ['10', 'a', 'b', '']);
  const s4 = calc({ S: [['x', '1', '=SORT(A1:A3,B1:B3,FALSE)'], ['y', '3', ''], ['z', '2', '']] }).S;
  eq('SORT by external array', [s4[0][2], s4[1][2], s4[2][2]], ['y', 'z', 'x']);
  const blocked = calc({ S: [['=FILTER(B1:B2,B1:B2<>"")', 'p'], ['data', 'q']] }).S;
  eq('spill blocked -> #REF!', blocked[0][0], '#REF!');
  const lit = calc({ S: [['={"h";ARRAYFORMULA(IF(B2:B3="","",B2:B3*2))}', ''], ['', '5'], ['', '']] }).S;
  eq('array literal + ARRAYFORMULA', [lit[0][0], lit[1][0], lit[2][0]], ['h', '10', '']);
  const refSpill = calc({ S: [['=SEQUENCE(3)', '=SUM(A1:A3)', '=A3*10']] }).S;
  eq('reads spilled cells', [refSpill[0][1], refSpill[0][2]], ['6', '30']);
  const hs = calc({ S: [['=HSTACK({1;2},{3})']] }).S;
  eq('HSTACK pads #N/A', [hs[0][0], hs[1][1]], ['1', '#N/A']);
  const vs = calc({ S: [['=VSTACK({1,2},{3})']] }).S;
  eq('VSTACK pads #N/A', [vs[1][0], vs[1][1]], ['3', '#N/A']);
  const cc = calc({ S: [['1', '2', '3', '=CHOOSECOLS(A1:C1,-1,1)']] }).S;
  eq('CHOOSECOLS negative', [cc[0][3], cc[0][4]], ['3', '1']);
  eq('CHOOSEROWS last', ev('=CHOOSEROWS({1;2;3},-1)'), '3');
  const tr = calc({ S: [['1', '2', ''], ['=TRANSPOSE(A1:B1)', '', '']] }).S;
  eq('TRANSPOSE', [tr[1][0], tr[2][0]], ['1', '2']);
  const un = calc({ S: [['a', '=UNIQUE(A1:A4)'], ['b'], ['a'], ['c']] }).S;
  eq('UNIQUE', [un[0][1], un[1][1], un[2][1], un[3][1] || ''], ['a', 'b', 'c', '']);
  const mp = calc({ S: [['=MAP({1;2;3},LAMBDA(x,x*x))']] }).S;
  eq('MAP/LAMBDA', [mp[0][0], mp[1][0], mp[2][0]], ['1', '4', '9']);
  eq('LET', ev('=LET(a,2,b,a*3,a+b)'), '8');
  eq('LET array INDEX(,col)', ev('=LET(s,{1,2;3,4},SUM(INDEX(s,,2)))'), '6');
  const shrink = book({ S: [['=FILTER(B1:B3,B1:B3>1)', '1'], ['old', '2'], ['old2', '0']] });
  shrink.tabs.S.spill = [[0, 1, 2]]; // previous spill area: rows 2-3 of column A
  const so = {};
  const sr = FX.recalc(shrink, { now: NOW, spillOut: so }).S;
  eq('stale spill cleared', [sr[0][0], sr[1][0], sr[2][0]], ['2', '', '']);
  eq('spillOut', so.S, []);
}

// ------------------------------------------------------------ cross-tab, cycles, structured refs
{
  const out = calc({ 'Data 1': [['k', 'v'], ['a', '1'], ['b', '2']], Sum: [["=SUMIF('Data 1'!A:A,\"b\",'Data 1'!B:B)"], ["='Data 1'!B3*10"]] }).Sum;
  eq('cross-tab', [out[0][0], out[1][0]], ['2', '20']);
  const cyc = calc({ S: [['=B1+1', '=A1+1']] }).S;
  eq('cycle -> #REF!', cyc[0].includes('#REF!'), true);
  eq('missing sheet', ev("='Nope'!A1"), '#REF!');
  const tb = calc({ T: [['ts', 'x', 'y', 'sum'], ['1', '2', '3', '=Tbl[x]+Tbl[y]'], ['1', '5', '7', '=Tbl[x]+Tbl[y]']] }, null,
    { tables: { Tbl: { tab: 'T', r1: 0, c1: 0, r2: 2, c2: 3, cols: ['ts', 'x', 'y', 'sum'] } } }).T;
  eq('structured refs (this row)', [tb[1][3], tb[2][3]], ['5', '12']);
  eq('structured column SUM', calc({ T: [['x'], ['2'], ['3'], ['=SUM(Tbl[x])']] }, null,
    { tables: { Tbl: { tab: 'T', r1: 0, c1: 0, r2: 2, c2: 0, cols: ['x'] } } }).T[3][0], '5');
}

// ------------------------------------------------------------ QUERY subset
{
  const data = [['cat', 'name', 'amt', 'flag'], ['b', 'p', '10', 'on'], ['a', 'q', '5', 'on'], ['b', 'r', '7', 'off'], ['a', 's', '1', 'on'], ['c', 't', '2', 'on']];
  const rows = data.map((r) => r.concat(['']));
  rows[0][4] = "=QUERY(A2:D6,\"select A,count(B),sum(C) where D = 'on' group by A order by A label count(B) '',sum(C) ''\",0)";
  const q = calc({ S: rows }).S;
  eq('QUERY group/count/sum', [q[0][4], q[0][5], q[0][6], q[1][4], q[1][6], q[2][4]], ['a', '2', '6', 'b', '10', 'c']);
  const rows2 = data.map((r) => r.concat(['']));
  rows2[0][4] = "=QUERY(A1:D6,\"select B,C where C > 4 order by C desc\",1)";
  const q2 = calc({ S: rows2 }).S;
  eq('QUERY headers + where + order', [q2[0][4], q2[1][4], q2[1][5], q2[3][4]], ['name', 'p', '10', 'q']);
  const rows3 = data.map((r) => r.concat(['']));
  rows3[0][4] = '=IFERROR(QUERY(A2:D6,"select A where C > 100",0),"none")';
  eq('QUERY empty -> IFERROR', calc({ S: rows3 }).S[0][4], 'none');
}

// ------------------------------------------------------------ formatting
{
  const F = FX.fmtNum;
  eq('general int', F(1234567, 'General'), '1234567');
  eq('general frac', F(1 / 3), '0.3333333333');
  eq('general 10 sig', F(100 / 3), '33.33333333');
  eq('general float noise', F(0.1 + 0.2), '0.3');
  eq('general big', F(1e16), '1E+16');
  eq('#,##0', F(-1234.5, '#,##0'), '-1,235');
  eq('#,##0.00', F(1234.5, '#,##0.00'), '1,234.50');
  eq('0.0%', F(0.8564, '0.0%'), '85.6%');
  eq('0%', F(0.5, '0%'), '50%');
  eq('yen', F(-3725451, '¥#,##0'), '-¥3,725,451');
  eq('currency bracket', F(1500, '[$¥-411]#,##0'), '¥1,500');
  eq('zero section', F(0, '#,##0;-#,##0;""'), '');
  eq('neg section', F(-5, '#,##0;(#,##0)'), '(5)');
  eq('affix', F(3, '0"件"'), '3件');
  eq('date', F(46360, 'yyyy/mm/dd'), '2026/12/04');
  eq('date m/d', F(46360, 'm/d'), '12/4');
  eq('date jp', F(46360, 'yyyy"年"m"月"d"日"'), '2026年12月4日');
  eq('datetime trunc secs', F(46342.518921759256, 'yyyy/mm/dd h:mm:ss'), '2026/11/16 12:27:15');
  eq('minutes vs months', F(46360 + 0.5 + 5 / 1440, 'mm/dd hh:mm'), '12/04 12:05');
  eq('am/pm', F(0.75, 'h:mm AM/PM'), '6:00 PM');
  eq('formatValue bool/err/null', [FX.formatValue(true), FX.formatValue(null), FX.formatValue(new FX.FxErr('#N/A'))], ['TRUE', '', '#N/A']);
  // format inference from display strings
  const spec = { f: [{ c: 0, r1: 1, r2: 4, tpl: '=1' }, { c: 1, r1: 1, r2: 3, tpl: '=1' }] };
  const gt = [['h', 'h'], ['1,234', '2026/12/04'], ['12', '2026/1/5'], ['', '2026/2/6'], ['5,000', '']];
  const fm = FX.inferFormats(gt, spec, { year: 2026 });
  eq('infer #,##0 column', fm.c[0], '#,##0');
  eq('infer date padding', fm.c[1], 'yyyy/m/d');
  eq('infer override', fm.x['1,1'], 'yyyy/mm/dd');
  // value-aware learning: zero-hidden column and affixed number
  const lb = book({ S: [['x', ''], ['=COUNTIF(A1:A1,"y")', '=COUNTIF(A1:A1,"x")']] });
  const learned = FX.learnFormats(lb, { S: [['x', ''], ['', '1件']] }, { now: NOW });
  eq('learn zero-hide', learned.S.c[0], 'General;-General;""');
  eq('learn affix', learned.S.c[1], '0"件"');
  eq('learned display', FX.recalc(lb, { now: NOW }).S[1], ['', '1件']);
}

// ------------------------------------------------------------ extract / expand round trip
{
  const formulas = [
    ['=A2+B2', '=SUM($A$2:A2)', "='Sheet 2026-12'!C2&\"A1 text\"", '=COUNTIFS(\'x\'\'s\'!$B:$B,$A2,Data!C$1:C2,"<>")'],
    ['=A3+B3', '=SUM($A$2:A3)', "='Sheet 2026-12'!C3&\"A1 text\"", '=COUNTIFS(\'x\'\'s\'!$B:$B,$A3,Data!C$1:C3,"<>")'],
    ['=A4+B4', '=SUM($A$2:A4)', '=LOG10(A4)+ATAN2(1,2)', '=Tbl[col A1]+Tbl[[#This Row],[x]]'],
    ['=1.5E+3+A5', '=IF(A5="","",ROW()-1)', '={1,2;3,4}', '=A2:A'],
  ];
  const grid = [[null]].concat(formulas.map((r) => r.map((f) => ({ formulaValue: f }))));
  grid.push([{ stringValue: 'x' }, { numberValue: 3 }]);
  const spec = FX.extract(grid);
  const m = FX.expand(spec);
  let ok = 0, n = 0;
  grid.forEach((row, r) => row.forEach((v, c) => { if (v && v.formulaValue) { n++; if (m.get(r + ',' + c) === v.formulaValue) ok++; } }));
  eq('round trip exact', ok + '/' + n, n + '/' + n);
  eq('fill-down compressed', spec.f.filter((e) => e.c === 0).map((e) => [e.r1, e.r2]), [[1, 3], [4, 4]]);
  eq('col B compressed', spec.f.filter((e) => e.c === 1).length, 2);
  eq('no extra keys', m.size, n);
  eq('template parse', FX.parse(spec.f[0].tpl).t, 'op');
}

console.log(fail ? `${fail} FAILED, ${pass} passed` : `ALL PASS (${pass} tests)`);
process.exitCode = fail ? 1 : 0;
