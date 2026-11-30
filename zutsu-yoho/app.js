import {
  PREFECTURES, roundCoord, nearestPrefecture, analyseWeather, weatherInputFromForecast,
  computeRisk, LEVELS, diaryStats, localDateKey,
} from "./model.js";

const $ = (id) => document.getElementById(id);
const form = $("form");
const NS = "http://www.w3.org/2000/svg";
const svgEl = (tag, attrs = {}) => {
  const el = document.createElementNS(NS, tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  return el;
};

// ---------- ブラウザ内の保存（失敗しても動くように） ----------
const KEYS = { profile: "zutsu-yoho:profile", loc: "zutsu-yoho:location", diary: "zutsu-yoho:diary" };
const load = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 保存できない環境でも続行 */ } };
const remove = (k) => { try { localStorage.removeItem(k); } catch { /* noop */ } };

// ---------- 日付 ----------
function renderDate() {
  const d = new Date();
  $("today").textContent = new Intl.DateTimeFormat("ja-JP", { month: "long", day: "numeric", weekday: "short" }).format(d) + " の予報";
}

// ---------- メーター ----------
const CX = 120, CY = 120, R = 86;
const pt = (v, r) => { const a = Math.PI * (1 - v); return [CX + r * Math.cos(a), CY - r * Math.sin(a)]; };
function drawGauge() {
  const g = $("bands");
  LEVELS.forEach((lv, i) => {
    const [x1, y1] = pt(i / 4 + 0.006, R), [x2, y2] = pt((i + 1) / 4 - 0.006, R);
    g.appendChild(svgEl("path", { d: `M${x1} ${y1} A${R} ${R} 0 0 1 ${x2} ${y2}`, fill: "none", stroke: `var(--r${i})`, "stroke-width": 16 }));
    const [tx, ty] = pt((i + 0.5) / 4, R + 23);
    const t = svgEl("text", { x: tx, y: ty + 3, "text-anchor": "middle", class: "band-label" });
    t.textContent = lv.label;
    g.appendChild(t);
  });
}

// ---------- 場所 ----------
function fillPrefectures() {
  const sel = $("pref");
  const ph = document.createElement("option");
  ph.value = ""; ph.textContent = "都道府県を選ぶ";
  sel.appendChild(ph);
  PREFECTURES.forEach(([name], i) => {
    const o = document.createElement("option");
    o.value = String(i); o.textContent = name;
    sel.appendChild(o);
  });
}

let location_ = load(KEYS.loc, null) || { type: "pref", index: 12 }; // 初回は東京都
function coordsOf(loc) {
  if (loc.type === "geo") return { lat: loc.lat, lon: loc.lon };
  const [, lat, lon] = PREFECTURES[loc.index] || PREFECTURES[12];
  return { lat, lon };
}
function renderLocation() {
  if (location_.type === "geo") {
    const near = nearestPrefecture(location_.lat, location_.lon);
    $("locName").textContent = near && near.km < 250 ? `現在地（${near.name}）` : "現在地";
    $("locSub").textContent = "現在地付近（約1km単位）の予報";
    $("pref").value = "";
  } else {
    $("locName").textContent = PREFECTURES[location_.index][0];
    $("locSub").textContent = "都道府県庁所在地の予報";
    $("pref").value = String(location_.index);
  }
}
function setLocation(loc) {
  location_ = loc;
  save(KEYS.loc, loc);
  renderLocation();
  loadWeather();
}

function useGeolocation() {
  const msg = $("locMsg");
  if (!("geolocation" in navigator)) { msg.textContent = "この端末では現在地を使えません。都道府県を選んでください。"; return; }
  const btn = $("geoBtn");
  btn.disabled = true; msg.textContent = "現在地を確認しています…";
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      btn.disabled = false; msg.textContent = "";
      setLocation({ type: "geo", lat: roundCoord(pos.coords.latitude), lon: roundCoord(pos.coords.longitude) });
    },
    (err) => {
      btn.disabled = false;
      msg.textContent = err.code === err.PERMISSION_DENIED
        ? "位置情報の利用が許可されていません。都道府県を選ぶか、ブラウザの設定で許可してください。"
        : "現在地を確認できませんでした。都道府県を選んでください。";
    },
    { enableHighAccuracy: false, timeout: 15000, maximumAge: 30 * 60 * 1000 },
  );
}

