// ローカル確認用サーバー：静的ファイル + /api/weather（Vercel と同じ handler を呼ぶ）
// 使い方: npm run dev  → http://localhost:3000/
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import handler from "../api/weather.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json" };
const CSP = JSON.parse(await readFile(join(root, "vercel.json"), "utf8")).headers[0].headers;

export function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/api/weather") return handler(req, res);
    let path = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, "");
    if (path === "" || path.endsWith("/")) path += "index.html";
    if (path.startsWith("..") || /(^|[/\\])(api|scripts|tests|node_modules)([/\\]|$)/.test(path)) { res.statusCode = 404; return res.end("not found"); }
    try {
      const body = await readFile(join(root, path));
      res.setHeader("Content-Type", TYPES[extname(path)] || "application/octet-stream");
      for (const h of CSP) res.setHeader(h.key, h.value);
      res.end(body);
    } catch {
      res.statusCode = 404; res.end("not found");
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  createServer().listen(port, () => console.log(`http://localhost:${port}/`));
}
