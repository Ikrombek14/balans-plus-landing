import { createAriza } from "../db.js";

const MAX_BODY_BYTES = 16 * 1024;
const LIMITS = {
  ismMin: 2,
  ismMax: 80,
  telefonMin: 7,
  telefonMax: 25,
  digitsMin: 7,
  digitsMax: 15,
  xizmatMax: 100,
  izohMax: 500,
};

function sendJson(res, statusCode, payload) {
  if (typeof res.status === "function" && typeof res.json === "function") {
    return res.status(statusCode).json(payload);
  }
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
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
      if (size > MAX_BODY_BYTES) {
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

function cleanString(value) {
  return typeof value === "string" ? value.trim() : "";
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { ok: false, error: "Faqat POST so'rovi qo'llab-quvvatlanadi." });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    if (err.message === "BODY_TOO_LARGE") {
      return sendJson(res, 413, { ok: false, error: "So'rov hajmi juda katta." });
    }
    return sendJson(res, 400, { ok: false, error: "Noto'g'ri JSON formati." });
  }

  // Ko'rinmas tuzoq maydon (honeypot)
  const honeypot = cleanString(body.website);
  if (honeypot.length > 0) {
    return sendJson(res, 200, { ok: true, message: "Arizangiz qabul qilindi." });
  }

  const ism = cleanString(body.ism);
  const telefon = cleanString(body.telefon);
  const xizmat = cleanString(body.xizmat);
  const izoh = cleanString(body.izoh);

  if (ism.length < LIMITS.ismMin || ism.length > LIMITS.ismMax) {
    return sendJson(res, 400, {
      ok: false,
      error: `Ism ${LIMITS.ismMin} dan ${LIMITS.ismMax} tagacha belgidan iborat bo'lishi kerak.`,
    });
  }

  const phoneFormatOk = /^[+\d\s()-]+$/.test(telefon);
  const digitsCount = telefon.replace(/\D/g, "").length;
  if (
    !phoneFormatOk ||
    telefon.length < LIMITS.telefonMin ||
    telefon.length > LIMITS.telefonMax ||
    digitsCount < LIMITS.digitsMin ||
    digitsCount > LIMITS.digitsMax
  ) {
    return sendJson(res, 400, {
      ok: false,
      error: "Iltimos, to'g'ri telefon raqamini kiriting.",
    });
  }

  if (!xizmat || xizmat.length > LIMITS.xizmatMax) {
    return sendJson(res, 400, {
      ok: false,
      error: "Iltimos, xizmat turini tanlang.",
    });
  }

  if (izoh.length > LIMITS.izohMax) {
    return sendJson(res, 400, {
      ok: false,
      error: `Izoh ${LIMITS.izohMax} ta belgidan oshmasligi kerak.`,
    });
  }

  let arizaId;
  try {
    arizaId = await createAriza({ ism, telefon, xizmat, izoh });
  } catch (err) {
    console.error("createAriza xatoligi:", err);
    return sendJson(res, 500, {
      ok: false,
      error: "Arizani bazaga saqlashda xatolik yuz berdi.",
    });
  }

  const botToken = process.env.BOT_TOKEN;
  const chatId = process.env.CHAT_ID;
  let telegramSent = false;

  if (botToken && chatId) {
    const messageLines = [
      `Yangi ariza #${arizaId}`,
      "",
      `Ism: ${ism}`,
      `Telefon: ${telefon}`,
      `Xizmat: ${xizmat}`,
      `Izoh: ${izoh || "Kiritilmagan"}`,
    ];

    try {
      const tgResponse = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: messageLines.join("\n"),
        }),
      });
      telegramSent = tgResponse.ok;
    } catch {
      telegramSent = false;
    }
  }

  return sendJson(res, 200, {
    ok: true,
    id: arizaId,
    telegramSent,
    message: "Arizangiz qabul qilindi!",
  });
}
