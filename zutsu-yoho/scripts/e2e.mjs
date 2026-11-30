// ブラウザでの通し確認（Playwright）
//   npm run e2e            … 天気データ提供元を模擬サーバーに差し替えて確認
//   LIVE=1 npm run e2e     … 本物の MET Norway に問い合わせて確認
//   SHOTS=dir npm run e2e  … スクリーンショットを dir に保存
import http from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
// Playwright はプロジェクトに入れず、グローバルに入っているものを使う（require は NODE_PATH を見る）
const { chromium, devices } = createRequire(import.meta.url)("playwright");

const LIVE = process.env.LIVE === "1";
const SHOTS = process.env.SHOTS;
const fixture = JSON.parse(await readFile(new URL("../tests/fixtures/met-tokyo.json", import.meta.url), "utf8"));

// 模擬 MET：保存した実データの時刻を「いま」からの1時間ごとにずらして返す。fail=1 なら 503
let metMode = "ok";
const metRequests = [];
const met = http.createServer((req, res) => {
  metRequests.push({ url: req.url, ua: req.headers["user-agent"] });
  if (metMode === "fail") { res.statusCode = 503; return res.end("busy"); }
  const start = Math.floor(Date.now() / 3600e3) * 3600e3;
  const body = structuredClone(fixture);
  body.properties.timeseries.forEach((e, i) => { e.time = new Date(start + i * 3600e3).toISOString().replace(".000", ""); });
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Expires", new Date(Date.now() + 1800e3).toUTCString());
  res.end(JSON.stringify(body));
});
if (!LIVE) {
  await new Promise((r) => met.listen(0, r));
  process.env.MET_BASE_URL = `http://127.0.0.1:${met.address().port}/compact`;
}
const { createServer } = await import("./dev-server.mjs");
const app = createServer();
await new Promise((r) => app.listen(0, r));
const BASE = `http://127.0.0.1:${app.address().port}/`;

const browser = await chromium.launch();
const failures = [];
const check = (cond, msg) => { if (!cond) failures.push(msg); console.log(`${cond ? "ok  " : "FAIL"} ${msg}`); };
if (SHOTS) await mkdir(SHOTS, { recursive: true });

async function open(contextOpts = {}) {
  const ctx = await browser.newContext(contextOpts);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => console.error("CSP violation: " + e.violatedDirective + " " + e.blockedURI));
  });
  await page.goto(BASE);
  return { ctx, page, errors };
}
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

