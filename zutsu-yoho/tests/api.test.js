import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import handler, { parseCoords, slimForecast, cacheSeconds } from "../api/weather.js";

const fixture = JSON.parse(await readFile(new URL("./fixtures/met-tokyo.json", import.meta.url), "utf8"));
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function call(url, { method = "GET", host = "zutsu.example" } = {}) {
  return new Promise((resolve) => {
    const headers = {};
    const res = {
      statusCode: 200,
      setHeader: (k, v) => { headers[k.toLowerCase()] = v; },
      end: (body) => resolve({ status: res.statusCode, headers, body: JSON.parse(body) }),
    };
    handler({ method, url, headers: { host } }, res);
  });
}

test("座標は小数2桁に丸め、範囲外や欠けは拒否", () => {
  assert.deepEqual(parseCoords(new URLSearchParams("lat=35.681236&lon=139.767125")), { lat: 35.68, lon: 139.77 });
  assert.equal(parseCoords(new URLSearchParams("lat=95&lon=0")), null);
  assert.equal(parseCoords(new URLSearchParams("lat=abc&lon=1")), null);
  assert.equal(parseCoords(new URLSearchParams("lat=35")), null);
  assert.equal(parseCoords(new URLSearchParams("lat=&lon=")), null);
});

test("実際のMET Norwayの応答（保存したもの）から48時間分の1時間値を取り出す", () => {
  const s = slimForecast(fixture);
  assert.equal(s.points.length, 48);
  const p = s.points[0];
  assert.equal(typeof p.p, "number");
  assert.equal(typeof p.temp, "number");
  assert.equal(typeof p.rh, "number");
  assert.ok(p.p > 950 && p.p < 1060);
  for (let i = 1; i < 48; i++) assert.equal(Date.parse(s.points[i].t) - Date.parse(s.points[i - 1].t), 3600e3);
});

test("想定外の形なら例外", () => {
  assert.throws(() => slimForecast({}));
});

test("キャッシュ時間はExpiresに合わせ、10分〜60分に収める", () => {
  const now = Date.parse("2026-11-30T06:00:00Z");
  assert.equal(cacheSeconds("Mon, 30 Nov 2026 06:30:00 GMT", now), 1800);
  assert.equal(cacheSeconds("Mon, 30 Nov 2026 06:01:00 GMT", now), 600);
  assert.equal(cacheSeconds("Mon, 30 Nov 2026 09:00:00 GMT", now), 3600);
  assert.equal(cacheSeconds(null, now), 600);
});

test("正常系：丸めた座標とアプリ名入りUser-AgentでMETに問い合わせる", async () => {
  let seen;
  globalThis.fetch = async (url, opts) => {
    seen = { url, ua: opts.headers["User-Agent"] };
    return new Response(JSON.stringify(fixture), { status: 200, headers: { expires: new Date(Date.now() + 1800e3).toUTCString() } });
  };
  const r = await call("/api/weather?lat=34.693738&lon=135.502165");
  assert.equal(r.status, 200);
  assert.match(seen.url, /lat=34\.69&lon=135\.5$/);
  assert.equal(seen.ua, "zutsu-yoho/1.0 (+https://zutsu.example/)");
  assert.equal(r.body.points.length, 48);
  assert.match(r.headers["cache-control"], /s-maxage=1[78]\d\d/);
});

test("入力が不正なら400、GET以外は405（METには問い合わせない）", async () => {
  let called = false;
  globalThis.fetch = async () => { called = true; };
  assert.equal((await call("/api/weather?lat=x&lon=1")).status, 400);
  assert.equal((await call("/api/weather?lat=1&lon=1", { method: "POST" })).status, 405);
  assert.equal(called, false);
});

test("METがエラーなら502・通信失敗なら504。どちらもキャッシュさせない", async () => {
  globalThis.fetch = async () => new Response("busy", { status: 503 });
  const a = await call("/api/weather?lat=35&lon=139");
  assert.equal(a.status, 502);
  assert.equal(a.headers["cache-control"], "no-store");
  globalThis.fetch = async () => { throw new Error("network down"); };
  const b = await call("/api/weather?lat=35&lon=139");
  assert.equal(b.status, 504);
  assert.equal(b.headers["cache-control"], "no-store");
});
