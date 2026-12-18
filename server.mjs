// ==========================================================
//  은솔이의 우리 동네 나들이 — 로컬 미리보기 서버 (Node 내장 모듈만 사용)
//  실행:  node server.mjs        (또는 start_eunsol.bat 더블클릭)
//  옵션:  node server.mjs 8080   /  PORT=8080 node server.mjs  /  --no-open
// ==========================================================
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { exec } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HOST = "127.0.0.1";
const START_PORT = Number(process.argv.find((a) => /^\d+$/.test(a)) || process.env.PORT || 8787);
const AUTO_OPEN = !process.argv.includes("--no-open");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
};

// 밖에서 보면 안 되는 파일은 막아 둬요
const BLOCKED = [/^\/\./, /\/\.[^/]/, /^\/scripts\//, /^\/server\.mjs$/, /\.bat$/i];

function send(res, status, body, type = "text/plain; charset=utf-8") {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
}

const server = http.createServer((req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Method Not Allowed");

  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    return send(res, 400, "Bad Request");
  }
  if (urlPath.endsWith("/")) urlPath += "index.html";
  if (BLOCKED.some((re) => re.test(urlPath))) return send(res, 404, "Not Found");

  const filePath = path.normalize(path.join(ROOT, urlPath));
  if (!filePath.startsWith(ROOT + path.sep) && filePath !== ROOT) return send(res, 403, "Forbidden");

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) return send(res, 404, "Not Found");
    const ext = path.extname(filePath).toLowerCase();
    const isData = ext === ".json" || ext === ".html" || ext === ".js" || ext === ".css";
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": stat.size,
      // 매일 바뀌는 데이터·코드는 항상 새로, 그림은 잠깐 캐시
      "Cache-Control": isData ? "no-store" : "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
});

function openBrowser(url) {
  const cmd =
    process.platform === "win32"
      ? `start "" "${url}"`
      : process.platform === "darwin"
      ? `open "${url}"`
      : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

function listen(port, triesLeft = 10) {
  server.once("error", (err) => {
    if (err.code === "EADDRINUSE" && triesLeft > 0) {
      console.log(`  ⚠ ${port}번 포트가 사용 중이라 ${port + 1}번으로 다시 시도할게요…`);
      listen(port + 1, triesLeft - 1);
    } else {
      console.error("서버를 시작하지 못했어요:", err.message);
      process.exit(1);
    }
  });
  server.listen(port, HOST, () => {
    const url = `http://localhost:${port}/`;
    console.log("");
    console.log("  🎈 은솔이의 우리 동네 나들이 서버가 켜졌어요!");
    console.log(`  👉 ${url}`);
    console.log("  (이 창을 닫으면 서버도 꺼져요. 끄려면 Ctrl + C)");
    console.log("");
    if (AUTO_OPEN) openBrowser(url);
  });
}

listen(START_PORT);