// 1. パソコン・ライト：自動取得で判定が出る
{
  const { ctx, page, errors } = await open({ viewport: { width: 1180, height: 900 }, colorScheme: "light" });
  await page.waitForSelector("#autoBox:not([hidden])", { timeout: 15000 });
  check(await page.isHidden("#manualBox"), "天気を自動取得すると手入力欄は隠れる");
  check(/hPa/.test(await page.textContent("#mDrop")), `気圧の下がり幅を表示（${await page.textContent("#mDrop")}）`);
  check((await page.$$("#chart svg path")).length === 2, "気圧グラフを描画");
  check(["低い", "やや注意", "注意", "警戒"].includes((await page.textContent("#level")).trim()), `レベルを表示（${await page.textContent("#level")}）`);
  check(!/%/.test(await page.textContent(".verdict")), "判定に％（確率）を出していない");
  check((await page.textContent("#locName")) === "東京都", "初回は東京都");
  const before = await page.textContent("#level");
  await page.click(`label[for="s3"]`);
  await page.fill("#sleep", "3.5");
  await page.locator("#sleep").dispatchEvent("input");
  await page.click(`label[for="c-less"]`);
  const after = await page.textContent("#level");
  check(after !== before || after === "警戒", `入力でレベルが変わる（${before}→${after}）`);
  if (!LIVE) check(metRequests.at(-1)?.ua?.startsWith("zutsu-yoho/1.0"), "提供元へはアプリ名入りUser-Agentで問い合わせ");
  check(errors.length === 0, `エラーなし ${errors.join(" / ")}`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/desktop-light.png`, fullPage: true });
  await ctx.close();
}

// 2. スマホ・ダーク：横にはみ出さない
{
  const { ctx, page, errors } = await open({ ...devices["iPhone 13"], colorScheme: "dark" });
  await page.waitForSelector("#autoBox:not([hidden])", { timeout: 15000 });
  check(await noOverflow(page), "スマホ幅で横スクロールが出ない");
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check(bg === "rgb(14, 21, 30)", `ダークモードの背景色（${bg}）`);
  check(errors.length === 0, `エラーなし ${errors.join(" / ")}`);
  if (SHOTS) {
    await page.screenshot({ path: `${SHOTS}/phone-dark.png` });
    await page.screenshot({ path: `${SHOTS}/phone-dark-full.png`, fullPage: true });
  }
  await ctx.close();
}

// 3. 現在地（大阪）を許可 → 表示名と問い合わせ座標
{
  const { ctx, page, errors } = await open({
    viewport: { width: 400, height: 860 }, permissions: ["geolocation"],
    geolocation: { latitude: 34.693738, longitude: 135.502165 },
  });
  await page.waitForSelector("#autoBox:not([hidden])", { timeout: 15000 });
  const req = page.waitForRequest((r) => r.url().includes("/api/weather") && r.url().includes("lat=34.69"));
  await page.click("#geoBtn");
  const r = await req;
  check(/lat=34\.69&lon=135\.5$/.test(r.url()), `座標は約1kmに丸めて送る（${r.url().split("?")[1]}）`);
  await page.waitForFunction(() => document.getElementById("locName").textContent.includes("大阪"));
  check((await page.textContent("#locName")) === "現在地（大阪府）", "現在地の表示名");
  await page.reload();
  await page.waitForSelector("#autoBox:not([hidden])", { timeout: 15000 });
  check((await page.textContent("#locName")) === "現在地（大阪府）", "再読み込みしても場所を覚えている");
  await page.selectOption("#pref", { label: "北海道" });
  await page.waitForFunction(() => document.getElementById("locName").textContent === "北海道");
  check(true, "都道府県を選び直せる");
  check(errors.length === 0, `エラーなし ${errors.join(" / ")}`);
  await ctx.close();
}

// 4. 位置情報を拒否 → 案内文
{
  const { ctx, page } = await open({ viewport: { width: 400, height: 860 }, permissions: [] });
  await page.click("#geoBtn");
  await page.waitForFunction(() => document.getElementById("locMsg").textContent.length > 0, null, { timeout: 20000 });
  check(/許可|確認できません/.test(await page.textContent("#locMsg")), `拒否時の案内（${await page.textContent("#locMsg")}）`);
  await ctx.close();
}

// 5. 天気データが取れない → 手入力に切り替わり、手入力で判定できる
if (!LIVE) {
  metMode = "fail";
  const { ctx, page, errors } = await open({ viewport: { width: 400, height: 860 } });
  await page.waitForSelector("#manualBox:not([hidden])", { timeout: 15000 });
  check(true, "取得失敗時は手入力に切り替わる");
  const flat = await page.textContent("#summary");
  await page.click(`label[for="p-big"]`);
  check((await page.textContent("#summary")) !== flat, "手入力の気圧で判定が変わる");
  metMode = "ok";
  await page.click("#retryBtn");
  await page.waitForSelector("#autoBox:not([hidden])", { timeout: 15000 });
  check(true, "「もう一度読み込む」で自動取得に戻る");
  check(errors.filter((e) => !/502|Failed to load/.test(e)).length === 0, `想定外のエラーなし ${errors.join(" / ")}`);
  await ctx.close();
}

// 6. 記録：保存・再読み込み・削除
{
  const { ctx, page } = await open({ viewport: { width: 400, height: 860 } });
  await page.click(`label[for="had-yes"]`);
  check((await page.$$("#days .dot.yes")).length === 1, "「あった」を記録すると今日に印がつく");
  await page.reload();
  check(await page.isChecked("#had-yes"), "再読み込みしても記録が残る");
  await page.click("#clearDiary");
  await page.click("#clearYes");
  check((await page.$$("#days .dot.yes")).length === 0, "確認のうえ記録を削除できる");
  await ctx.close();
}

// 7. 規約・ポリシーのページ
{
  const { ctx, page, errors } = await open({ viewport: { width: 400, height: 860 } });
  for (const p of ["terms.html", "privacy.html"]) {
    const r = await page.goto(BASE + p);
    check(r.status() === 200 && await noOverflow(page), `${p} が表示できる`);
  }
  check(errors.length === 0, `エラーなし ${errors.join(" / ")}`);
  await ctx.close();
}

await browser.close();
app.close(); met.close();
console.log(failures.length ? `\n${failures.length}件失敗` : "\nすべて成功");
process.exit(failures.length ? 1 : 0);
