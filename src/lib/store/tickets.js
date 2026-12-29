import crypto from "node:crypto";
import { getAdapter } from "../db/driver.js";
import { StoreError } from "./config.js";

const MAX_OPEN = 5;
const MAX_MESSAGES = 200;
const nowIso = () => new Date().toISOString();

function text(value, max, label) {
  const s = String(value || "").trim();
  if (!s) throw new StoreError(`${label} wajib diisi`);
  return s.slice(0, max);
}

/** userId null = admin, who sees every ticket. */
export async function listTickets(userId = null) {
  const db = await getAdapter();
  return db.all(`SELECT t.*, u.email FROM storeTickets t LEFT JOIN users u ON u.id = t.userId ${userId ? "WHERE t.userId = ?" : ""} ORDER BY t.updatedAt DESC LIMIT 200`, userId ? [userId] : []);
}

export async function getTicket(id, userId = null) {
  const db = await getAdapter();
  const t = db.get(`SELECT * FROM storeTickets WHERE id = ?`, [id]);
  if (!t || (userId && t.userId !== userId)) throw new StoreError("Tiket tidak ditemukan", 404);
  return { ...t, messages: db.all(`SELECT id, fromAdmin, body, createdAt FROM storeMessages WHERE ticketId = ? ORDER BY createdAt`, [id]) };
}

const addMessage = (db, ticketId, fromAdmin, body) => db.run(
  `INSERT INTO storeMessages(id, ticketId, fromAdmin, body, createdAt) VALUES(?, ?, ?, ?, ?)`,
  [crypto.randomUUID(), ticketId, fromAdmin ? 1 : 0, body, nowIso()]);

export async function createTicket(userId, { subject, body }) {
  const title = text(subject, 120, "Judul");
  const message = text(body, 4000, "Pesan");
  const db = await getAdapter();
  const id = crypto.randomUUID();
  db.transaction(() => {
    if (db.get(`SELECT COUNT(*) AS n FROM storeTickets WHERE userId = ? AND status != 'closed'`, [userId]).n >= MAX_OPEN) throw new StoreError(`Maksimal ${MAX_OPEN} tiket terbuka`);
    db.run(`INSERT INTO storeTickets(id, userId, subject, status, createdAt, updatedAt) VALUES(?, ?, ?, 'open', ?, ?)`, [id, userId, title, nowIso(), nowIso()]);
    addMessage(db, id, false, message);
  });
  return getTicket(id, userId);
}

/** A customer reply reopens the ticket, an admin reply marks it answered. */
export async function replyTicket(id, body, userId = null) {
  const message = text(body, 4000, "Pesan");
  await getTicket(id, userId);
  const db = await getAdapter();
  db.transaction(() => {
    if (userId && db.get(`SELECT COUNT(*) AS n FROM storeMessages WHERE ticketId = ?`, [id]).n >= MAX_MESSAGES) throw new StoreError("Tiket ini sudah penuh. Buat tiket baru.");
    addMessage(db, id, !userId, message);
    db.run(`UPDATE storeTickets SET status = ?, updatedAt = ? WHERE id = ?`, [userId ? "open" : "answered", nowIso(), id]);
  });
  return getTicket(id, userId);
}

export async function closeTicket(id) {
  const db = await getAdapter();
  db.run(`UPDATE storeTickets SET status = 'closed', updatedAt = ? WHERE id = ?`, [nowIso(), id]);
}
