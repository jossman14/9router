import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { getAdapter } from "../db/driver.js";
import { bumpDbVersion } from "../db/dbVersion.js";
import { deleteApiKey } from "../db/repos/apiKeysRepo.js";
import { deriveSessionSecret } from "../auth/dashboardSession.js";
import { getStoreConfig, publicUrl, StoreError } from "./config.js";
import { mailOn, sendLink } from "./mail.js";
import { grantPackage } from "./orders.js";

const BCRYPT_ROUNDS = 12;
const SESSION_SEC = 14 * 24 * 3600;
export const STORE_COOKIE = "store_session";
export const SESSION_MAX_AGE = SESSION_SEC;
const SECRET = deriveSessionSecret("store-session-v1");
const DUMMY_HASH = bcrypt.hashSync(crypto.randomUUID(), BCRYPT_ROUNDS);

const nowIso = () => new Date().toISOString();
const cleanEmail = (v) => String(v || "").trim().toLowerCase();

function checkPassword(password) {
  if (typeof password !== "string" || password.length < 8) throw new StoreError("Kata sandi minimal 8 karakter");
  // bcrypt silently ignores everything past 72 bytes.
  if (Buffer.byteLength(password) > 72) throw new StoreError("Kata sandi maksimal 72 karakter");
}

const publicUser = (u) => u && ({
  id: u.id, email: u.email, name: u.name, isActive: !!u.isActive, balanceMicro: Number(u.balanceMicro) || 0,
  refCode: u.refCode, createdAt: u.createdAt, emailVerified: !!u.emailVerifiedAt, mustVerify: mailOn() && !u.emailVerifiedAt,
});

