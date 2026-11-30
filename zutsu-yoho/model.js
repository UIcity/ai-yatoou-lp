// 頭痛予報 — 計算ロジック（ブラウザとテストの両方から読み込む純粋関数のみ）
//
// 考え方：ふだんの頭痛日数（月に何日）を出発点の起きやすさとし、
// 今日そろっている引き金ごとに「起きやすさの倍率」を掛け合わせる。
// 倍率は一般的に知られた傾向にもとづく目安で、臨床的に検証した値ではない。
// そのため画面には％を出さず、4段階のレベルだけを表示する。

export const PREFECTURES = [
  ["北海道", 43.06, 141.35], ["青森県", 40.82, 140.74], ["岩手県", 39.70, 141.15], ["宮城県", 38.27, 140.87],
  ["秋田県", 39.72, 140.10], ["山形県", 38.24, 140.36], ["福島県", 37.75, 140.47], ["茨城県", 36.34, 140.45],
  ["栃木県", 36.57, 139.88], ["群馬県", 36.39, 139.06], ["埼玉県", 35.86, 139.65], ["千葉県", 35.61, 140.12],
  ["東京都", 35.69, 139.69], ["神奈川県", 35.45, 139.64], ["新潟県", 37.90, 139.02], ["富山県", 36.70, 137.21],
  ["石川県", 36.59, 136.63], ["福井県", 36.07, 136.22], ["山梨県", 35.66, 138.57], ["長野県", 36.65, 138.18],
  ["岐阜県", 35.39, 136.72], ["静岡県", 34.98, 138.38], ["愛知県", 35.18, 136.91], ["三重県", 34.73, 136.51],
  ["滋賀県", 35.00, 135.87], ["京都府", 35.02, 135.76], ["大阪府", 34.69, 135.52], ["兵庫県", 34.69, 135.18],
  ["奈良県", 34.69, 135.83], ["和歌山県", 34.23, 135.17], ["鳥取県", 35.50, 134.24], ["島根県", 35.47, 133.05],
  ["岡山県", 34.66, 133.93], ["広島県", 34.40, 132.46], ["山口県", 34.19, 131.47], ["徳島県", 34.07, 134.56],
  ["香川県", 34.34, 134.04], ["愛媛県", 33.84, 132.77], ["高知県", 33.56, 133.53], ["福岡県", 33.61, 130.42],
  ["佐賀県", 33.25, 130.30], ["長崎県", 32.74, 129.87], ["熊本県", 32.79, 130.74], ["大分県", 33.24, 131.61],
  ["宮崎県", 31.91, 131.42], ["鹿児島県", 31.56, 130.56], ["沖縄県", 26.21, 127.68],
];

/** 位置情報は約1km単位に丸めてから使う・送る */
export const roundCoord = (v) => Math.round(v * 100) / 100;

