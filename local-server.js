import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import arizaHandler from "./api/ariza.js";
import adminArizalarHandler from "./api/admin/arizalar.js";
import adminCsvHandler from "./api/admin/csv.js";
import { requireAdmin, sendJson } from "./lib/admin-utils.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) {
    return;
  }
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const eqIndex = line.indexOf("=");
    if (eqIndex === -1) {
      continue;
    }
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(path.join(__dirname, ".env"));

function serveHtmlFile(res, fileName) {
  const filePath = path.join(__dirname, fileName);
  fs.readFile(filePath, "utf8", (err, html) => {
    if (err) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(`${fileName} faylini o'qib bo'lmadi.`);
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(html);
  });
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const urlPath = parsedUrl.pathname;

  try {
    if (urlPath === "/api/ariza") {
      await arizaHandler(req, res);
      return;
    }

    if (req.method === "GET" && (urlPath === "/admin" || urlPath === "/admin.html")) {
      if (!requireAdmin(req, res, false)) {
        return;
      }
      serveHtmlFile(res, "admin.html");
      return;
    }

    if (urlPath === "/api/admin/csv") {
      await adminCsvHandler(req, res);
      return;
    }

    if (urlPath === "/api/admin/arizalar" || /^\/api\/admin\/arizalar\/\d+$/.test(urlPath)) {
      await adminArizalarHandler(req, res);
      return;
    }

    if (urlPath.startsWith("/api/admin")) {
      sendJson(res, 404, { ok: false, error: "API yo'li topilmadi." });
      return;
    }

    if (req.method === "GET" && (urlPath === "/" || urlPath === "/index.html")) {
      serveHtmlFile(res, "index.html");
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Sahifa topilmadi");
  } catch {
    if (!res.headersSent) {
      sendJson(res, 500, { ok: false, error: "Ichki server xatoligi." });
    }
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Server ishga tushdi: http://localhost:${PORT}`);
});