// ---------- 天気 ----------
let forecast = null;   // APIの points
let weatherInput = null;
let fetchedAt = 0;
let loadSeq = 0;

async function loadWeather() {
  const seq = ++loadSeq;
  $("loadingBox").hidden = false;
  const { lat, lon } = coordsOf(location_);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(`/api/weather?lat=${lat}&lon=${lon}`, { signal: ctrl.signal });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
    if (seq !== loadSeq) return;
    forecast = body.points;
    fetchedAt = Date.now();
    applyForecast();
  } catch (e) {
    if (seq !== loadSeq) return;
    forecast = null;
    showManual(e.name === "AbortError" ? "天気予報の読み込みに時間がかかっています。" : "天気予報を取得できませんでした。");
  } finally {
    clearTimeout(timer);
    if (seq === loadSeq) $("loadingBox").hidden = true;
  }
}

function applyForecast() {
  const w = forecast && analyseWeather(forecast, Date.now());
  if (!w) { showManual("この場所の予報データが足りませんでした。"); return; }
  weatherInput = weatherInputFromForecast(w);
  $("autoBox").hidden = false;
  $("manualBox").hidden = true;
  $("mDrop").textContent = `${w.drop.toFixed(1)} hPa`;
  $("mTemp").textContent = `${w.tempSwing.toFixed(1)} ℃`;
  $("mHum").textContent = `${w.humidity} %`;
  const hm = (iso) => {
    const d = new Date(iso), n = new Date();
    const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(n.getFullYear(), n.getMonth(), n.getDate())) / 86400e3);
    const day = diff === 0 ? "今日" : diff === 1 ? "明日" : `${d.getMonth() + 1}/${d.getDate()}`;
    return `${day}${d.getHours()}時`;
  };
  $("dropWhen").textContent = w.drop >= 3 && w.dropFrom && w.dropTo
    ? `${hm(w.dropFrom)}から${hm(w.dropTo)}にかけて気圧が下がる予報です。`
    : w.rise >= 6 ? "気圧が大きく上がる予報です。" : "気圧は大きくは変わらない予報です。";
  drawChart(forecast);
  update();
}

function showManual(message) {
  weatherInput = null;
  $("autoBox").hidden = true;
  $("manualBox").hidden = false;
  $("manualMsg").textContent = message;
  update();
}

