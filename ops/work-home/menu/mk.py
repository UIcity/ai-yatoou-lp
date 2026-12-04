import json, sys
M = '/tmp/claude-0/s/523256967764/scratchpad/menu/'
src, out = sys.argv[1], sys.argv[2]
s = open(src).read()
E = []
def find_block(s, start, end):
    i = s.index(start); j = s.index(end, i) + len(end); return s[i:j]
# 1 CSS
a = "  .add-hub .ah-line { animation-duration: 3s; }\n}\n"
E.append((a, a + open(M + 'menu.css').read()))
# 2 button
oldbtn = find_block(s, '<button class="g-ic g-apps" id="gApps"', '<span>アプリ</span></button>')
E.append((oldbtn, '<button class="g-ic g-apps" id="gApps" type="button" aria-haspopup="true" aria-expanded="false" aria-label="メニュー(全部の場所)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span>メニュー</span></button>'))
E.append(('<div class="g-appspop" id="gAppsPop" role="dialog" aria-label="アプリ" hidden></div>', '<div class="g-appspop" id="gAppsPop" role="dialog" aria-label="メニュー" hidden></div>'))
# 3 places
E.append(('<div class="g-pins" id="gPins" aria-label="よく使う"></div>', '<div class="g-pins g-places" id="gPlaces" aria-label="仕事の場所"></div>\n    <div class="g-pins" id="gPins" aria-label="よく使う"></div>'))
# 4 nav table
E.append(('  /* ---- parts/36-toppop.js ---- */', open(M + 'nav.js').read() + '  /* ---- parts/36-toppop.js ---- */'))
# 5 draw
olddraw = find_block(s, "    const draw = () => {\n      const vis = new Map(libVisible().map((a) => [a.id, a]));\n      const pins = pinIds()", "'›')) : null].filter(Boolean));\n    };\n")
E.append((olddraw, open(M + 'menu.js').read()))
# 6 hub: 見に行く
E.append(("    const done = it ? () => { hubMark(it); } : null;",
 "    /* 足したあと:入れた所を「見に行く」(2026-12-04 案A) */\n    const where = HUB_WHERE[k];\n    const done = it || where ? () => { if (it) hubMark(it); if (where) hubWent(where); } : null;"))
E.append(("  function hubGo(k, p, it) {",
 "  const HUB_WHERE = { in: ['入金', '#money/in'], pay: ['支払', '#money/pay'], bal: ['残高', '#money/bal'], kyaku: ['お客さま', '#kyaku/people'] };\n"
 "  function hubWent([l, h]) {\n    setTimeout(() => {\n      const t = $('#hToast'); if (!t) return;\n      if (t.hidden) toast(`「${l}」に入れました`);\n      t.querySelectorAll('.ht-go').forEach((n) => n.remove());\n"
 "      t.append(el('button', { type: 'button', class: 'ht-go', onclick: () => { t.hidden = true; go(h.slice(1)); } }, `${l}を見に行く`));\n      t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 6000);\n    }, 60);\n  }\n  function hubGo(k, p, it) {"))
# 7 news
art = {"id": "2026-12-04-menu", "date": "2026-12-04", "kind": "改善", "who": "全員",
 "title": "左上の「メニュー」から、どの場所にも2回で行けます",
 "lead": "これまでは入口が上・下・左・ホームの中に散らばり、お客さまやお金の画面は見つけにくいものでした。今日からは、左上の「メニュー」を押せば全部の場所が並びます。",
 "body": [{"h": "何が変わった?"},
  {"ba": ["入口がばらばら。お客さまとお金の画面には、決まった入口がない", "左上の「メニュー」に、全部の場所が「毎日・お客さま・お金・アプリ・自分と会社」に分かれて並ぶ"]},
  "たとえば「会社の財布」は、メニューを押して「会社の財布」を押すだけです。どの画面にいても2回で行けます。",
  {"h": "使い方"},
  {"steps": ["左上の「メニュー」を押す", "行きたい場所を押す", "いまいる場所は、青い枠で出ます"]},
  {"h": "知っておくこと"},
  {"pt": ["＋で入金・支払・お客さまを足したあとは「見に行く」を押すと、入れた所が開きます", "パソコンは、左の列にもお客さま・お金の場所が出ます", "使えない場所は、メニューに出ません"]}],
 "to": "#home", "go": "ホームを開く"}
E.append(('const NEWS0 = [', 'const NEWS0 = [' + json.dumps(art, ensure_ascii=False, separators=(',', ':')) + ','))
for o, n in E:
    c = s.count(o); assert c == 1, (c, o[:80]); s = s.replace(o, n)
open(out, 'w').write(s)
json.dump([{"old_text": o, "new_text": n} for o, n in E], open(M + 'edits.json', 'w'), ensure_ascii=False)
print('ok', len(E))
