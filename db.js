import path from "node:path";
import { fileURLToPath } from "node:url";
import { get, put, BlobPreconditionFailedError } from "@vercel/blob";

export const ALLOWED_HOLATLAR = ["yangi", "jarayonda", "mijoz", "rad"];

const BLOB_PATH = "arizalar.json";
const MAX_BLOB_RETRIES = 10;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let localDbPromise = null;

function isBlobMode() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
}

async function getLocalDb() {
  if (process.env.VERCEL) {
    throw new Error(
      "BLOB_READ_WRITE_TOKEN topilmadi. Vercel Storage -> Blob (Private) ni loyihaga ulang va Redeploy qiling."
    );
  }
  if (!localDbPromise) {
    localDbPromise = (async () => {
      const { DatabaseSync } = await import("node:sqlite");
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

      return {
        insertStmt: db.prepare(
          "INSERT INTO arizalar (ism, telefon, xizmat, izoh) VALUES (?, ?, ?, ?)"
        ),
        updateHolatStmt: db.prepare("UPDATE arizalar SET holat = ? WHERE id = ?"),
        deleteArizaStmt: db.prepare("DELETE FROM arizalar WHERE id = ?"),
        countByHolatStmt: db.prepare(
          "SELECT holat, COUNT(*) AS soni FROM arizalar GROUP BY holat"
        ),
        db,
      };
    })();
  }
  return localDbPromise;
}

function formatNowLocal() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ` +
    `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
  );
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readBlobStore() {
  const result = await get(BLOB_PATH, { access: "private", useCache: false });
  if (!result || !result.stream) {
    return {
      data: { nextId: 1, items: [] },
      etag: null,
    };
  }

  const parsed = await new Response(result.stream).json();
  const data = {
    nextId: Number(parsed?.nextId) || 1,
    items: Array.isArray(parsed?.items) ? parsed.items : [],
  };

  return {
    data,
    etag: result.blob?.etag || null,
  };
}

async function mutateBlobStore(mutator) {
  for (let attempt = 0; attempt < MAX_BLOB_RETRIES; attempt++) {
    const { data, etag } = await readBlobStore();
    const outcome = mutator(data);

    if (outcome && outcome.skipWrite) {
      return outcome.result;
    }

    const putOptions = {
      access: "private",
      contentType: "application/json",
      addRandomSuffix: false,
      ...(etag ? { ifMatch: etag } : { allowOverwrite: false }),
    };

    try {
      await put(BLOB_PATH, JSON.stringify(data), putOptions);
      return outcome?.result;
    } catch (err) {
      if (err instanceof BlobPreconditionFailedError && attempt < MAX_BLOB_RETRIES - 1) {
        const jitterMs = 30 + Math.floor(Math.random() * 120);
        await sleep(jitterMs);
        continue;
      }
      throw err;
    }
  }
  throw new Error("Blob yozishda urinishlar soni tugadi.");
}

function filterAndSortItems(items, { q = "", holat = "" } = {}) {
  const trimmedQ = typeof q === "string" ? q.trim().toLowerCase() : "";
  const hasHolat = Boolean(holat && ALLOWED_HOLATLAR.includes(holat));

  return items
    .filter((item) => {
      if (hasHolat && item.holat !== holat) {
        return false;
      }
      if (trimmedQ) {
        const haystack = [item.ism, item.telefon, item.xizmat, item.izoh]
          .map((v) => String(v || "").toLowerCase())
          .join(" ");
        if (!haystack.includes(trimmedQ)) {
          return false;
        }
      }
      return true;
    })
    .slice()
    .sort((a, b) => Number(b.id) - Number(a.id));
}

function computeCountsFromItems(items) {
  const counts = {
    jami: 0,
    yangi: 0,
    jarayonda: 0,
    mijoz: 0,
    rad: 0,
  };
  for (const item of items) {
    counts.jami += 1;
    if (Object.hasOwn(counts, item.holat)) {
      counts[item.holat] += 1;
    }
  }
  return counts;
}

export async function createAriza({ ism, telefon, xizmat, izoh }) {
  if (isBlobMode()) {
    return mutateBlobStore((data) => {
      const id = data.nextId;
      data.nextId += 1;
      data.items.push({
        id,
        ism,
        telefon,
        xizmat,
        izoh: izoh || "",
        holat: "yangi",
        yaratilgan: formatNowLocal(),
      });
      return { result: id };
    });
  }

  const { insertStmt } = await getLocalDb();
  const result = insertStmt.run(ism, telefon, xizmat, izoh || "");
  return Number(result.lastInsertRowid);
}

export async function listArizalar({ q = "", holat = "" } = {}) {
  if (isBlobMode()) {
    const { data } = await readBlobStore();
    return filterAndSortItems(data.items, { q, holat });
  }

  const { db } = await getLocalDb();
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

export async function getHolatCounts() {
  if (isBlobMode()) {
    const { data } = await readBlobStore();
    return computeCountsFromItems(data.items);
  }

  const { countByHolatStmt } = await getLocalDb();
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

export async function updateArizaHolat(id, holat) {
  if (!ALLOWED_HOLATLAR.includes(holat)) {
    return false;
  }

  if (isBlobMode()) {
    return mutateBlobStore((data) => {
      const target = data.items.find((item) => Number(item.id) === Number(id));
      if (!target) {
        return { skipWrite: true, result: false };
      }
      target.holat = holat;
      return { result: true };
    });
  }

  const { updateHolatStmt } = await getLocalDb();
  const result = updateHolatStmt.run(holat, Number(id));
  return result.changes > 0;
}

export async function deleteAriza(id) {
  if (isBlobMode()) {
    return mutateBlobStore((data) => {
      const idx = data.items.findIndex((item) => Number(item.id) === Number(id));
      if (idx === -1) {
        return { skipWrite: true, result: false };
      }
      data.items.splice(idx, 1);
      return { result: true };
    });
  }

  const { deleteArizaStmt } = await getLocalDb();
  const result = deleteArizaStmt.run(Number(id));
  return result.changes > 0;
}