function drawChart(points) {
  const s = points.filter((p) => typeof p.p === "number");
  if (s.length < 2) { $("chart").replaceChildren(); return; }
  const W = 460, H = 162, L = 40, Rm = 10, T = 24, B = 26;
  const t0 = Date.parse(s[0].t), t1 = Date.parse(s[s.length - 1].t);
  const ps = s.map((d) => d.p);
  const mn = Math.floor(Math.min(...ps) - 1), mx = Math.ceil(Math.max(...ps) + 1);
  const x = (ms) => L + ((ms - t0) / (t1 - t0)) * (W - L - Rm);
  const y = (p) => T + (1 - (p - mn) / (mx - mn)) * (H - T - B);
  const now = Date.now();
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "これから48時間の気圧の予報グラフ" });

  const ws = Math.max(t0, now), we = Math.min(t1, now + 24 * 3600e3);
  if (we > ws) svg.appendChild(svgEl("rect", { x: x(ws), y: T, width: x(we) - x(ws), height: H - T - B, class: "win" }));
  [mn, (mn + mx) / 2, mx].forEach((v) => {
    svg.appendChild(svgEl("line", { x1: L, x2: W - Rm, y1: y(v), y2: y(v), class: "grid-line" }));
    const t = svgEl("text", { x: L - 6, y: y(v) + 3.5, "text-anchor": "end", class: "axis" });
    t.textContent = Math.round(v);
    svg.appendChild(t);
  });
  const unit = svgEl("text", { x: L - 6, y: T - 5, "text-anchor": "end", class: "axis" });
  unit.textContent = "hPa";
  svg.appendChild(unit);
  s.forEach((d) => {
    const dt = new Date(d.t);
    if (dt.getMinutes() === 0 && dt.getHours() % 6 === 0) {
      const t = svgEl("text", { x: x(dt.getTime()), y: H - 8, "text-anchor": "middle", class: "axis" });
      t.textContent = dt.getHours() === 0 ? `${dt.getMonth() + 1}/${dt.getDate()}` : `${dt.getHours()}時`;
      svg.appendChild(t);
    }
  });
  const line = s.map((d, i) => `${i ? "L" : "M"}${x(Date.parse(d.t)).toFixed(1)} ${y(d.p).toFixed(1)}`).join("");
  svg.appendChild(svgEl("path", { d: `${line}L${x(t1)} ${H - B}L${x(t0)} ${H - B}Z`, class: "area" }));
  svg.appendChild(svgEl("path", { d: line, class: "line" }));
  if (now >= t0 && now <= t1) {
    svg.appendChild(svgEl("line", { x1: x(now), x2: x(now), y1: T - 4, y2: H - B, class: "now" }));
    const t = svgEl("text", { x: x(now) + 4, y: T - 5, class: "now-label" });
    t.textContent = "いま";
    svg.appendChild(t);
  }
  $("chart").replaceChildren(svg);
}

// ---------- 入力 → 判定 ----------
function readInput() {
  const fd = new FormData(form);
  return {
    weather: weatherInput || { pressure: fd.get("pressure") || "flat", tempGap: !!fd.get("tempGap"), humid: !!fd.get("humid") },
    sleep: Number(fd.get("sleep")),
    stress: Number(fd.get("stress")),
    caffeine: fd.get("caffeine"),
    alcohol: !!fd.get("alcohol"), meal: !!fd.get("meal"), water: !!fd.get("water"),
    screen: !!fd.get("screen"), period: !!fd.get("period"), neck: !!fd.get("neck"),
    freq: Math.min(30, Math.max(0, Math.round(Number(fd.get("freq")) || 0))),
    sens: fd.get("sens") || "mid",
  };
}

let lastResult = null;
function update() {
  const input = readInput();
  save(KEYS.profile, { freq: input.freq, sens: input.sens });
  $("sleepOut").textContent = `${input.sleep}時間`;
  const r = computeRisk(input);
  lastResult = r;

  $("needle").style.transform = `rotate(${r.gauge * 180}deg)`;
  const lv = $("level");
  lv.textContent = r.level.label;
  lv.dataset.level = String(r.levelIndex);
  $("gauge").setAttribute("aria-label", `頭痛の起きやすさ：${r.level.label}`);
  $("summary").textContent = r.summary;

  const ul = $("factors");
  ul.replaceChildren();
  $("noFactors").hidden = r.factors.length > 0;
  for (const f of r.factors) {
    const li = document.createElement("li");
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = f.label;
    if (f.detail) { const s = document.createElement("span"); s.textContent = f.detail; name.appendChild(s); }
    const st = document.createElement("div");
    st.className = "strength";
    st.setAttribute("aria-label", `影響 ${["", "小", "中", "大"][f.strength]}`);
    for (let i = 1; i <= 3; i++) { const dot = document.createElement("i"); if (i <= f.strength) dot.className = "on"; st.appendChild(dot); }
    li.append(name, st);
    ul.appendChild(li);
  }
  const tips = $("tips");
  tips.replaceChildren(...r.tips.map((t) => { const li = document.createElement("li"); li.textContent = t; return li; }));
}

