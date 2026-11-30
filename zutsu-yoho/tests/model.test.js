import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyseWeather, pressureCategory, weatherInputFromForecast, computeRisk, gaugePosition,
  nearestPrefecture, roundCoord, diaryStats, localDateKey, LEVELS,
} from "../model.js";

const base = {
  weather: { pressure: "flat", tempGap: false, humid: false },
  sleep: 7, stress: 0, caffeine: "usual",
  alcohol: false, meal: false, water: false, screen: false, period: false, neck: false,
  freq: 4, sens: "mid",
};

function series(pressures, startMs = Date.UTC(2026, 10, 30, 0)) {
  return pressures.map((p, i) => ({ t: new Date(startMs + i * 3600e3).toISOString(), p, temp: 10, rh: 60, rain: 0 }));
}

test("条件がそろっていなければ、ふだんの頭痛日数どおりの低いレベル", () => {
  const r = computeRisk(base);
  assert.equal(r.factors.length, 0);
  assert.equal(r.level.key, "low");
  assert.ok(Math.abs(r.score - 4 / 30) < 1e-9);
});

test("要因が増えるほどレベルは下がらない（単調）", () => {
  const steps = [
    base,
    { ...base, weather: { pressure: "mid", tempGap: false, humid: false } },
    { ...base, weather: { pressure: "mid", tempGap: true, humid: true }, sleep: 5.5 },
    { ...base, weather: { pressure: "big", tempGap: true, humid: true }, sleep: 4, stress: 3, caffeine: "less" },
  ];
  const scores = steps.map((s) => computeRisk(s).score);
  for (let i = 1; i < scores.length; i++) assert.ok(scores[i] > scores[i - 1], `step ${i}`);
  assert.equal(computeRisk(steps.at(-1)).level.key, "high");
});

test("天気の影響の受けやすさは天気の要因だけを強める", () => {
  const w = { ...base, weather: { pressure: "big", tempGap: false, humid: false } };
  assert.ok(computeRisk({ ...w, sens: "high" }).score > computeRisk(w).score);
  assert.ok(computeRisk({ ...w, sens: "low" }).score < computeRisk(w).score);
  const body = { ...base, sleep: 4 };
  assert.equal(computeRisk({ ...body, sens: "high" }).score, computeRisk(body).score);
});

test("確率は上限0.97を超えず、頭痛日数0でも0にはならない", () => {
  const all = { ...base, weather: { pressure: "big", tempGap: true, humid: true }, sleep: 3, stress: 3, caffeine: "less",
    alcohol: true, meal: true, water: true, screen: true, period: true, neck: true, freq: 30, sens: "high" };
  assert.ok(computeRisk(all).score <= 0.97);
  assert.ok(computeRisk({ ...base, freq: 0 }).score > 0);
});

test("要因は影響の大きい順・対策は最大3つ", () => {
  const r = computeRisk({ ...base, sleep: 4, alcohol: true, screen: true, neck: true });
  assert.equal(r.factors[0].key, "sleepShort");
  for (let i = 1; i < r.factors.length; i++) assert.ok(r.factors[i - 1].or >= r.factors[i].or);
  assert.ok(r.tips.length <= 3);
});

test("メーター位置は0〜1でレベルの帯と一致する", () => {
  for (let p = 0; p <= 0.97; p += 0.01) {
    const g = gaugePosition(p);
    assert.ok(g >= 0 && g <= 1);
    const idx = LEVELS.findIndex((l) => p < l.max);
    assert.equal(Math.min(3, Math.floor(g * 4)), idx, `p=${p.toFixed(2)}`);
  }
});

test("気圧の下がり幅は、ピークからその後の最低値までで測る", () => {
  // 1015 → 1018（上昇）→ 1009（9hPa低下）
  const pts = series([1015, 1016, 1017, 1018, 1016, 1014, 1012, 1010, 1009, 1009, 1010, 1011, 1012, 1012]);
  const w = analyseWeather(pts, Date.parse(pts[0].t));
  assert.equal(w.drop, 9);
  assert.equal(pressureCategory(w), "mid");
  assert.equal(w.dropFrom, pts[3].t);
  assert.equal(w.dropTo, pts[8].t);
});

test("上昇だけなら rise、変化が小さければ flat", () => {
  const up = analyseWeather(series([1005, 1006, 1008, 1010, 1012, 1013, 1013, 1013, 1013, 1013, 1013, 1013]), Date.UTC(2026, 10, 30, 0));
  assert.equal(pressureCategory(up), "rise");
  const flat = analyseWeather(series(Array(14).fill(1013)), Date.UTC(2026, 10, 30, 0));
  assert.equal(pressureCategory(flat), "flat");
});

test("これから24時間より先の変化は数えない", () => {
  const p = [...Array(25).fill(1015), ...Array(10).fill(1000)];
  const w = analyseWeather(series(p), Date.UTC(2026, 10, 30, 0));
  assert.equal(w.drop, 0);
});

test("データが足りなければ null", () => {
  assert.equal(analyseWeather(series([1010, 1011]), Date.UTC(2026, 10, 30, 0)), null);
});

test("雨1mm以上か湿度80%以上で『雨・湿気』、気温の上下12℃以上で『寒暖差』", () => {
  const wi = weatherInputFromForecast({ drop: 1, rise: 0, tempSwing: 13, humidity: 70, rain: 2 });
  assert.deepEqual([wi.pressure, wi.tempGap, wi.humid], ["flat", true, true]);
});

test("現在地の表示用：一番近い都道府県", () => {
  assert.equal(nearestPrefecture(34.70, 135.50).name, "大阪府");
  assert.equal(nearestPrefecture(43.0, 141.3).name, "北海道");
  assert.equal(roundCoord(35.681236), 35.68);
});

test("記録の集計：月ペースと、レベル別の当たり具合", () => {
  const today = new Date(2026, 10, 30);
  const diary = {};
  for (let i = 0; i < 20; i++) {
    const key = localDateKey(new Date(2026, 10, 30 - i));
    diary[key] = { had: i % 4 === 0, level: i % 4 === 0 ? 3 : 0 };
  }
  diary["2026-01-01"] = { had: true, level: 3 }; // 60日より前は数えない
  const s = diaryStats(diary, today);
  assert.equal(s.n, 20);
  assert.equal(s.had, 5);
  assert.equal(s.perMonth, 8);
  assert.deepEqual(s.warn, { n: 5, had: 5 });
  assert.deepEqual(s.calm, { n: 15, had: 0 });
  assert.equal(s.last14.length, 14);
  assert.equal(s.last14.at(-1).key, "2026-11-30");
});

test("月末をまたいでも14日分の日付が正しい", () => {
  const s = diaryStats({}, new Date(2026, 2, 3));
  assert.equal(s.last14[0].key, "2026-02-18");
  assert.equal(s.last14.at(-1).key, "2026-03-03");
});
