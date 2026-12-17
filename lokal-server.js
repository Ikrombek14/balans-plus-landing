import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import arizaHandler from "./api/ariza.js";
import {
  ALLOWED_HOLATLAR,
  listArizalar,
  getHolatCounts,
  updateArizaHolat,
  deleteAriza,
} from "./db.js";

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

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a), "utf8");
  const bufB = Buffer.from(String(b), "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyAdminAuth(req) {
  const adminParol = process.env.ADMIN_PAROL;
  if (!adminParol) {
    return { ok: false, missingEnv: true };
  }

  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Basic ")) {
    return { ok: false, missingEnv: false };
  }

  let decoded = "";
  try {
    decoded = Buffer.from(authHeader.slice(6), "base64").toString("utf8");
  } catch {
    return { ok: false, missingEnv: false };
  }

  const colonIndex = decoded.indexOf(":");
  if (colonIndex === -1) {
    return { ok: false, missingEnv: false };
  }

  const username = decoded.slice(0, colonIndex);
  const password = decoded.slice(colonIndex + 1);
  const valid = safeEqual(username, "admin") && safeEqual(password, adminParol);
  return { ok: valid, missingEnv: false };
}

function requireAdmin(req, res, isApi) {
  const auth = verifyAdminAuth(req);
  if (auth.ok) {
    return true;
  }
  if (auth.missingEnv) {
    if (isApi) {
      sendJson(res, 500, { ok: false, error: "Serverda ADMIN_PAROL sozlanmagan." });
    } else {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Serverda ADMIN_PAROL sozlanmagan.");
    }
    return false;
  }

  res.writeHead(401, {
    "WWW-Authenticate": 'Basic realm="Balans Plus Admin", charset="UTF-8"',
    "Content-Type": isApi
      ? "application/json; charset=utf-8"
      : "text/plain; charset=utf-8",
  });
  res.end(
    isApi
      ? JSON.stringify({ ok: false, error: "Ruxsat berilmadi. Login va parol kerak." })
      : "Ruxsat berilmadi."
  );
  return false;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 16 * 1024) {
        reject(new Error("BODY_TOO_LARGE"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8").trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("INVALID_JSON"));
      }
    });
    req.on("error", reject);
  });
}

function escapeCsvCell(value) {
  let str = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsv(rows) {
  const header = ["ID", "Ism", "Telefon", "Xizmat", "Izoh", "Holat", "Yaratilgan"];
  const lines = [header.map(escapeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(
      [
        row.id,
        row.ism,
        row.telefon,
        row.xizmat,
        row.izoh,
        row.holat,
        row.yaratilgan,
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }
  return "\uFEFF" + lines.join("\r\n");
}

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

  if (urlPath === "/api/ariza") {
    try {
      await arizaHandler(req, res);
    } catch {
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, error: "Ichki server xatoligi." });
      }
    }
    return;
  }

  if (req.method === "GET" && (urlPath === "/admin" || urlPath === "/admin.html")) {
    if (!requireAdmin(req, res, false)) {
      return;
    }
    serveHtmlFile(res, "admin.html");
    return;
  }

  if (urlPath.startsWith("/api/admin")) {
    if (!requireAdmin(req, res, true)) {
      return;
    }

    if (req.method === "GET" && urlPath === "/api/admin/arizalar") {
      const q = parsedUrl.searchParams.get("q") || "";
      const holat = parsedUrl.searchParams.get("holat") || "";
      const arizalar = listArizalar({ q, holat });
      const counts = getHolatCounts();
      return sendJson(res, 200, { ok: true, arizalar, counts });
    }

    if (req.method === "GET" && urlPath === "/api/admin/csv") {
      const q = parsedUrl.searchParams.get("q") || "";
      const holat = parsedUrl.searchParams.get("holat") || "";
      const arizalar = listArizalar({ q, holat });
      const csvContent = buildCsv(arizalar);
      res.writeHead(200, {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="arizalar.csv"',
      });
      res.end(csvContent);
      return;
    }

    const idMatch = urlPath.match(/^\/api\/admin\/arizalar\/(\d+)$/);
    if (idMatch) {
      const id = Number(idMatch[1]);

      if (req.method === "PATCH") {
        let body;
        try {
          body = await readJsonBody(req);
        } catch {
          return sendJson(res, 400, { ok: false, error: "Noto'g'ri JSON formati." });
        }

        const holat = typeof body.holat === "string" ? body.holat.trim() : "";
        if (!ALLOWED_HOLATLAR.includes(holat)) {
          return sendJson(res, 400, { ok: false, error: "Noto'g'ri holat qiymati." });
        }

        const updated = updateArizaHolat(id, holat);
        if (!updated) {
          return sendJson(res, 404, { ok: false, error: "Ariza topilmadi." });
        }

        return sendJson(res, 200, { ok: true, counts: getHolatCounts() });
      }

      if (req.method === "DELETE") {
        const deleted = deleteAriza(id);
        if (!deleted) {
          return sendJson(res, 404, { ok: false, error: "Ariza topilmadi." });
        }
        return sendJson(res, 200, { ok: true, counts: getHolatCounts() });
      }
    }

    return sendJson(res, 404, { ok: false, error: "API yo'li topilmadi." });
  }

  if (req.method === "GET" && (urlPath === "/" || urlPath === "/index.html")) {
    serveHtmlFile(res, "index.html");
    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Sahifa topilmadi");
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Server ishga tushdi: http://localhost:${PORT}`);
});
