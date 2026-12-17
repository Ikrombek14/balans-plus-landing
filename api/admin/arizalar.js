import {
  ALLOWED_HOLATLAR,
  listArizalar,
  getHolatCounts,
  updateArizaHolat,
  deleteAriza,
} from "../../db.js";
import { requireAdmin, sendJson, readJsonBody } from "../../lib/admin-utils.js";

function extractId(req) {
  if (req.query?.id && /^\d+$/.test(String(req.query.id))) {
    return Number(req.query.id);
  }
  const parsedUrl = new URL(req.url || "/", `http://${req.headers?.host || "localhost"}`);
  const queryId = parsedUrl.searchParams.get("id");
  if (queryId && /^\d+$/.test(queryId)) {
    return Number(queryId);
  }
  const pathMatch = parsedUrl.pathname.match(/^\/api\/admin\/arizalar\/(\d+)$/);
  if (pathMatch) {
    return Number(pathMatch[1]);
  }
  return null;
}

export default async function handler(req, res) {
  if (!requireAdmin(req, res, true)) {
    return;
  }

  if (req.method === "GET") {
    const parsedUrl = new URL(req.url || "/", `http://${req.headers?.host || "localhost"}`);
    const q = req.query?.q ?? parsedUrl.searchParams.get("q") ?? "";
    const holat = req.query?.holat ?? parsedUrl.searchParams.get("holat") ?? "";

    const [arizalar, counts] = await Promise.all([
      listArizalar({ q, holat }),
      getHolatCounts(),
    ]);
    return sendJson(res, 200, { ok: true, arizalar, counts });
  }

  const id = extractId(req);
  if (!id) {
    return sendJson(res, 400, { ok: false, error: "Ariza ID ko'rsatilmagan." });
  }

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

    const updated = await updateArizaHolat(id, holat);
    if (!updated) {
      return sendJson(res, 404, { ok: false, error: "Ariza topilmadi." });
    }

    const counts = await getHolatCounts();
    return sendJson(res, 200, { ok: true, counts });
  }

  if (req.method === "DELETE") {
    const deleted = await deleteAriza(id);
    if (!deleted) {
      return sendJson(res, 404, { ok: false, error: "Ariza topilmadi." });
    }

    const counts = await getHolatCounts();
    return sendJson(res, 200, { ok: true, counts });
  }

  return sendJson(res, 405, { ok: false, error: "Ruxsat etilmagan metod." });
}