export async function registerUser({ email, password, name, ref }) {
  const cfg = await getStoreConfig();
  if (!cfg.open) throw new StoreError("Pendaftaran sedang ditutup", 403);
  const mail = cleanEmail(email);
  if (mail.length > 254 || !/^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[^\s@<>,;:"()[\]\\]+$/.test(mail)) throw new StoreError("Format email tidak valid");
  checkPassword(password);
  const db = await getAdapter();
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const id = crypto.randomUUID();
  const at = nowIso();
  const referrer = ref ? db.get(`SELECT id FROM users WHERE refCode = ?`, [String(ref).slice(0, 20)]) : null;
  db.transaction(() => {
    if (db.get(`SELECT id FROM users WHERE email = ?`, [mail])) throw new StoreError("Email sudah terdaftar. Silakan masuk.", 409);
    db.run(
      `INSERT INTO users(id, email, passwordHash, name, role, tokenVersion, isActive, balanceMicro, refCode, referredBy, createdAt, updatedAt) VALUES(?, ?, ?, ?, 'user', 1, 1, 0, ?, ?, ?, ?)`,
      [id, mail, passwordHash, String(name || "").trim().slice(0, 60) || mail.split("@")[0], newRefCode(), referrer?.id || null, at, at]
    );
    // With email on, the welcome package waits for a verified address.
    if (!mailOn()) grantWelcome(db, id, cfg);
  });
  return getUser(id);
}

/** Sync; call inside a transaction. Once per customer. */
function grantWelcome(db, userId, cfg) {
  const pkg = cfg.signupPackageId && db.get(`SELECT * FROM packages WHERE id = ?`, [cfg.signupPackageId]);
  if (!pkg || db.get(`SELECT id FROM subscriptions WHERE userId = ? AND orderId IS NULL`, [userId])) return;
  grantPackage(db, { userId, pkg, qty: 1, orderId: null });
}

// ---- Links sent by email. Signed, not stored: a reset link carries the token version, so
// using it (or any password change) spends it. The token sits after "#", which never
// reaches a server log or a Referer header.

const link = async (audience, page, user, claims, ttl) =>
  `${publicUrl()}/${page}#token=${await new SignJWT(claims).setProtectedHeader({ alg: "HS256" }).setSubject(user.id).setAudience(audience).setIssuedAt().setExpirationTime(ttl).sign(SECRET)}`;

async function readLink(audience, token) {
  try {
    return (await jwtVerify(String(token || ""), SECRET, { audience, algorithms: ["HS256"] })).payload;
  } catch {
    throw new StoreError("Tautan sudah tidak berlaku. Minta tautan baru.", 410);
  }
}

export async function sendVerification(user) {
  if (!mailOn() || user.emailVerified) return;
  await sendLink(user.email, {
    subject: "Verifikasi email", button: "Verifikasi email", url: await link("store-verify", "verifikasi", user, {}, "24h"),
    intro: "Klik tautan ini untuk memverifikasi emailmu.", outro: "Tautan berlaku 24 jam. Kalau kamu tidak mendaftar, abaikan email ini.",
  });
}

export async function verifyEmail(token) {
  await markVerified((await readLink("store-verify", token)).sub);
}

export async function markVerified(userId) {
  const cfg = await getStoreConfig();
  const db = await getAdapter();
  db.transaction(() => {
    if (db.run(`UPDATE users SET emailVerifiedAt = ?, updatedAt = ? WHERE id = ? AND emailVerifiedAt IS NULL`, [nowIso(), nowIso(), userId]).changes) grantWelcome(db, userId, cfg);
  });
}

/** Silent when the address is unknown: the caller must not tell the visitor. */
export async function sendReset(email) {
  const db = await getAdapter();
  const row = db.get(`SELECT id, email, tokenVersion FROM users WHERE email = ? AND isActive = 1`, [cleanEmail(email)]);
  if (!row) return;
  await sendLink(row.email, {
    subject: "Atur ulang kata sandi", button: "Buat kata sandi baru", url: await link("store-reset", "reset-sandi", row, { tv: row.tokenVersion }, "1h"),
    intro: "Klik tautan ini untuk membuat kata sandi baru.", outro: "Tautan berlaku 1 jam dan hanya sekali pakai. Kalau kamu tidak memintanya, abaikan email ini; kata sandimu tetap sama.",
  });
}

export async function resetPassword(token, password) {
  const { sub, tv } = await readLink("store-reset", token);
  const db = await getAdapter();
  const row = db.get(`SELECT tokenVersion, isActive FROM users WHERE id = ?`, [sub]);
  if (!row?.isActive || row.tokenVersion !== tv) throw new StoreError("Tautan sudah tidak berlaku. Minta tautan baru.", 410);
  await setPassword(sub, password, undefined, tv);
  await markVerified(sub); // the link reached this mailbox
}

const newRefCode = () => crypto.randomBytes(5).toString("hex");

export async function getUser(id) {
  const db = await getAdapter();
  const row = db.get(`SELECT * FROM users WHERE id = ?`, [id]);
  // Accounts from the earlier SaaS build have no referral code yet.
  if (row && !row.refCode) {
    row.refCode = newRefCode();
    db.run(`UPDATE users SET refCode = ? WHERE id = ? AND refCode IS NULL`, [row.refCode, id]);
  }
  return publicUser(row);
}

export async function loginUser(email, password) {
  const db = await getAdapter();
  const row = db.get(`SELECT * FROM users WHERE email = ?`, [cleanEmail(email)]);
  // Same work whether or not the email exists, so timing does not reveal it.
  const ok = await bcrypt.compare(String(password || ""), row?.passwordHash || DUMMY_HASH);
  if (!row || !ok) throw new StoreError("Email atau kata sandi salah", 401);
  if (!row.isActive) throw new StoreError("Akun ini dinonaktifkan. Hubungi admin.", 403);
  return { user: publicUser(row), tokenVersion: row.tokenVersion };
}

/** `version` is the one the password was checked against, so a reset in between leaves the session dead. */
export async function createSession(userId, version) {
  const db = await getAdapter();
  const tokenVersion = version ?? db.get(`SELECT tokenVersion FROM users WHERE id = ?`, [userId]).tokenVersion;
  return new SignJWT({ tv: tokenVersion }).setProtectedHeader({ alg: "HS256" }).setSubject(userId)
    .setAudience("store").setIssuedAt().setExpirationTime(`${SESSION_SEC}s`).sign(SECRET);
}

export async function readSession(token) {
  if (!token) return null;
  let payload;
  try {
    ({ payload } = await jwtVerify(token, SECRET, { audience: "store", algorithms: ["HS256"] }));
  } catch {
    return null;
  }
  const db = await getAdapter();
  const row = db.get(`SELECT tokenVersion, isActive FROM users WHERE id = ?`, [payload.sub]);
  if (!row?.isActive || row.tokenVersion !== payload.tv) return null;
  return getUser(payload.sub);
}

/** Sets a new password and signs out every other session. Returns the new token version. */
export async function setPassword(userId, password, currentPassword, onlyVersion = null) {
  checkPassword(password);
  const db = await getAdapter();
  const row = db.get(`SELECT passwordHash, tokenVersion FROM users WHERE id = ?`, [userId]);
  if (!row) throw new StoreError("Pengguna tidak ditemukan", 404);
  if (currentPassword !== undefined && !(await bcrypt.compare(String(currentPassword), row.passwordHash))) {
    throw new StoreError("Kata sandi lama salah", 403);
  }
  const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const res = db.run(`UPDATE users SET passwordHash = ?, tokenVersion = tokenVersion + 1, updatedAt = ? WHERE id = ? AND tokenVersion = ?`, [hash, nowIso(), userId, onlyVersion ?? row.tokenVersion]);
  if (!res.changes) throw new StoreError("Kata sandi baru saja diubah di tempat lain. Coba lagi.", 409);
  return (onlyVersion ?? row.tokenVersion) + 1;
}

export async function setName(userId, name) {
  const clean = String(name || "").trim().slice(0, 60);
  if (!clean) throw new StoreError("Nama wajib diisi");
  const db = await getAdapter();
  db.run(`UPDATE users SET name = ?, updatedAt = ? WHERE id = ?`, [clean, nowIso(), userId]);
}

// ---- API keys. Every statement is scoped by ownerId.

export async function listKeys(userId) {
  const db = await getAdapter();
  return db.all(`SELECT id, key, name, isActive, createdAt FROM apiKeys WHERE ownerId = ? AND deletedAt IS NULL ORDER BY createdAt`, [userId])
    .map((k) => ({ ...k, isActive: !!k.isActive }));
}

export async function createKey(userId, name) {
  const { maxKeys } = await getStoreConfig();
  const db = await getAdapter();
  // Not generateApiKeyWithMachine(): that embeds this server's machine id and draws
  // its 6 random characters from Math.random, which another customer could predict.
  const key = `sk-${crypto.randomBytes(24).toString("base64url").replace(/[-_]/g, "x")}`;
  const id = crypto.randomUUID();
  db.transaction(() => {
    if (db.get(`SELECT COUNT(*) AS n FROM apiKeys WHERE ownerId = ? AND deletedAt IS NULL`, [userId]).n >= maxKeys) throw new StoreError(`Maksimal ${maxKeys} kunci per akun`);
    db.run(
      `INSERT INTO apiKeys(id, key, name, isActive, createdAt, ownerId) VALUES(?, ?, ?, 1, ?, ?)`,
      [id, key, String(name || "").trim().slice(0, 40) || "Kunci baru", nowIso(), userId]
    );
    bumpDbVersion(db);
  });
  return (await listKeys(userId)).find((k) => k.id === id);
}

export async function updateKey(userId, id, { isActive }) {
  const db = await getAdapter();
  const res = db.run(`UPDATE apiKeys SET isActive = ? WHERE id = ? AND ownerId = ? AND deletedAt IS NULL`, [isActive ? 1 : 0, id, userId]);
  if (!res.changes) throw new StoreError("Kunci tidak ditemukan", 404);
  bumpDbVersion(db);
}

export async function deleteKey(userId, id) {
  const db = await getAdapter();
  const own = db.get(`SELECT id FROM apiKeys WHERE id = ? AND ownerId = ?`, [id, userId]);
  if (!own || !(await deleteApiKey(id))) throw new StoreError("Kunci tidak ditemukan", 404);
}
