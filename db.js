import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.join(__dirname, "arizalar.db");

const db = new DatabaseSync(dbPath);

db.exec(`
  CREATE TABLE IF NOT EXISTS arizalar (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ism TEXT NOT NULL,
    telefon TEXT NOT NULL,
    xizmat TEXT NOT NULL,
    izoh TEXT NOT NULL DEFAULT '',
    holat TEXT NOT NULL DEFAULT 'yangi',
    yaratilgan TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  )
`);

export const ALLOWED_HOLATLAR = ["yangi", "jarayonda", "mijoz", "rad"];

const insertArizaStmt = db.prepare(
  "INSERT INTO arizalar (ism, telefon, xizmat, izoh) VALUES (?, ?, ?, ?)"
);

const updateHolatStmt = db.prepare("UPDATE arizalar SET holat = ? WHERE id = ?");
const deleteArizaStmt = db.prepare("DELETE FROM arizalar WHERE id = ?");
const countByHolatStmt = db.prepare(
  "SELECT holat, COUNT(*) AS soni FROM arizalar GROUP BY holat"
);

export function createAriza({ ism, telefon, xizmat, izoh }) {
  const result = insertArizaStmt.run(ism, telefon, xizmat, izoh || "");
  return Number(result.lastInsertRowid);
}

export function listArizalar({ q = "", holat = "" } = {}) {
  const conditions = [];
  const params = [];

  const trimmedQ = typeof q === "string" ? q.trim() : "";
  if (trimmedQ) {
    const like = `%${trimmedQ}%`;
    conditions.push("(ism LIKE ? OR telefon LIKE ? OR xizmat LIKE ? OR izoh LIKE ?)");
    params.push(like, like, like, like);
  }

  if (holat && ALLOWED_HOLATLAR.includes(holat)) {
    conditions.push("holat = ?");
    params.push(holat);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const stmt = db.prepare(
    `SELECT id, ism, telefon, xizmat, izoh, holat, yaratilgan FROM arizalar ${whereClause} ORDER BY id DESC`
  );
  return stmt.all(...params);
}

export function getHolatCounts() {
  const counts = {
    jami: 0,
    yangi: 0,
    jarayonda: 0,
    mijoz: 0,
    rad: 0,
  };

  for (const row of countByHolatStmt.all()) {
    const soni = Number(row.soni) || 0;
    counts.jami += soni;
    if (Object.hasOwn(counts, row.holat)) {
      counts[row.holat] = soni;
    }
  }

  return counts;
}

export function updateArizaHolat(id, holat) {
  if (!ALLOWED_HOLATLAR.includes(holat)) {
    return false;
  }
  const result = updateHolatStmt.run(holat, Number(id));
  return result.changes > 0;
}

export function deleteAriza(id) {
  const result = deleteArizaStmt.run(Number(id));
  return result.changes > 0;
}

export default db;