function distanceKm(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

/** 現在地から一番近い都道府県庁所在地。表示名に使うだけで、外部には送らない */
export function nearestPrefecture(lat, lon) {
  let best = null;
  for (const [name, plat, plon] of PREFECTURES) {
    const km = distanceKm(lat, lon, plat, plon);
    if (!best || km < best.km) best = { name, km };
  }
  return best;
}

/**
 * これから24時間の天気の特徴をまとめる
 * @param {{t:string,p:number|null,temp:number|null,rh:number|null,rain:number|null}[]} points 1時間ごと
 * @param {number} nowMs
 */
export function analyseWeather(points, nowMs) {
  const win = points.filter((pt) => {
    const t = Date.parse(pt.t);
    return t >= nowMs - 3600e3 && t <= nowMs + 24 * 3600e3;
  });
  const ps = win.filter((pt) => typeof pt.p === "number");
  if (ps.length < 12) return null;

  let peak = -Infinity, peakAt = null, low = Infinity;
  let drop = 0, dropFrom = null, dropTo = null, rise = 0;
  for (const pt of ps) {
    if (pt.p > peak) { peak = pt.p; peakAt = pt.t; }
    if (peak - pt.p > drop) { drop = peak - pt.p; dropFrom = peakAt; dropTo = pt.t; }
    low = Math.min(low, pt.p);
    rise = Math.max(rise, pt.p - low);
  }
  const temps = win.map((pt) => pt.temp).filter((v) => typeof v === "number");
  const rhs = win.map((pt) => pt.rh).filter((v) => typeof v === "number");
  const rains = win.map((pt) => pt.rain).filter((v) => typeof v === "number");
  return {
    drop: round1(drop), dropFrom, dropTo, rise: round1(rise),
    tempSwing: temps.length ? round1(Math.max(...temps) - Math.min(...temps)) : 0,
    humidity: rhs.length ? Math.round(rhs.reduce((a, b) => a + b, 0) / rhs.length) : 0,
    rain: round1(rains.reduce((a, b) => a + b, 0)),
  };
}
const round1 = (v) => Math.round(v * 10) / 10;

/** 気圧の動きを5段階に分ける */
export function pressureCategory(w) {
  if (w.drop >= 10) return "big";
  if (w.drop >= 6) return "mid";
  if (w.drop >= 3) return "small";
  if (w.rise >= 6) return "rise";
  return "flat";
}

/** 自動取得した天気を、手入力と同じ形にそろえる */
export function weatherInputFromForecast(w) {
  return {
    pressure: pressureCategory(w),
    tempGap: w.tempSwing >= 12,
    humid: w.humidity >= 80 || w.rain >= 1,
    detail: w,
  };
}

const PRESSURE_OR = { big: 2.2, mid: 1.7, small: 1.3, flat: 1, rise: 1.15 };
const PRESSURE_TXT = { big: "10hPa以上の低下", mid: "6〜10hPaの低下", small: "3〜6hPaの低下", rise: "大きな上昇" };
const SENS_K = { low: 0.5, mid: 1, high: 1.6 };

export const LEVELS = [
  { key: "low", label: "低い", max: 0.2 },
  { key: "some", label: "やや注意", max: 0.35 },
  { key: "mid", label: "注意", max: 0.55 },
  { key: "high", label: "警戒", max: Infinity },
];

export const TIPS = {
  pressure: "気圧が下がる前に、首や耳のまわりを温めておきましょう。無理な予定は詰め込まないのがおすすめです。",
  temp: "羽織りものを1枚持って、寒暖差を小さくしましょう。",
  humid: "部屋の除湿と換気を。湿気でだるさが出やすい日です。",
  sleepShort: "昼休みに15〜20分ほど目を閉じるだけでも違います。",
  sleepLong: "寝すぎも頭痛の引き金になります。明日はいつもの時刻に起きましょう。",
  stress: "1時間に1回、肩と首をゆっくり回す休憩を入れてください。",
  caffeineLess: "毎日飲む人が急に減らすと頭痛が出やすくなります。減らすなら少しずつに。",
  caffeineMore: "カフェインのとりすぎに注意。コーヒー1杯につき水も1杯。",
  alcohol: "水分と、消化のよい食事を早めにとりましょう。",
  meal: "空腹は頭痛の引き金になりやすいので、軽食を手元に。",
  water: "コップ1杯の水を、2時間おきくらいに。",
  screen: "20分ごとに20秒、遠くを見て目を休めましょう。",
  period: "ホルモンが変動する時期です。体を冷やさず、いつもより休息を多めに。",
  neck: "蒸しタオルで首の後ろを温めると、こりがほぐれやすくなります。",
};

/**
 * @param {object} input
 *  weather: {pressure, tempGap, humid, detail?}
 *  sleep (時間), stress 0-3, caffeine usual|less|more,
 *  alcohol, meal, water, screen, period, neck (boolean),
 *  freq 月の頭痛日数 0-30, sens low|mid|high
 */
export function computeRisk(input) {
  const k = SENS_K[input.sens] ?? 1;
  const factors = [];
  let prod = 1;
  const add = (key, label, detail, or, isWeather = false) => {
    const v = isWeather ? Math.pow(or, k) : or;
    prod *= v;
    if (v > 1.005) factors.push({ key, label, detail, or: v, strength: v >= 1.6 ? 3 : v >= 1.3 ? 2 : 1 });
  };

  const w = input.weather || { pressure: "flat" };
  const cat = PRESSURE_OR[w.pressure] ? w.pressure : "flat";
  const d = w.detail;
  const pDetail = d ? `${(cat === "rise" ? d.rise : d.drop).toFixed(1)}hPa` : PRESSURE_TXT[cat] || "";
  add("pressure", cat === "rise" ? "気圧の上昇" : "気圧の低下", pDetail, PRESSURE_OR[cat], true);
  if (w.tempGap) add("temp", "寒暖差", d ? `1日で${d.tempSwing.toFixed(1)}℃の差` : "12℃以上", 1.3, true);
  if (w.humid) add("humid", "雨・湿気", d ? (d.rain >= 1 ? `雨 ${d.rain.toFixed(1)}mm` : `湿度 ${d.humidity}%`) : "", 1.15, true);

  const sleep = Number(input.sleep);
  if (sleep < 5) add("sleepShort", "睡眠不足", `${sleep}時間`, 1.8);
  else if (sleep < 6) add("sleepShort", "睡眠不足", `${sleep}時間`, 1.4);
  else if (sleep >= 9.5) add("sleepLong", "寝すぎ", `${sleep}時間`, 1.35);
  else if (sleep >= 9) add("sleepLong", "寝すぎ", `${sleep}時間`, 1.2);

  const stress = Math.min(3, Math.max(0, Number(input.stress) || 0));
  add("stress", "ストレス・忙しさ", ["", "", "多い", "かなり多い"][stress], [1, 1.1, 1.45, 1.9][stress]);
  if (input.caffeine === "less") add("caffeineLess", "カフェイン切れ", "いつもより少ない", 1.5);
  if (input.caffeine === "more") add("caffeineMore", "カフェインのとりすぎ", "", 1.2);
  if (input.alcohol) add("alcohol", "前夜のお酒", "", 1.4);
  if (input.meal) add("meal", "空腹", "食事を抜く", 1.4);
  if (input.water) add("water", "水分不足", "", 1.3);
  if (input.screen) add("screen", "目の疲れ", "画面8時間以上", 1.25);
  if (input.period) add("period", "生理の前後", "", 1.8);
  if (input.neck) add("neck", "肩・首のこり", "", 1.3);

  const freq = Math.min(30, Math.max(0, Number(input.freq) || 0));
  const p0 = Math.min(0.9, Math.max(0.02, freq / 30));
  const odds = (p0 / (1 - p0)) * prod;
  const p = Math.min(0.97, odds / (1 + odds));

  factors.sort((a, b) => b.or - a.or);
  const levelIndex = LEVELS.findIndex((l) => p < l.max);
  const tips = factors.slice(0, 3).map((f) => TIPS[f.key]).filter(Boolean);
  if (!tips.length) tips.push("水分補給と、いつも通りの食事・睡眠のリズムを保てば十分です。");

  return { score: p, levelIndex, level: LEVELS[levelIndex], gauge: gaugePosition(p), factors, tips, summary: summarize(factors) };
}

/** 4つの帯を同じ幅で描くため、スコアをメーター上の位置（0〜1）に直す */
export function gaugePosition(p) {
  const edges = [0, 0.2, 0.35, 0.55, 0.97];
  for (let i = 0; i < 4; i++) {
    if (p < edges[i + 1] || i === 3) {
      const f = Math.min(1, Math.max(0, (p - edges[i]) / (edges[i + 1] - edges[i])));
      return (i + f) / 4;
    }
  }
  return 1;
}

function summarize(factors) {
  if (!factors.length) return "頭痛が起きやすい条件は、今日は特にそろっていません。";
  const top = factors.slice(0, 2).map((f) => `「${f.label}」`).join("と");
  return `今日は${top}${factors.length > 2 ? "など" : ""}が重なっています。`;
}

// ---- 記録（ブラウザ内だけに保存） ----

export function localDateKey(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * @param {Record<string,{had:boolean, level:number}>} diary 日付キー → 記録
 * @param {Date} today
 */
export function diaryStats(diary, today) {
  const last14 = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    const key = localDateKey(d);
    last14.push({ key, day: d.getDate(), entry: diary[key] || null });
  }
  const from = localDateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 59));
  const recent = Object.entries(diary).filter(([k]) => k >= from).map(([, v]) => v);
  const n = recent.length;
  const had = recent.filter((e) => e.had).length;
  const warn = recent.filter((e) => e.level >= 2);
  const calm = recent.filter((e) => e.level < 2);
  return {
    n, had,
    perMonth: n ? Math.round((had / n) * 30) : null,
    warn: { n: warn.length, had: warn.filter((e) => e.had).length },
    calm: { n: calm.length, had: calm.filter((e) => e.had).length },
    last14,
  };
}
