// GET /api/weather?lat=35.68&lon=139.76
// MET Norway Locationforecast 2.0 を中継し、48時間分の1時間ごとの値だけを返す。
// - 座標は小数2桁（約1km）に丸めてから問い合わせる（MET の規約は4桁まで。丸めるとCDNキャッシュも共有できる）
// - MET の規約どおり、アプリを識別できる User-Agent を付ける
// - MET の Expires に合わせて Vercel のCDNにキャッシュさせ、問い合わせ回数を抑える
// 位置情報はログにも保存しない。

const MET_URL = process.env.MET_BASE_URL || "https://api.met.no/weatherapi/locationforecast/2.0/compact";

export function parseCoords(searchParams) {
  const lat = Number(searchParams.get("lat"));
  const lon = Number(searchParams.get("lon"));
  if (!searchParams.get("lat") || !searchParams.get("lon")) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 };
}

export function slimForecast(json, hours = 48) {
  const ts = json?.properties?.timeseries;
  if (!Array.isArray(ts)) throw new Error("unexpected forecast format");
  const points = ts.slice(0, hours).map((e) => {
    const d = e?.data?.instant?.details || {};
    const num = (v) => (typeof v === "number" ? v : null);
    return {
      t: e.time,
      p: num(d.air_pressure_at_sea_level),
      temp: num(d.air_temperature),
      rh: num(d.relative_humidity),
      rain: num(e?.data?.next_1_hours?.details?.precipitation_amount),
    };
  });
  return { updatedAt: json.properties.meta?.updated_at ?? null, points };
}

export function cacheSeconds(expiresHeader, nowMs = Date.now()) {
  const exp = Date.parse(expiresHeader || "");
  const s = Number.isFinite(exp) ? Math.round((exp - nowMs) / 1000) : 0;
  return Math.min(3600, Math.max(600, s));
}

function send(res, status, body, headers = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(body));
}

export default async function handler(req, res) {
  if (req.method !== "GET") return send(res, 405, { error: "GET only" }, { Allow: "GET" });
  const url = new URL(req.url, "http://localhost");
  const c = parseCoords(url.searchParams);
  if (!c) return send(res, 400, { error: "lat と lon を正しく指定してください" }, { "Cache-Control": "no-store" });

  const host = req.headers?.host || "unknown-host";
  const ua = process.env.MET_USER_AGENT || `zutsu-yoho/1.0 (+https://${host}/)`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(`${MET_URL}?lat=${c.lat}&lon=${c.lon}`, {
      headers: { "User-Agent": ua, Accept: "application/json" },
      signal: ctrl.signal,
    });
    if (!r.ok) return send(res, 502, { error: `天気データ提供元がエラーを返しました（${r.status}）` }, { "Cache-Control": "no-store" });
    const body = slimForecast(await r.json());
    const ttl = cacheSeconds(r.headers.get("expires"));
    return send(res, 200, { ...body, lat: c.lat, lon: c.lon, source: "MET Norway" }, {
      "Cache-Control": `public, max-age=300, s-maxage=${ttl}, stale-while-revalidate=1800`,
    });
  } catch (e) {
    return send(res, 504, { error: "天気データの取得に時間がかかりすぎました" }, { "Cache-Control": "no-store" });
  } finally {
    clearTimeout(timer);
  }
}