// ---------- 記録 ----------
let diary = load(KEYS.diary, {});
function renderDiary() {
  const today = new Date();
  const key = localDateKey(today);
  const todays = diary[key];
  $("had-yes").checked = todays?.had === true;
  $("had-no").checked = todays?.had === false;

  const st = diaryStats(diary, today);
  const ol = $("days");
  ol.replaceChildren(...st.last14.map((d) => {
    const li = document.createElement("li");
    if (d.key === key) li.className = "today";
    const dot = document.createElement("i");
    dot.className = "dot" + (d.entry ? (d.entry.had ? " yes" : " no") : "");
    const label = document.createElement("span");
    label.textContent = d.day;
    li.title = `${d.key}：${d.entry ? (d.entry.had ? "頭痛あり" : "なし") : "未記録"}`;
    li.append(dot, label);
    return li;
  }));

  const stat = $("diaryStat");
  if (st.n === 0) {
    stat.textContent = "まだ記録がありません。夜に「あった／なかった」を選ぶだけで記録できます。";
    $("applyRow").hidden = true;
  } else {
    const parts = [`直近60日で${st.n}日記録、そのうち頭痛は${st.had}日。`];
    if (st.n >= 14) parts.push(`月にするとおよそ${st.perMonth}日のペースです。`);
    if (st.warn.n >= 3 && st.calm.n >= 3) {
      parts.push(`「注意」以上の日は${st.warn.n}日中${st.warn.had}日、「やや注意」以下の日は${st.calm.n}日中${st.calm.had}日に頭痛がありました。`);
    }
    stat.textContent = parts.join("");
    $("applyRow").hidden = !(st.n >= 14 && st.perMonth !== Number($("freq").value));
    $("applyFreq").textContent = `記録の「月${st.perMonth}日」を出発点に使う`;
    $("applyFreq").dataset.value = String(st.perMonth);
  }
  $("clearDiary").hidden = st.n === 0;
}
function recordToday(had) {
  const key = localDateKey(new Date());
  diary[key] = { had, level: lastResult ? lastResult.levelIndex : 0 };
  save(KEYS.diary, diary);
  renderDiary();
}

// ---------- 起動 ----------
function restoreProfile() {
  const p = load(KEYS.profile, {});
  if (Number.isFinite(p.freq)) $("freq").value = p.freq;
  if (p.sens && $("sens-" + p.sens)) $("sens-" + p.sens).checked = true;
}

function bind() {
  form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("input", (e) => {
    if (e.target.name === "had" || e.target.id === "pref") return;
    update();
    if (e.target.id === "freq") renderDiary();
  });
  form.addEventListener("change", (e) => {
    if (e.target.name === "had") recordToday(e.target.value === "yes");
  });
  $("pref").addEventListener("change", (e) => {
    if (e.target.value !== "") setLocation({ type: "pref", index: Number(e.target.value) });
  });
  $("geoBtn").addEventListener("click", useGeolocation);
  $("retryBtn").addEventListener("click", loadWeather);
  $("applyFreq").addEventListener("click", (e) => {
    $("freq").value = e.currentTarget.dataset.value;
    update(); renderDiary();
  });
  $("clearDiary").addEventListener("click", () => { $("clearConfirm").hidden = false; $("clearYes").focus(); });
  $("clearNo").addEventListener("click", () => { $("clearConfirm").hidden = true; });
  $("clearYes").addEventListener("click", () => {
    diary = {}; remove(KEYS.diary);
    $("clearConfirm").hidden = true;
    renderDiary();
  });
  // 開いたままにしていても、30分ごと・日付が変わったら予報を更新する
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    renderDate(); renderDiary();
    if (Date.now() - fetchedAt > 30 * 60 * 1000) loadWeather();
    else if (forecast) applyForecast();
  });
}

renderDate();
drawGauge();
fillPrefectures();
restoreProfile();
renderLocation();
bind();
update();
renderDiary();
loadWeather();
