import crypto from "node:crypto";

export function sendJson(res, statusCode, payload) {
  if (typeof res.status === "function" && typeof res.json === "function") {
    return res.status(statusCode).json(payload);
  }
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

export function verifyAdminAuth(req) {
  const adminParol = process.env.ADMIN_PAROL;
  if (!adminParol) {
    return { ok: false, missingEnv: true };
  }

  const authHeader = req.headers?.authorization || "";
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

export function requireAdmin(req, res, isApi = true) {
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

export function readJsonBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === "string") {
      return Promise.resolve(JSON.parse(req.body));
    }
    if (typeof req.body === "object" && req.body !== null) {
      return Promise.resolve(req.body);
    }
  }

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

export function buildCsv(rows) {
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
