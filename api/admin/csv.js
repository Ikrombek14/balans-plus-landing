import { listArizalar } from "../../db.js";
import { requireAdmin, sendJson, buildCsv } from "../../lib/admin-utils.js";

export default async function handler(req, res) {
  if (!requireAdmin(req, res, true)) {
    return;
  }

  if (req.method !== "GET") {
    return sendJson(res, 405, { ok: false, error: "Faqat GET so'rovi qo'llab-quvvatlanadi." });
  }

  const parsedUrl = new URL(req.url || "/", `http://${req.headers?.host || "localhost"}`);
  const q = req.query?.q ?? parsedUrl.searchParams.get("q") ?? "";
  const holat = req.query?.holat ?? parsedUrl.searchParams.get("holat") ?? "";

  const arizalar = await listArizalar({ q, holat });
  const csvContent = buildCsv(arizalar);

  res.writeHead(200, {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": 'attachment; filename="arizalar.csv"',
  });
  res.end(csvContent);
}
