// PROFIT · Cloudflare Pages Functions API (/api/*)
// Backend real con Cloudflare D1 (SQLite) + hashes PBKDF2-SHA256 (100,000 iteraciones, salt único) + RBAC estricto

const ITERATIONS = 100000;
const SESSION_DAYS = 7;
const MAX_JSON_BYTES = 131072; // 128 KB

const SECURITY_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload'
};

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...SECURITY_HEADERS, ...extraHeaders }
  });
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return toHex(new Uint8Array(buf));
}

async function hashToken(rawToken) {
  return `sha256:${await sha256Hex(rawToken)}`;
}

function getClientIp(request) {
  return String(request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'unknown').split(',')[0].trim().slice(0, 64);
}

function getUserAgent(request) {
  return String(request.headers.get('User-Agent') || '').slice(0, 180);
}

function isAllowedOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return true; // Clientes nativos (Android APK / curl) sin Origin
  try {
    const reqOrigin = new URL(request.url).origin;
    if (origin === reqOrigin) return true;
    const u = new URL(origin);
    if (u.hostname === 'profit-pe.pages.dev' || u.hostname.endsWith('.profit-pe.pages.dev')) return true;
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true;
    return false;
  } catch (_) {
    return false;
  }
}

const COMMON_WEAK_PASSWORDS = new Set([
  '12345678', '123456789', '1234567890', 'password', 'password1', 'qwerty123',
  'abc12345', 'iloveyou', 'admin123', 'profit123', 'letmein1', 'welcome1', '00000000'
]);

function validateStrongPassword(pw) {
  const s = String(pw || '');
  if (s.length < 8) return 'La contraseña debe tener al menos 8 caracteres';
  if (s.length > 128) return 'La contraseña no puede superar los 128 caracteres';
  if (!/[a-zA-Z]/.test(s) || !/[0-9]/.test(s)) {
    return 'La contraseña debe incluir al menos una letra y un número';
  }
  if (COMMON_WEAK_PASSWORDS.has(s.toLowerCase())) {
    return 'Elige una contraseña menos común';
  }
  return null;
}

let securityTablesReady = false;
async function ensureSecurityTables(db) {
  if (securityTablesReady) return;
  try {
    await db.prepare(
      `CREATE TABLE IF NOT EXISTS auth_rate_limits (
        k TEXT PRIMARY KEY,
        attempts INTEGER NOT NULL DEFAULT 0,
        window_start INTEGER NOT NULL,
        locked_until INTEGER NOT NULL DEFAULT 0
      )`
    ).run();
    await db.prepare(
      `CREATE TABLE IF NOT EXISTS security_events (
        id TEXT PRIMARY KEY,
        event TEXT NOT NULL,
        user_id TEXT DEFAULT '',
        ip TEXT DEFAULT '',
        user_agent TEXT DEFAULT '',
        detail TEXT DEFAULT '',
        created_at TEXT NOT NULL
      )`
    ).run();
    securityTablesReady = true;
  } catch (_) {}
}

async function getRateLimitStatus(db, key, windowSec) {
  const nowSec = Math.floor(Date.now() / 1000);
  try {
    const row = await db.prepare('SELECT attempts, window_start, locked_until FROM auth_rate_limits WHERE k = ?').bind(key).first();
    if (!row) return { blocked: false, attempts: 0, retryAfter: 0 };
    if (Number(row.locked_until || 0) > nowSec) {
      return { blocked: true, attempts: Number(row.attempts || 0), retryAfter: Number(row.locked_until) - nowSec };
    }
    if (nowSec - Number(row.window_start || 0) > windowSec) {
      await db.prepare('DELETE FROM auth_rate_limits WHERE k = ?').bind(key).run();
      return { blocked: false, attempts: 0, retryAfter: 0 };
    }
    return { blocked: false, attempts: Number(row.attempts || 0), retryAfter: 0 };
  } catch (_) {
    return { blocked: false, attempts: 0, retryAfter: 0 };
  }
}

async function registerRateLimitHit(db, key, maxAttempts, windowSec, lockSec) {
  const nowSec = Math.floor(Date.now() / 1000);
  try {
    const row = await db.prepare('SELECT attempts, window_start FROM auth_rate_limits WHERE k = ?').bind(key).first();
    let attempts = 1;
    let windowStart = nowSec;
    if (row && nowSec - Number(row.window_start || 0) <= windowSec) {
      attempts = Number(row.attempts || 0) + 1;
      windowStart = Number(row.window_start);
    }
    const lockedUntil = attempts >= maxAttempts ? nowSec + lockSec : 0;
    await db
      .prepare(
        `INSERT INTO auth_rate_limits (k, attempts, window_start, locked_until)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(k) DO UPDATE SET
           attempts = excluded.attempts,
           window_start = excluded.window_start,
           locked_until = excluded.locked_until`
      )
      .bind(key, attempts, windowStart, lockedUntil)
      .run();
    return { attempts, locked: lockedUntil > nowSec, retryAfter: lockedUntil > nowSec ? lockedUntil - nowSec : 0 };
  } catch (_) {
    return { attempts: 0, locked: false, retryAfter: 0 };
  }
}

async function clearRateLimit(db, key) {
  try {
    await db.prepare('DELETE FROM auth_rate_limits WHERE k = ?').bind(key).run();
  } catch (_) {}
}

async function logSecurityEvent(db, event, request, userId = '', detail = '') {
  try {
    await db
      .prepare(
        `INSERT INTO security_events (id, event, user_id, ip, user_agent, detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(uid('sec'), String(event).slice(0, 48), String(userId || '').slice(0, 64), getClientIp(request), getUserAgent(request), String(detail || '').slice(0, 180), new Date().toISOString())
      .run();
  } catch (_) {}
}

async function verifyTurnstileIfConfigured(env, token, ip, expectedAction = '', requestUrl = '') {
  const secret = env?.TURNSTILE_SECRET_KEY;
  if (!secret) return true; // Opcional hasta configurar el secreto en Cloudflare Pages
  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) return false;
  try {
    const form = new FormData();
    form.append('secret', secret);
    form.append('response', token);
    if (ip && ip !== 'unknown') form.append('remoteip', ip);
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      body: form
    });
    if (!res.ok) return false;
    const out = await res.json();
    if (!out || out.success !== true) return false;
    if (expectedAction && out.action && out.action !== expectedAction) return false;
    if (out.hostname) {
      const h = String(out.hostname).toLowerCase();
      let reqHost = '';
      try { reqHost = new URL(requestUrl).hostname.toLowerCase(); } catch (_) {}
      const allowed = h === 'profit-pe.pages.dev' || h.endsWith('.profit-pe.pages.dev') || (reqHost && h === reqHost) || h === 'localhost' || h === '127.0.0.1';
      if (!allowed) return false;
    }
    return true;
  } catch (_) {
    return false;
  }
}

function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function randomToken(bytes = 32) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return toHex(arr);
}

function uid(prefix) {
  return `${prefix}-${randomToken(6)}`;
}

async function hashPassword(password, saltHex = null) {
  const saltBytes = saltHex ? fromHex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(password)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: ITERATIONS, hash: 'SHA-256' },
    key,
    256
  );
  return {
    hash: toHex(new Uint8Array(bits)),
    salt: toHex(saltBytes)
  };
}

async function verifyPassword(password, expectedHashHex, saltHex) {
  const { hash } = await hashPassword(password, saltHex);
  return timingSafeEqual(fromHex(hash), fromHex(expectedHashHex));
}

function normalizePeruPhone(raw) {
  const s = String(raw || '').trim();
  const digits = s.replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.length === 9 && digits.startsWith('9')) return `+51 ${digits}`;
  if (digits.length === 11 && digits.startsWith('51')) return `+51 ${digits.slice(2)}`;
  if (s.startsWith('+')) return `+${digits}`.slice(0, 30);
  if (digits.length === 9) return `+51 ${digits}`;
  return s.slice(0, 30);
}

function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    name: row.name,
    role: row.role,
    coach_id: row.coach_id || '',
    phone: row.phone || '',
    address: row.address || '',
    goal: row.goal || 'Tonificar y salud',
    level: row.level || 'Intermedio',
    streak_days: Number(row.streak_days || 0),
    photo_url: row.photo_url || '',
    must_change_password: Boolean(row.must_change_password),
    created_at: row.created_at
  };
}

function isAdminRole(role) {
  return role === 'coach';
}

function isCoachLikeRole(role) {
  return role === 'coach' || role === 'assistant';
}

let userColumnsReady = false;
async function ensureRoleColumns(db) {
  if (userColumnsReady) return;
  try {
    await db.prepare("ALTER TABLE users ADD COLUMN coach_id TEXT DEFAULT ''").run();
  } catch (_) {}
  try {
    await db.prepare("ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0").run();
  } catch (_) {}
  try {
    // Garantizar integridad estricta: Humberto Salinas (u-hsalinas) es admin, Tayron Salinas (u-coach) es asistente
    await db.prepare("UPDATE users SET name = 'Humberto Salinas', role = 'coach', coach_id = '' WHERE id = 'u-hsalinas'").run();
    await db.prepare("UPDATE users SET name = 'Tayron Salinas', role = 'assistant', coach_id = '' WHERE id = 'u-coach' AND username = 'tsalinas'").run();
    await db.prepare("UPDATE sessions SET role = 'assistant' WHERE user_id = 'u-coach' AND role != 'assistant'").run();
    await db.prepare("UPDATE users SET coach_id = 'u-hsalinas' WHERE role = 'student' AND (coach_id IS NULL OR coach_id = '' OR coach_id = 'u-coach')").run();
  } catch (_) {}
  userColumnsReady = true;
}

function parseAssignment(row) {
  let progress = {};
  try {
    progress = JSON.parse(row.progress_json || '{}');
  } catch (_) {}
  return {
    id: row.id,
    student_id: row.student_id,
    routine_id: row.routine_id,
    date: row.date,
    coach_note: row.coach_note || '',
    status: row.status,
    progress,
    completed_at: row.completed_at,
    must_change_password: Boolean(row.must_change_password),
    created_at: row.created_at
  };
}

function localTodayLima() {
  return new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function addDaysIso(isoDate, days) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setUTCDate(d.getUTCDate() + Number(days || 0));
  return d.toISOString().slice(0, 10);
}

function diffDaysIso(fromIso, toIso) {
  const a = new Date(`${String(fromIso).slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${String(toIso).slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

function formatDateSpanish(isoDate) {
  const d = new Date(`${String(isoDate).slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return String(isoDate || '');
  return d.toLocaleDateString('es-PE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

let nutritionTableReady = false;
async function ensureNutritionTable(db) {
  if (nutritionTableReady) return;
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS nutrition_daily (
        user_id TEXT NOT NULL,
        date TEXT NOT NULL,
        kcal INTEGER NOT NULL DEFAULT 0,
        protein_g INTEGER NOT NULL DEFAULT 0,
        carbs_g INTEGER NOT NULL DEFAULT 0,
        fat_g INTEGER NOT NULL DEFAULT 0,
        water_ml INTEGER NOT NULL DEFAULT 0,
        foods_count INTEGER NOT NULL DEFAULT 0,
        goal_kcal INTEGER NOT NULL DEFAULT 2200,
        goal_protein_g INTEGER NOT NULL DEFAULT 140,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (user_id, date)
      )`
    )
    .run();
  try {
    await db.prepare("ALTER TABLE nutrition_daily ADD COLUMN meals_json TEXT DEFAULT '[]'").run();
  } catch (_) {}
  nutritionTableReady = true;
}

let recoveryTableReady = false;
async function ensureRecoveryTable(db) {
  if (recoveryTableReady) return;
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS recovery_logs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        date TEXT NOT NULL,
        title TEXT NOT NULL,
        duration_sec INTEGER NOT NULL DEFAULT 60,
        completed_at TEXT NOT NULL
      )`
    )
    .run();
  recoveryTableReady = true;
}

let attendanceTableReady = false;
async function ensureAttendanceTable(db) {
  if (attendanceTableReady) return;
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS attendance_logs (
        user_id TEXT NOT NULL,
        date TEXT NOT NULL,
        checked_at TEXT NOT NULL,
        PRIMARY KEY (user_id, date)
      )`
    )
    .run();
  attendanceTableReady = true;
}

let subscriptionsTableReady = false;
async function ensureSubscriptionsTable(db) {
  if (subscriptionsTableReady) return;
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS subscriptions (
        id TEXT PRIMARY KEY,
        student_id TEXT NOT NULL UNIQUE,
        plan_name TEXT NOT NULL DEFAULT 'Mensual',
        duration_days INTEGER NOT NULL DEFAULT 30,
        amount REAL NOT NULL DEFAULT 0,
        paid_date TEXT DEFAULT '',
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        notes TEXT DEFAULT '',
        notified_10d_for TEXT DEFAULT '',
        notified_3d_for TEXT DEFAULT '',
        updated_at TEXT NOT NULL
      )`
    )
    .run();
  subscriptionsTableReady = true;
}

async function checkAndSendSubscriptionReminders(db) {
  await ensureSubscriptionsTable(db);
  const today = localTodayLima();
  const nowIso = new Date().toISOString();
  const rowsRes = await db.prepare('SELECT * FROM subscriptions').all().catch(() => ({ results: [] }));
  const rows = rowsRes.results || [];
  for (const sub of rows) {
    if (!sub.end_date || !sub.student_id) continue;
    const daysLeft = diffDaysIso(today, sub.end_date);
    if (daysLeft === null) continue;
    const niceEnd = formatDateSpanish(sub.end_date);
    const planLabel = sub.plan_name || 'Mensual';

    // Recordatorio automático 10 días antes (ventana 4..10 días para no perderlo si no abrió ese exacto día)
    if (daysLeft <= 10 && daysLeft > 3 && sub.notified_10d_for !== sub.end_date) {
      await db
        .prepare('INSERT INTO notifications (id, user_id, type, title, body, read, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)')
        .bind(
          uid('ntf'),
          sub.student_id,
          'subscription_expiring',
          'Tu suscripción vence pronto',
          `Tu matrícula (${planLabel}) vence el ${niceEnd} (en ${daysLeft} días). Renueva a tiempo para seguir entrenando sin interrupciones.`,
          nowIso
        )
        .run();
      await db
        .prepare('UPDATE subscriptions SET notified_10d_for = ?, updated_at = ? WHERE id = ?')
        .bind(sub.end_date, nowIso, sub.id)
        .run();
    }

    // Recordatorio automático 3 días antes (ventana 0..3 días)
    if (daysLeft <= 3 && daysLeft >= 0 && sub.notified_3d_for !== sub.end_date) {
      const title =
        daysLeft === 0
          ? 'Tu suscripción vence hoy'
          : `Tu suscripción vence en ${daysLeft} ${daysLeft === 1 ? 'día' : 'días'}`;
      await db
        .prepare('INSERT INTO notifications (id, user_id, type, title, body, read, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)')
        .bind(
          uid('ntf'),
          sub.student_id,
          'subscription_expiring',
          title,
          `Tu matrícula (${planLabel}) vence el ${niceEnd}. Coordina tu renovación con tu entrenador.`,
          nowIso
        )
        .run();
      await db
        .prepare('UPDATE subscriptions SET notified_3d_for = ?, updated_at = ? WHERE id = ?')
        .bind(sub.end_date, nowIso, sub.id)
        .run();
    }
  }
}

async function ensureSeeded(db) {
  const row = await db.prepare('SELECT COUNT(*) as c FROM users').first();
  if (row && Number(row.c) > 0) return;

  const now = new Date().toISOString();
  const coachCred = await hashPassword('210391');
  const studentCred = await hashPassword('1234');

  await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO users (id, username, email, name, role, password_hash, password_salt, phone, address, goal, level, streak_days, photo_url, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        'u-coach',
        'hsalinas',
        'hsalinas@profit.app',
        'Humberto Salinas',
        'coach',
        coachCred.hash,
        coachCred.salt,
        '+593 99 000 0001',
        'PROFIT Studio',
        'Dirección y programación',
        'Avanzado',
        18,
        '',
        now,
        now
      ),
    db
      .prepare(
        `INSERT OR IGNORE INTO users (id, username, email, name, role, password_hash, password_salt, phone, address, goal, level, streak_days, photo_url, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        'u-jperez',
        'jperez',
        'jperez@profit.app',
        'Juan Pérez',
        'student',
        studentCred.hash,
        studentCred.salt,
        '+593 99 123 4567',
        'Av. Principal 102',
        'Ganar músculo',
        'Intermedio',
        4,
        '',
        now,
        now
      ),
    db
      .prepare(
        `INSERT OR IGNORE INTO assignments (id, student_id, routine_id, date, coach_note, status, progress_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        'asg-seed-1',
        'u-jperez',
        'rt-upper-strength',
        now.slice(0, 10),
        'Controla la bajada 2 segundos en cada repetición.',
        'pending',
        '{}',
        now
      )
  ]);
}

async function getSession(request, db) {
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  if (!token || token.length < 16 || token.length > 256) return null;

  const hashed = await hashToken(token);
  let row = await db
    .prepare(
      `SELECT s.token, s.user_id, s.role, s.expires_at
       FROM sessions s
       WHERE s.token = ?`
    )
    .bind(hashed)
    .first();

  // Compatibilidad con sesiones legacy emitidas antes de token hashing
  if (!row) {
    row = await db
      .prepare(
        `SELECT s.token, s.user_id, s.role, s.expires_at
         FROM sessions s
         WHERE s.token = ?`
      )
      .bind(token)
      .first();
  }

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await db.prepare('DELETE FROM sessions WHERE token = ?').bind(row.token).run();
    return null;
  }
  return row;
}

async function createSession(db, userId, role) {
  const rawToken = randomToken(32);
  const hashed = await hashToken(rawToken);
  const now = new Date();
  const exp = new Date(now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await db
    .prepare('INSERT INTO sessions (token, user_id, role, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(hashed, userId, role, exp.toISOString(), now.toISOString())
    .run();
  // Limpieza oportuna de sesiones vencidas del usuario
  try {
    await db.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at < ?').bind(userId, now.toISOString()).run();
  } catch (_) {}
  return rawToken;
}

async function readJson(request, maxBytes = MAX_JSON_BYTES) {
  try {
    const cl = Number(request.headers.get('Content-Length') || 0);
    if (cl > maxBytes) return null;
    const text = await request.text();
    if (!text || text.length > maxBytes) return null;
    return JSON.parse(text);
  } catch (_) {
    return null;
  }
}

async function buildAutoUsername(db, fullName, fallbackEmail = '') {
  const clean = String(fullName || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  let base = '';
  if (parts.length >= 2) {
    base = `${parts[0][0]}${parts[parts.length - 1]}`;
  } else if (parts.length === 1) {
    base = parts[0];
  } else {
    base = String(fallbackEmail || 'user').split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '');
  }
  base = base.replace(/[^a-z0-9]/g, '').slice(0, 24) || 'usuario';
  let candidate = base;
  let suffix = 2;
  while (suffix < 100) {
    const exists = await db.prepare('SELECT id FROM users WHERE username = ?').bind(candidate).first();
    if (!exists) return candidate;
    candidate = `${base}${suffix++}`;
  }
  return `${base}${Date.now().toString(36).slice(-4)}`;
}

export async function onRequest(context) {
  const { request, env } = context;
  const db = env.DB;
  if (!db) {
    return json({ error: 'Base de datos D1 no configurada' }, 500);
  }

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method.toUpperCase();

  try {
    // 1. Health check (application/json confirma backend real)
    if (path === '/api/health' && method === 'GET') {
      return json({ ok: true, backend: 'cloudflare-d1', hash: 'PBKDF2-SHA256-100k' });
    }

    await ensureSeeded(db);
    await ensureRoleColumns(db);
    await ensureSecurityTables(db);

    // Protección CSRF (Origin check) en mutaciones de navegadores
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !isAllowedOrigin(request)) {
      await logSecurityEvent(db, 'csrf_blocked', request, '', path);
      return json({ error: 'Origen no autorizado' }, 403);
    }

    // 2. Registro público de cuenta (siempre rol 'student')
    if (path === '/api/auth/register' && method === 'POST') {
      const body = await readJson(request, 16384);
      if (!body) return json({ error: 'Solicitud inválida' }, 400);

      // Honeypot anti-bot
      if (body.website && String(body.website).trim() !== '') {
        await logSecurityEvent(db, 'bot_honeypot_register', request);
        return json({ error: 'No se pudo procesar el registro' }, 400);
      }

      const clientIp = getClientIp(request);
      const regIpKey = `reg:ip:${clientIp}`;
      const regRl = await getRateLimitStatus(db, regIpKey, 3600);
      if (regRl.blocked) {
        return json(
          { error: 'Demasiados registros recientes. Intenta más tarde.', retry_after: regRl.retryAfter },
          429,
          { 'Retry-After': String(regRl.retryAfter) }
        );
      }

      const turnstileOk = await verifyTurnstileIfConfigured(env, body.turnstile_token, clientIp, 'register', request.url);
      if (!turnstileOk) {
        return json({ error: 'Verificación anti-bot fallida. Recarga e intenta de nuevo.' }, 403);
      }

      const name = String(body.name || '').trim().slice(0, 100);
      const email = String(body.email || '').trim().toLowerCase().slice(0, 120);
      const phone = normalizePeruPhone(body.phone || '');
      const phoneDigits = phone.replace(/\D+/g, '');
      const rawUser = await buildAutoUsername(db, name, email);
      const password = String(body.password || '');
      const goal = String(body.goal || 'Tonificar y salud').trim().slice(0, 80);
      const level = String(body.level || 'Principiante').trim().slice(0, 40);

      if (name.length < 2) return json({ error: 'Ingresa tu nombre completo' }, 400);
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Ingresa un correo válido' }, 400);
      if (phoneDigits.length < 9) return json({ error: 'Ingresa un número de celular válido' }, 400);
      if (rawUser.length < 3) return json({ error: 'El usuario debe tener al menos 3 caracteres' }, 400);
      const pwErr = validateStrongPassword(password);
      if (pwErr) return json({ error: pwErr }, 400);

      const existing = await db
        .prepare('SELECT id FROM users WHERE email = ? OR username = ?')
        .bind(email, rawUser)
        .first();
      if (existing) {
        await registerRateLimitHit(db, regIpKey, 8, 3600, 1800);
        return json({ error: 'Ese correo o usuario ya está registrado' }, 409);
      }

      const id = uid('u');
      const now = new Date().toISOString();
      const { hash, salt } = await hashPassword(password);

      await db
        .prepare(
          `INSERT INTO users (id, username, email, name, role, coach_id, password_hash, password_salt, phone, address, goal, level, streak_days, photo_url, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'student', 'u-hsalinas', ?, ?, ?, '', ?, ?, 0, '', ?, ?)`
        )
        .bind(id, rawUser, email, name, hash, salt, phone, goal, level, now, now)
        .run();

      await registerRateLimitHit(db, regIpKey, 5, 3600, 3600);
      await logSecurityEvent(db, 'register_ok', request, id, email);
      const token = await createSession(db, id, 'student');
      const created = await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
      return json({ token, user: publicUser(created) }, 201);
    }

    // 3. Login con verificación PBKDF2-SHA256 + Rate Limiting progresivo + Auditoría
    if (path === '/api/auth/login' && method === 'POST') {
      const body = await readJson(request, 16384);
      if (!body) return json({ error: 'Solicitud inválida' }, 400);

      // Honeypot anti-bot
      if (body.website && String(body.website).trim() !== '') {
        await logSecurityEvent(db, 'bot_honeypot_login', request);
        return json({ error: 'Usuario o contraseña incorrectos' }, 401);
      }

      const identifier = String(body.email || body.username || '').trim().toLowerCase().slice(0, 120);
      const password = String(body.password || '');
      if (!identifier || !password) {
        return json({ error: 'Ingresa tu usuario y contraseña' }, 400);
      }
      if (password.length > 128) {
        return json({ error: 'Usuario o contraseña incorrectos' }, 401);
      }

      const clientIp = getClientIp(request);
      const ipKey = `login:ip:${clientIp}`;
      const acctKey = `login:acct:${await sha256Hex(identifier)}`;
      const [ipRl, acctRl] = await Promise.all([
        getRateLimitStatus(db, ipKey, 900),
        getRateLimitStatus(db, acctKey, 900)
      ]);
      if (ipRl.blocked || acctRl.blocked) {
        const retryAfter = Math.max(ipRl.retryAfter, acctRl.retryAfter, 60);
        const mins = Math.ceil(retryAfter / 60);
        await logSecurityEvent(db, 'login_locked', request, '', identifier);
        return json(
          { error: `Demasiados intentos fallidos. Espera ${mins} min e inténtalo de nuevo.`, retry_after: retryAfter },
          429,
          { 'Retry-After': String(retryAfter) }
        );
      }

      const turnstileOk = await verifyTurnstileIfConfigured(env, body.turnstile_token, clientIp, 'login', request.url);
      if (!turnstileOk) {
        return json({ error: 'Verificación anti-bot fallida. Recarga e intenta de nuevo.' }, 403);
      }

      const userRow = await db
        .prepare('SELECT * FROM users WHERE email = ? OR username = ?')
        .bind(identifier, identifier)
        .first();

      if (!userRow) {
        // Coste equivalente para evitar enumeración por tiempo
        await hashPassword(password);
        await Promise.all([
          registerRateLimitHit(db, ipKey, 15, 900, 900),
          registerRateLimitHit(db, acctKey, 5, 900, 900)
        ]);
        await logSecurityEvent(db, 'login_fail', request, '', identifier);
        return json({ error: 'Usuario o contraseña incorrectos' }, 401);
      }

      const ok = await verifyPassword(password, userRow.password_hash, userRow.password_salt);
      if (!ok) {
        const [, acctHit] = await Promise.all([
          registerRateLimitHit(db, ipKey, 15, 900, 900),
          registerRateLimitHit(db, acctKey, 5, 900, 900)
        ]);
        await logSecurityEvent(db, acctHit.locked ? 'login_locked' : 'login_fail', request, userRow.id, identifier);
        if (acctHit.locked) {
          const mins = Math.ceil(acctHit.retryAfter / 60);
          return json(
            { error: `Cuenta bloqueada temporalmente por seguridad. Espera ${mins} min.`, retry_after: acctHit.retryAfter },
            429,
            { 'Retry-After': String(acctHit.retryAfter) }
          );
        }
        return json({ error: 'Usuario o contraseña incorrectos' }, 401);
      }

      await clearRateLimit(db, acctKey);
      await logSecurityEvent(db, 'login_ok', request, userRow.id, userRow.username);
      const token = await createSession(db, userRow.id, userRow.role);
      return json({ token, user: publicUser(userRow) });
    }

    // 4. Logout
    if (path === '/api/auth/logout' && method === 'POST') {
      const session = await getSession(request, db);
      if (session) {
        await db.prepare('DELETE FROM sessions WHERE token = ?').bind(session.token).run();
        await logSecurityEvent(db, 'logout', request, session.user_id);
      }
      return json({ ok: true });
    }

    // A partir de aquí, todas las rutas requieren sesión autenticada
    const session = await getSession(request, db);
    if (!session) {
      return json({ error: 'No autenticado' }, 401);
    }

    // 5. Cambio de contraseña propio (alumno o coach)
    if (path === '/api/auth/change-password' && method === 'POST') {
      const body = await readJson(request, 16384);
      if (!body) return json({ error: 'Solicitud inválida' }, 400);

      const cpKey = `cp:u:${session.user_id}`;
      const cpRl = await getRateLimitStatus(db, cpKey, 900);
      if (cpRl.blocked) {
        return json(
          { error: 'Demasiados intentos. Espera unos minutos antes de reintentar.', retry_after: cpRl.retryAfter },
          429,
          { 'Retry-After': String(cpRl.retryAfter) }
        );
      }

      const currentPassword = String(body.current_password || '');
      const newPassword = String(body.new_password || '');
      const pwErr = validateStrongPassword(newPassword);
      if (pwErr) return json({ error: pwErr }, 400);

      const userRow = await db.prepare('SELECT * FROM users WHERE id = ?').bind(session.user_id).first();
      if (!userRow) return json({ error: 'Usuario no encontrado' }, 404);

      const ok = await verifyPassword(currentPassword, userRow.password_hash, userRow.password_salt);
      if (!ok) {
        await registerRateLimitHit(db, cpKey, 5, 900, 900);
        await logSecurityEvent(db, 'password_change_fail', request, session.user_id);
        return json({ error: 'La contraseña actual no es correcta' }, 403);
      }

      const { hash, salt } = await hashPassword(newPassword);
      const now = new Date().toISOString();
      await db
        .prepare('UPDATE users SET password_hash = ?, password_salt = ?, must_change_password = 0, updated_at = ? WHERE id = ?')
        .bind(hash, salt, now, session.user_id)
        .run();

      // Revoca otras sesiones activas por seguridad
      await db
        .prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?')
        .bind(session.user_id, session.token)
        .run();

      await clearRateLimit(db, cpKey);
      await clearRateLimit(db, `login:acct:${await sha256Hex(String(userRow.email || '').toLowerCase())}`);
      await clearRateLimit(db, `login:acct:${await sha256Hex(String(userRow.username || '').toLowerCase())}`);
      await logSecurityEvent(db, 'password_changed', request, session.user_id);
      return json({ ok: true, message: 'Contraseña actualizada correctamente' });
    }

    // 5c. Restablecer contraseña de alumno o asistente (EXCLUSIVO Admin general: Coach Humberto)
    const adminResetMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/reset-password$/);
    if (adminResetMatch && method === 'POST') {
      if (!isAdminRole(session.role)) {
        return json({ error: 'Solo el administrador general puede restablecer contraseñas' }, 403);
      }
      const targetId = decodeURIComponent(adminResetMatch[1]);
      const targetRow = await db.prepare('SELECT id, username, email, name, role FROM users WHERE id = ?').bind(targetId).first();
      if (!targetRow) return json({ error: 'Usuario no encontrado' }, 404);

      const body = await readJson(request, 16384);
      if (!body) return json({ error: 'Solicitud inválida' }, 400);
      const newPassword = String(body.new_password || '');
      if (newPassword.length < 4 || newPassword.length > 128) {
        return json({ error: 'La contraseña debe tener entre 4 y 128 caracteres' }, 400);
      }

      const { hash, salt } = await hashPassword(newPassword);
      const now = new Date().toISOString();
      await db
        .prepare('UPDATE users SET password_hash = ?, password_salt = ?, must_change_password = 1, updated_at = ? WHERE id = ?')
        .bind(hash, salt, now, targetId)
        .run();

      // Revoca sesiones activas del usuario y limpia posibles bloqueos de login
      await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(targetId).run();
      await clearRateLimit(db, `login:acct:${await sha256Hex(String(targetRow.email || '').toLowerCase())}`);
      await clearRateLimit(db, `login:acct:${await sha256Hex(String(targetRow.username || '').toLowerCase())}`);
      await logSecurityEvent(db, 'admin_password_reset', request, session.user_id, `target:${targetRow.username}`);
      return json({ ok: true, message: `Contraseña actualizada para ${targetRow.name}` });
    }

    // 5b. Registro de eventos de seguridad (solo Admin general)
    if (path === '/api/security/events' && method === 'GET') {
      if (!isAdminRole(session.role)) {
        return json({ error: 'Solo el administrador puede ver los registros de seguridad' }, 403);
      }
      const evRes = await db
        .prepare('SELECT id, event, user_id, ip, detail, created_at FROM security_events ORDER BY created_at DESC LIMIT 50')
        .all()
        .catch(() => ({ results: [] }));
      return json({ events: evRes.results || [] });
    }

    // 6. Bootstrap (RBAC estricto)
    if (path === '/api/bootstrap' && method === 'GET') {
      const currentRow = await db.prepare('SELECT * FROM users WHERE id = ?').bind(session.user_id).first();
      if (!currentRow) return json({ error: 'Sesión inválida' }, 401);

      const msgsRes = await db
        .prepare('SELECT * FROM (SELECT * FROM messages WHERE sender_id = ? OR recipient_id = ? ORDER BY created_at DESC LIMIT 200) ORDER BY created_at ASC')
        .bind(session.user_id, session.user_id)
        .all();
      const mappedMsgs = (msgsRes.results || []).map((m) => ({
        id: m.id,
        from_id: m.sender_id,
        to_id: m.recipient_id,
        text: m.body,
        read: Boolean(m.read),
        created_at: (m.created_at || '').slice(11, 16) || m.created_at,
        created_iso: m.created_at
      }));

      const customRtRes = await db.prepare('SELECT * FROM custom_routines ORDER BY created_at DESC LIMIT 100').all().catch(() => ({ results: [] }));
      const mappedCustomRoutines = (customRtRes.results || []).map((r) => {
        let items = [];
        try { items = JSON.parse(r.items_json || '[]'); } catch (_) {}
        const exerciseIds = items.map((it) => it.id).filter(Boolean);
        const meta = {};
        items.forEach((it) => {
          if (it && it.id) {
            meta[it.id] = {
              sets: it.sets || 3,
              reps: it.reps || '10-12',
              rest: it.rest || '60s'
            };
          }
        });
        return {
          id: r.id,
          title: r.title,
          focus: r.focus || 'Plan personalizado por tu coach',
          home: false,
          duration_min: Number(r.duration_min) || 45,
          difficulty: r.level || 'Intermedio',
          description: `Rutina personalizada asignada por tu entrenador (${exerciseIds.length} ejercicios).`,
          target_muscles: [],
          benefits: [],
          exercises: exerciseIds,
          exercise_meta: meta,
          created_by: r.coach_id,
          is_custom: true
        };
      });

      await ensureSubscriptionsTable(db);
      await ensureNutritionTable(db);
      await checkAndSendSubscriptionReminders(db);
      const todayLima = localTodayLima();
      const alertTypesSql = "('workout_completed', 'attendance', 'achievement', 'recovery_completed')";

      if (session.role === 'coach') {
        const usersRes = await db.prepare('SELECT * FROM users ORDER BY created_at DESC').all();
        const myStudentIds = new Set(
          (usersRes.results || [])
            .filter((u) => u.role === 'student' && (!u.coach_id || u.coach_id === session.user_id))
            .map((u) => u.id)
        );
        const asgRes = await db.prepare('SELECT * FROM assignments ORDER BY created_at DESC').all();
        const notifRes = await db.prepare(`SELECT * FROM notifications WHERE type IN ${alertTypesSql} ORDER BY created_at DESC LIMIT 80`).all();
        const myNotifs = (notifRes.results || [])
          .filter((n) => n.user_id === session.user_id || (n.type === 'workout_completed' && myStudentIds.has(n.user_id)))
          .map((n) => ({ ...n, read: Boolean(n.read) }));
        const subsRes = await db.prepare('SELECT * FROM subscriptions ORDER BY end_date ASC').all().catch(() => ({ results: [] }));
        const nutRes = await db.prepare('SELECT * FROM nutrition_daily WHERE date = ?').bind(todayLima).all().catch(() => ({ results: [] }));
        return json({
          user: publicUser(currentRow),
          users: (usersRes.results || []).map(publicUser),
          assignments: (asgRes.results || []).map(parseAssignment),
          custom_routines: mappedCustomRoutines,
          subscriptions: subsRes.results || [],
          nutrition_today: nutRes.results || [],
          notifications: myNotifs,
          messages: mappedMsgs
        });
      }

      if (session.role === 'assistant') {
        const usersRes = await db.prepare("SELECT * FROM users WHERE role = 'student' AND coach_id = ? ORDER BY created_at DESC").bind(session.user_id).all();
        const myStudents = (usersRes.results || []).map(publicUser);
        const myStudentIds = new Set(myStudents.map((u) => u.id));
        const asgRes = await db.prepare('SELECT * FROM assignments ORDER BY created_at DESC').all();
        const myAsgs = (asgRes.results || []).filter((a) => myStudentIds.has(a.student_id)).map(parseAssignment);
        const notifRes = await db.prepare(`SELECT * FROM notifications WHERE type IN ${alertTypesSql} ORDER BY created_at DESC LIMIT 80`).all();
        const myNotifs = (notifRes.results || [])
          .filter((n) => n.user_id === session.user_id || (n.type === 'workout_completed' && myStudentIds.has(n.user_id)))
          .map((n) => ({ ...n, read: Boolean(n.read) }));
        const nutRes = await db.prepare('SELECT * FROM nutrition_daily WHERE date = ?').bind(todayLima).all().catch(() => ({ results: [] }));
        const myNut = (nutRes.results || []).filter((n) => myStudentIds.has(n.user_id));
        // El entrenador asistente NO recibe datos de suscripciones ni cobranza
        return json({
          user: publicUser(currentRow),
          users: [publicUser(currentRow), ...myStudents],
          assignments: myAsgs,
          custom_routines: mappedCustomRoutines,
          subscriptions: [],
          nutrition_today: myNut,
          notifications: myNotifs,
          messages: mappedMsgs
        });
      }

      const assignedCoachId = currentRow.coach_id || 'u-hsalinas';
      const coachRes = (await db.prepare('SELECT * FROM users WHERE id = ?').bind(assignedCoachId).first())
        || (await db.prepare("SELECT * FROM users WHERE role = 'coach' ORDER BY created_at ASC LIMIT 1").first());
      const asgRes = await db
        .prepare('SELECT * FROM assignments WHERE student_id = ? ORDER BY created_at DESC')
        .bind(session.user_id)
        .all();
      const notifRes = await db
        .prepare("SELECT * FROM notifications WHERE user_id = ? AND type IN ('routine_assigned', 'subscription_expiring') ORDER BY created_at DESC LIMIT 30")
        .bind(session.user_id)
        .all();
      const mySub = await db
        .prepare('SELECT * FROM subscriptions WHERE student_id = ?')
        .bind(session.user_id)
        .first()
        .catch(() => null);
      const myNut = await db
        .prepare('SELECT * FROM nutrition_daily WHERE user_id = ? AND date = ?')
        .bind(session.user_id, todayLima)
        .first()
        .catch(() => null);
      const visibleUsers = [publicUser(currentRow)];
      if (coachRes && coachRes.id !== currentRow.id) visibleUsers.push(publicUser(coachRes));
      return json({
        user: publicUser(currentRow),
        users: visibleUsers,
        assignments: (asgRes.results || []).map(parseAssignment),
        custom_routines: mappedCustomRoutines,
        subscriptions: mySub ? [mySub] : [],
        nutrition_today: myNut ? [myNut] : [],
        notifications: (notifRes.results || []).map((n) => ({ ...n, read: Boolean(n.read) })),
        messages: mappedMsgs
      });
    }

    // 7. Editar perfil propio (alumno) o cualquier alumno (coach)
    const userMatch = path.match(/^\/api\/users\/([^/]+)$/);
    if (userMatch && method === 'PUT') {
      const targetId = decodeURIComponent(userMatch[1]);
      if (session.role !== 'coach' && targetId !== session.user_id) {
        return json({ error: 'Solo puedes modificar tu propio perfil' }, 403);
      }

      const existing = await db.prepare('SELECT * FROM users WHERE id = ?').bind(targetId).first();
      if (!existing) return json({ error: 'Usuario no encontrado' }, 404);

      const body = await readJson(request);
      if (!body) return json({ error: 'Solicitud inválida' }, 400);

      const name = String(body.name ?? existing.name).trim();
      const email = String(body.email ?? existing.email).trim().toLowerCase();
      const phone = normalizePeruPhone(body.phone ?? existing.phone ?? '').slice(0, 40);
      const address = String(body.address ?? existing.address ?? '').trim().slice(0, 160);
      const photoUrl = typeof body.photo_url === 'string' && body.photo_url.length < 400000 ? body.photo_url : existing.photo_url;
      const goal = session.role === 'coach' ? String(body.goal ?? existing.goal).trim().slice(0, 80) : existing.goal;
      const level = session.role === 'coach' ? String(body.level ?? existing.level).trim().slice(0, 40) : existing.level;

      if (name.length < 2) return json({ error: 'Nombre demasiado corto' }, 400);
      if (!email || !email.includes('@')) return json({ error: 'Correo inválido' }, 400);

      const dup = await db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').bind(email, targetId).first();
      if (dup) return json({ error: 'Ese correo ya está en uso por otra cuenta' }, 409);

      const now = new Date().toISOString();
      await db
        .prepare(
          `UPDATE users
           SET name = ?, email = ?, phone = ?, address = ?, photo_url = ?, goal = ?, level = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(name, email, phone, address, photoUrl, goal, level, now, targetId)
        .run();

      const updated = await db.prepare('SELECT * FROM users WHERE id = ?').bind(targetId).first();
      return json(publicUser(updated));
    }

    // 8. Crear alumno (solo Coach)
    if (path === '/api/clients' && method === 'POST') {
      if (session.role !== 'coach') {
        return json({ error: 'Solo el entrenador puede crear alumnos' }, 403);
      }
      const body = await readJson(request);
      if (!body) return json({ error: 'Solicitud inválida' }, 400);

      const name = String(body.name || '').trim();
      const email = String(body.email || '').trim().toLowerCase();
      const rawUser = await buildAutoUsername(db, name, email);
      const password = String(body.password || 'profit123');
      const goal = String(body.goal || 'Tonificar y salud').trim();
      const level = String(body.level || 'Intermedio').trim();

      if (name.length < 2 || !email.includes('@')) {
        return json({ error: 'Nombre y correo son obligatorios' }, 400);
      }

      const dup = await db.prepare('SELECT id FROM users WHERE email = ? OR username = ?').bind(email, rawUser).first();
      if (dup) return json({ error: 'Ya existe un usuario con ese correo o usuario' }, 409);

      const id = uid('u');
      const now = new Date().toISOString();
      const { hash, salt } = await hashPassword(password);

      await db
        .prepare(
          `INSERT INTO users (id, username, email, name, role, coach_id, password_hash, password_salt, phone, address, goal, level, streak_days, photo_url, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'student', 'u-hsalinas', ?, ?, ?, ?, ?, ?, 0, '', ?, ?)`
        )
        .bind(id, rawUser, email, name, hash, salt, normalizePeruPhone(body.phone || ''), String(body.address || ''), goal, level, now, now)
        .run();

      const created = await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
      return json(publicUser(created), 201);
    }

    // 8b. Eliminar alumno (solo Coach)
    const delClientMatch = path.match(/^\/api\/clients\/([^/]+)$/);
    if (delClientMatch && method === 'DELETE') {
      if (session.role !== 'coach') {
        return json({ error: 'Solo el entrenador puede eliminar alumnos' }, 403);
      }
      const targetId = decodeURIComponent(delClientMatch[1]);
      if (targetId === session.user_id) {
        return json({ error: 'No puedes eliminar tu propia cuenta de entrenador' }, 400);
      }
      await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(targetId).run();
      await db.prepare('DELETE FROM assignments WHERE student_id = ?').bind(targetId).run();
      await db.prepare('DELETE FROM users WHERE id = ?').bind(targetId).run();
      return json({ ok: true });
    }

    // 8c. Gestionar privilegios y entrenador asignado (EXCLUSIVO Administrador: Humberto Salinas)
    const accessMatch = path.match(/^\/api\/users\/([^/]+)\/access$/);
    if (accessMatch && method === 'PUT') {
      if (!isAdminRole(session.role)) {
        return json({ error: 'Solo el administrador general puede gestionar privilegios' }, 403);
      }
      const targetId = decodeURIComponent(accessMatch[1]);
      if (targetId === session.user_id) {
        return json({ error: 'No puedes cambiar los privilegios del administrador principal' }, 400);
      }
      const target = await db.prepare('SELECT * FROM users WHERE id = ?').bind(targetId).first();
      if (!target) return json({ error: 'Usuario no encontrado' }, 404);
      if (target.role === 'coach') {
        return json({ error: 'No se pueden modificar los privilegios de otro administrador' }, 400);
      }

      const body = (await readJson(request)) || {};
      const nextRole = body.role === 'assistant' ? 'assistant' : body.role === 'student' ? 'student' : target.role;
      let nextCoachId = body.coach_id !== undefined ? String(body.coach_id || '').trim() : (target.coach_id || 'u-hsalinas');
      if (nextRole === 'assistant') {
        nextCoachId = '';
      } else if (!nextCoachId) {
        nextCoachId = 'u-hsalinas';
      }
      const now = new Date().toISOString();
      await db
        .prepare('UPDATE users SET role = ?, coach_id = ?, updated_at = ? WHERE id = ?')
        .bind(nextRole, nextCoachId, now, targetId)
        .run();
      // Si cambió de rol, actualizar sus sesiones activas para que aplique de inmediato
      await db
        .prepare('UPDATE sessions SET role = ? WHERE user_id = ?')
        .bind(nextRole, targetId)
        .run();

      const updated = await db.prepare('SELECT * FROM users WHERE id = ?').bind(targetId).first();
      return json(publicUser(updated));
    }

    // 9. Asignar rutina (Admin y Entrenador asistente para sus propios alumnos)
    if ((path === '/api/assign' || path === '/api/assignments') && method === 'POST') {
      if (!isCoachLikeRole(session.role)) {
        return json({ error: 'Solo el entrenador puede asignar rutinas' }, 403);
      }
      const body = await readJson(request);
      if (!body || !body.student_id || (!body.routine_id && !body.custom_routine)) {
        return json({ error: 'Alumno y rutina o plan personalizado son obligatorios' }, 400);
      }
      const student = await db.prepare('SELECT id, name, coach_id FROM users WHERE id = ?').bind(body.student_id).first();
      if (!student) return json({ error: 'Alumno no encontrado' }, 404);
      if (session.role === 'assistant' && student.coach_id !== session.user_id) {
        return json({ error: 'Solo puedes asignar rutinas a tus alumnos asignados' }, 403);
      }
      const id = uid('asg');
      const now = new Date().toISOString();
      const dateStr = String(body.assigned_date || body.date || now.slice(0, 10));

      let routineId = String(body.routine_id || '').trim();
      let rtTitle = String(body.routine_title || 'Nueva rutina').trim();

      if (body.custom_routine && typeof body.custom_routine === 'object') {
        const cr = body.custom_routine;
        const cleanTitle = String(cr.title || '').trim();
        const items = Array.isArray(cr.items) ? cr.items.filter((it) => it && it.id) : [];
        if (cleanTitle.length < 2) {
          return json({ error: 'Escribe un título para el plan personalizado' }, 400);
        }
        if (!items.length) {
          return json({ error: 'Agrega al menos un ejercicio al plan' }, 400);
        }
        routineId = uid('rt-custom');
        rtTitle = cleanTitle;
        await db
          .prepare(
            `INSERT INTO custom_routines (id, coach_id, title, focus, level, duration_min, items_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            routineId,
            session.user_id,
            cleanTitle.slice(0, 120),
            String(cr.focus || 'Plan personalizado').trim().slice(0, 120),
            String(cr.level || 'Intermedio').trim().slice(0, 40),
            Math.max(10, Math.min(240, Number(cr.duration_min) || 45)),
            JSON.stringify(items.map((it) => ({
              id: String(it.id),
              sets: Math.max(1, Math.min(20, Number(it.sets) || 3)),
              reps: String(it.reps || '10-12').trim().slice(0, 20),
              rest: String(it.rest || '60s').trim().slice(0, 20)
            }))),
            now
          )
          .run();
      }

      await db
        .prepare(
          `INSERT INTO assignments (id, student_id, routine_id, date, coach_note, status, progress_json, created_at)
           VALUES (?, ?, ?, ?, ?, 'pending', '{}', ?)`
        )
        .bind(id, body.student_id, routineId, dateStr, String(body.coach_note || ''), now)
        .run();

      // Notificación + mensaje automático en el chat para el alumno
      const noteText = String(body.coach_note || '').trim();
      const autoMsgText = noteText
        ? `Nueva rutina asignada: ${rtTitle} — ${noteText} [[routine:${routineId}|${rtTitle}]]`
        : `Nueva rutina asignada: ${rtTitle}. Ya está lista para entrenar. [[routine:${routineId}|${rtTitle}]]`;

      await db
        .prepare(
          'INSERT INTO notifications (id, user_id, type, title, body, read, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)'
        )
        .bind(uid('ntf'), body.student_id, 'routine_assigned', `Nueva rutina: ${rtTitle}`, noteText || 'Ya disponible en Mi rutina.', now)
        .run();

      await db
        .prepare(
          'INSERT INTO messages (id, sender_id, recipient_id, body, read, created_at) VALUES (?, ?, ?, ?, 0, ?)'
        )
        .bind(uid('msg'), session.user_id, body.student_id, autoMsgText, now)
        .run();

      const row = await db.prepare('SELECT * FROM assignments WHERE id = ?').bind(id).first();
      const out = parseAssignment(row);
      out.assigned_date = out.date;
      out.student_name = student.name;
      out.progress_pct = 0;
      return json(out, 201);
    }

    // 10. Completar rutina — soporta /api/complete y /api/assignments/:id/complete
    const compMatch = path.match(/^\/api\/assignments\/([^/]+)\/complete$/);
    if ((path === '/api/complete' || compMatch) && method === 'POST') {
      const body = (await readJson(request)) || {};
      const asgId = compMatch ? decodeURIComponent(compMatch[1]) : String(body.assignment_id || '');
      const row = await db.prepare('SELECT * FROM assignments WHERE id = ?').bind(asgId).first();
      if (!row) return json({ error: 'Asignación no encontrada' }, 404);
      if (session.role !== 'coach' && row.student_id !== session.user_id) {
        return json({ error: 'No autorizado' }, 403);
      }

      const now = new Date().toISOString();
      await db
        .prepare("UPDATE assignments SET status = 'completed', progress_json = ?, completed_at = ? WHERE id = ?")
        .bind(JSON.stringify(body.progress || {}), now, asgId)
        .run();

      const student = await db.prepare('SELECT name, coach_id FROM users WHERE id = ?').bind(row.student_id).first();
      await db
        .prepare('UPDATE users SET streak_days = streak_days + 1, updated_at = ? WHERE id = ?')
        .bind(now, row.student_id)
        .run();

      const assignedCoachId = student?.coach_id && String(student.coach_id).trim() ? String(student.coach_id).trim() : 'u-hsalinas';
      const notifId = uid('ntf');
      const rtTitle = String(body.routine_title || row.routine_title || '').trim();
      const rawNote = String(body.student_note || body.note || '').trim();
      const notifTitle = rtTitle
        ? `${student?.name || 'Alumno'} completó: ${rtTitle}`
        : `${student?.name || 'Alumno'} completó su rutina`;
      const notifBody = rawNote || 'Sesión finalizada correctamente.';
      await db
        .prepare(
          'INSERT INTO notifications (id, user_id, type, title, body, read, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)'
        )
        .bind(
          notifId,
          assignedCoachId,
          'workout_completed',
          notifTitle,
          notifBody,
          now
        )
        .run();

      return json({
        id: notifId,
        assignment_id: asgId,
        student_id: row.student_id,
        student_name: student?.name || 'Alumno',
        duration_min: Number(body.duration_min || 45),
        total_volume_kg: Number(body.total_volume_kg || 0),
        perceived_effort: Number(body.perceived_effort || 7),
        student_note: notifBody,
        completed_at: now,
        read: false
      });
    }

    // 11. Marcar notificaciones leídas (Admin y Asistente para sus alumnos)
    const readOneMatch = path.match(/^\/api\/notifications\/([^/]+)\/read$/);
    if (readOneMatch && method === 'POST') {
      if (!isCoachLikeRole(session.role)) return json({ ok: true });
      await db.prepare('UPDATE notifications SET read = 1 WHERE id = ?').bind(decodeURIComponent(readOneMatch[1])).run();
      return json({ ok: true });
    }
    if ((path === '/api/notifications/read' || path === '/api/notifications/read-all') && method === 'POST') {
      if (!isCoachLikeRole(session.role)) {
        await db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').bind(session.user_id).run();
        return json({ ok: true });
      }
      await db.prepare(
        "UPDATE notifications SET read = 1 WHERE user_id = ? OR (type = 'workout_completed' AND user_id IN (SELECT id FROM users WHERE coach_id = ?))"
      ).bind(session.user_id, session.user_id).run();
      return json({ ok: true });
    }

    // 12. Mensajería bidireccional Coach ↔ Alumno en D1
    if (path === '/api/messages' && method === 'GET') {
      const msgsRes = await db
        .prepare('SELECT * FROM (SELECT * FROM messages WHERE sender_id = ? OR recipient_id = ? ORDER BY created_at DESC LIMIT 200) ORDER BY created_at ASC')
        .bind(session.user_id, session.user_id)
        .all();
      const mapped = (msgsRes.results || []).map((m) => ({
        id: m.id,
        from_id: m.sender_id,
        to_id: m.recipient_id,
        text: m.body,
        read: Boolean(m.read),
        created_at: (m.created_at || '').slice(11, 16) || m.created_at,
        created_iso: m.created_at
      }));
      return json(mapped);
    }

    if (path === '/api/messages' && method === 'POST') {
      const body = await readJson(request);
      if (!body || !body.to_id || !String(body.text || '').trim()) {
        return json({ error: 'Destinatario y mensaje son obligatorios' }, 400);
      }
      const id = uid('msg');
      const now = new Date().toISOString();
      const text = String(body.text).trim().slice(0, 1200);
      await db
        .prepare('INSERT INTO messages (id, sender_id, recipient_id, body, read, created_at) VALUES (?, ?, ?, ?, 0, ?)')
        .bind(id, session.user_id, String(body.to_id), text, now)
        .run();
      return json(
        {
          id,
          from_id: session.user_id,
          to_id: String(body.to_id),
          text,
          read: false,
          created_at: now.slice(11, 16),
          created_iso: now
        },
        201
      );
    }

    if (path === '/api/messages/read' && method === 'POST') {
      const body = (await readJson(request)) || {};
      if (body.peer_id) {
        await db
          .prepare('UPDATE messages SET read = 1 WHERE recipient_id = ? AND sender_id = ?')
          .bind(session.user_id, String(body.peer_id))
          .run();
      }
      return json({ ok: true });
    }

    // 13. Gestión de suscripciones / matrículas de alumnos
    if (path === '/api/subscriptions' && method === 'GET') {
      await ensureSubscriptionsTable(db);
      await checkAndSendSubscriptionReminders(db);
      if (session.role === 'coach') {
        const res = await db.prepare('SELECT * FROM subscriptions ORDER BY end_date ASC').all();
        return json(res.results || []);
      }
      const mine = await db.prepare('SELECT * FROM subscriptions WHERE student_id = ?').bind(session.user_id).first();
      return json(mine ? [mine] : []);
    }

    if (path === '/api/subscriptions' && method === 'POST') {
      if (session.role !== 'coach') return json({ error: 'Solo el entrenador puede gestionar suscripciones' }, 403);
      await ensureSubscriptionsTable(db);
      const body = await readJson(request);
      if (!body || !body.student_id) return json({ error: 'Selecciona un alumno' }, 400);

      const studentId = String(body.student_id).trim();
      const student = await db.prepare('SELECT id, name FROM users WHERE id = ?').bind(studentId).first();
      if (!student) return json({ error: 'Alumno no encontrado' }, 404);

      const planName = String(body.plan_name || 'Mensual').trim().slice(0, 60) || 'Mensual';
      const durationDays = Math.max(1, Math.min(730, Number(body.duration_days) || 30));
      const amount = Math.max(0, Number(body.amount) || 0);
      const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.start_date || '')) ? String(body.start_date) : localTodayLima();
      const paidDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.paid_date || '')) ? String(body.paid_date) : startDate;
      const endDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.end_date || '')) ? String(body.end_date) : addDaysIso(startDate, durationDays);
      const notes = String(body.notes || '').trim().slice(0, 300);
      const nowIso = new Date().toISOString();

      const existing = await db.prepare('SELECT * FROM subscriptions WHERE student_id = ?').bind(studentId).first();
      if (existing) {
        const resetFlags = existing.end_date !== endDate;
        await db
          .prepare(
            `UPDATE subscriptions
             SET plan_name = ?, duration_days = ?, amount = ?, paid_date = ?, start_date = ?, end_date = ?, notes = ?,
                 notified_10d_for = ?, notified_3d_for = ?, updated_at = ?
             WHERE student_id = ?`
          )
          .bind(
            planName,
            durationDays,
            amount,
            paidDate,
            startDate,
            endDate,
            notes,
            resetFlags ? '' : existing.notified_10d_for || '',
            resetFlags ? '' : existing.notified_3d_for || '',
            nowIso,
            studentId
          )
          .run();
      } else {
        await db
          .prepare(
            `INSERT INTO subscriptions (id, student_id, plan_name, duration_days, amount, paid_date, start_date, end_date, notes, notified_10d_for, notified_3d_for, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', ?)`
          )
          .bind(uid('sub'), studentId, planName, durationDays, amount, paidDate, startDate, endDate, notes, nowIso)
          .run();
      }

      await checkAndSendSubscriptionReminders(db);
      const saved = await db.prepare('SELECT * FROM subscriptions WHERE student_id = ?').bind(studentId).first();
      return json(saved, 200);
    }

    const renewSubMatch = path.match(/^\/api\/subscriptions\/([^/]+)\/renew$/);
    if (renewSubMatch && method === 'POST') {
      if (session.role !== 'coach') return json({ error: 'Solo el entrenador puede renovar suscripciones' }, 403);
      await ensureSubscriptionsTable(db);
      const studentId = decodeURIComponent(renewSubMatch[1]);
      const body = (await readJson(request)) || {};
      const existing = await db.prepare('SELECT * FROM subscriptions WHERE student_id = ?').bind(studentId).first();
      const today = localTodayLima();
      const durationDays = Math.max(1, Math.min(730, Number(body.duration_days || existing?.duration_days) || 30));
      const baseStart = existing && existing.end_date && existing.end_date >= today ? existing.end_date : today;
      const newEnd = addDaysIso(baseStart, durationDays);
      const nowIso = new Date().toISOString();

      if (existing) {
        await db
          .prepare(
            `UPDATE subscriptions
             SET paid_date = ?, start_date = ?, end_date = ?, duration_days = ?, amount = ?,
                 notified_10d_for = '', notified_3d_for = '', updated_at = ?
             WHERE student_id = ?`
          )
          .bind(
            today,
            baseStart,
            newEnd,
            durationDays,
            body.amount !== undefined ? Math.max(0, Number(body.amount) || 0) : existing.amount,
            nowIso,
            studentId
          )
          .run();
      } else {
        await db
          .prepare(
            `INSERT INTO subscriptions (id, student_id, plan_name, duration_days, amount, paid_date, start_date, end_date, notes, notified_10d_for, notified_3d_for, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', '', '', ?)`
          )
          .bind(uid('sub'), studentId, String(body.plan_name || 'Mensual'), durationDays, Math.max(0, Number(body.amount) || 0), today, today, newEnd, nowIso)
          .run();
      }

      const saved = await db.prepare('SELECT * FROM subscriptions WHERE student_id = ?').bind(studentId).first();
      return json(saved, 200);
    }

    const delSubMatch = path.match(/^\/api\/subscriptions\/([^/]+)$/);
    if (delSubMatch && method === 'DELETE') {
      if (session.role !== 'coach') return json({ error: 'No autorizado' }, 403);
      await ensureSubscriptionsTable(db);
      await db.prepare('DELETE FROM subscriptions WHERE student_id = ?').bind(decodeURIComponent(delSubMatch[1])).run();
      return json({ ok: true });
    }

    // 14. Sincronización de nutrición diaria Alumno ↔ Panel del Coach
    if (path === '/api/nutrition/sync' && method === 'POST') {
      await ensureNutritionTable(db);
      const body = (await readJson(request)) || {};
      const todayLima = localTodayLima();
      const nowIso = new Date().toISOString();
      const existing = await db
        .prepare('SELECT goal_kcal, goal_protein_g FROM nutrition_daily WHERE user_id = ? AND date = ?')
        .bind(session.user_id, todayLima)
        .first();
      const prevGoal = existing || (await db.prepare('SELECT goal_kcal, goal_protein_g FROM nutrition_daily WHERE user_id = ? ORDER BY date DESC LIMIT 1').bind(session.user_id).first());
      const goalKcal = Number(prevGoal?.goal_kcal) || 2200;
      const goalProt = Number(prevGoal?.goal_protein_g) || 140;

      const cleanMeals = Array.isArray(body.meals)
        ? body.meals.slice(0, 40).map((m) => ({
            name: String(m?.name || 'Comida').trim().slice(0, 80),
            k: Math.max(0, Math.round(Number(m?.k) || 0)),
            p: Math.max(0, Math.round(Number(m?.p) || 0)),
            c: Math.max(0, Math.round(Number(m?.c) || 0)),
            f: Math.max(0, Math.round(Number(m?.f) || 0)),
            time: String(m?.time || '').slice(0, 12)
          }))
        : [];
      const mealsJson = JSON.stringify(cleanMeals);

      await db
        .prepare(
          `INSERT INTO nutrition_daily (user_id, date, kcal, protein_g, carbs_g, fat_g, water_ml, foods_count, goal_kcal, goal_protein_g, meals_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id, date) DO UPDATE SET
             kcal = excluded.kcal,
             protein_g = excluded.protein_g,
             carbs_g = excluded.carbs_g,
             fat_g = excluded.fat_g,
             water_ml = excluded.water_ml,
             foods_count = excluded.foods_count,
             meals_json = excluded.meals_json,
             updated_at = excluded.updated_at`
        )
        .bind(
          session.user_id,
          todayLima,
          Math.max(0, Math.round(Number(body.kcal) || 0)),
          Math.max(0, Math.round(Number(body.protein_g) || 0)),
          Math.max(0, Math.round(Number(body.carbs_g) || 0)),
          Math.max(0, Math.round(Number(body.fat_g) || 0)),
          Math.max(0, Math.round(Number(body.water_ml) || 0)),
          Math.max(0, Math.round(Number(body.foods_count) || 0)),
          goalKcal,
          goalProt,
          mealsJson,
          nowIso
        )
        .run();

      const saved = await db.prepare('SELECT * FROM nutrition_daily WHERE user_id = ? AND date = ?').bind(session.user_id, todayLima).first();
      return json(saved, 200);
    }

    const nutGoalMatch = path.match(/^\/api\/nutrition\/([^/]+)\/goals$/);
    if (nutGoalMatch && method === 'PUT') {
      if (!isCoachLikeRole(session.role)) return json({ error: 'No autorizado' }, 403);
      await ensureNutritionTable(db);
      const studentId = decodeURIComponent(nutGoalMatch[1]);
      const student = await db.prepare('SELECT id, coach_id FROM users WHERE id = ?').bind(studentId).first();
      if (!student) return json({ error: 'Alumno no encontrado' }, 404);
      if (session.role === 'assistant' && student.coach_id !== session.user_id) {
        return json({ error: 'Solo puedes editar metas de tus alumnos asignados' }, 403);
      }
      const body = (await readJson(request)) || {};
      const goalKcal = Math.max(800, Math.min(8000, Math.round(Number(body.goal_kcal) || 2200)));
      const goalProt = Math.max(30, Math.min(400, Math.round(Number(body.goal_protein_g) || 140)));
      const todayLima = localTodayLima();
      const nowIso = new Date().toISOString();

      await db
        .prepare(
          `INSERT INTO nutrition_daily (user_id, date, kcal, protein_g, carbs_g, fat_g, water_ml, foods_count, goal_kcal, goal_protein_g, updated_at)
           VALUES (?, ?, 0, 0, 0, 0, 0, 0, ?, ?, ?)
           ON CONFLICT(user_id, date) DO UPDATE SET
             goal_kcal = excluded.goal_kcal,
             goal_protein_g = excluded.goal_protein_g,
             updated_at = excluded.updated_at`
        )
        .bind(studentId, todayLima, goalKcal, goalProt, nowIso)
        .run();

      const saved = await db.prepare('SELECT * FROM nutrition_daily WHERE user_id = ? AND date = ?').bind(studentId, todayLima).first();
      return json(saved, 200);
    }

    // Marcar asistencia diaria (solo 1 vez al día, inmutable; notifica al coach asignado)
    if (path === '/api/attendance/checkin' && method === 'POST') {
      await ensureAttendanceTable(db);
      const todayLima = localTodayLima();
      const existing = await db
        .prepare('SELECT user_id, date, checked_at FROM attendance_logs WHERE user_id = ? AND date = ?')
        .bind(session.user_id, todayLima)
        .first();
      if (existing) {
        return json({ ok: true, already_checked: true, date: todayLima, checked_at: existing.checked_at }, 200);
      }

      const nowIso = new Date().toISOString();
      const horaLima = new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString().slice(11, 16);
      await db
        .prepare('INSERT INTO attendance_logs (user_id, date, checked_at) VALUES (?, ?, ?)')
        .bind(session.user_id, todayLima, nowIso)
        .run();

      const stu = await db
        .prepare('SELECT id, name, coach_id, streak_days FROM users WHERE id = ?')
        .bind(session.user_id)
        .first();
      const newStreak = Number(stu?.streak_days || 0) + 1;
      await db
        .prepare('UPDATE users SET streak_days = ?, updated_at = ? WHERE id = ?')
        .bind(newStreak, nowIso, session.user_id)
        .run();

      // Notificar al coach asignado (toast en app + push nativo en segundo plano)
      const coachId = stu?.coach_id && String(stu.coach_id).trim() ? String(stu.coach_id).trim() : 'u-hsalinas';
      const stuName = stu?.name || 'Un alumno';
      await db
        .prepare('INSERT INTO notifications (id, user_id, type, title, body, read, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)')
        .bind(
          uid('ntf'),
          coachId,
          'attendance',
          `${stuName} marcó asistencia`,
          `Asistió hoy (${horaLima}) · Racha: ${newStreak} ${newStreak === 1 ? 'día' : 'días'}`,
          nowIso
        )
        .run();

      return json({ ok: true, already_checked: false, date: todayLima, checked_at: nowIso, streak_days: newStreak }, 201);
    }

    // Sincronizar sesión de recuperación activa completada
    if (path === '/api/recovery/sync' && method === 'POST') {
      await ensureRecoveryTable(db);
      const body = (await readJson(request, 16384)) || {};
      const title = String(body.title || 'Recuperación activa').trim().slice(0, 100);
      const durationSec = Math.max(10, Math.min(7200, Math.round(Number(body.duration_sec) || 60)));
      const todayLima = localTodayLima();
      const nowIso = new Date().toISOString();
      const id = uid('rec');
      await db
        .prepare(
          `INSERT INTO recovery_logs (id, user_id, date, title, duration_sec, completed_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .bind(id, session.user_id, todayLima, title, durationSec, nowIso)
        .run();
      try {
        const stu = await db.prepare('SELECT name, coach_id FROM users WHERE id = ?').bind(session.user_id).first();
        const coachId = stu?.coach_id && String(stu.coach_id).trim() ? String(stu.coach_id).trim() : 'u-hsalinas';
        const stuName = stu?.name || 'Un alumno';
        const durLabel = durationSec >= 60 ? `${Math.round(durationSec / 60)} min` : `${durationSec} s`;
        await db
          .prepare('INSERT INTO notifications (id, user_id, type, title, body, read, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)')
          .bind(uid('ntf'), coachId, 'recovery_completed', `${stuName} completó recuperación`, `${title} · ${durLabel}`, nowIso)
          .run();
      } catch (_) {}
      return json({ id, user_id: session.user_id, date: todayLima, title, duration_sec: durationSec, completed_at: nowIso }, 201);
    }

    // Notificar logro desbloqueado al coach asignado del alumno
    if (path === '/api/achievements/unlock' && method === 'POST') {
      const body = (await readJson(request, 16384)) || {};
      const badgeTitle = String(body.title || 'Nuevo logro').trim().slice(0, 100);
      const badgeDesc = String(body.description || '').trim().slice(0, 180);
      const stu = await db.prepare('SELECT name, coach_id FROM users WHERE id = ?').bind(session.user_id).first();
      const coachId = stu?.coach_id && String(stu.coach_id).trim() ? String(stu.coach_id).trim() : 'u-hsalinas';
      const stuName = stu?.name || 'Un alumno';
      const nowIso = new Date().toISOString();
      const notifId = uid('ntf');
      await db
        .prepare('INSERT INTO notifications (id, user_id, type, title, body, read, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)')
        .bind(notifId, coachId, 'achievement', `${stuName} desbloqueó un logro`, badgeDesc ? `${badgeTitle} · ${badgeDesc}` : badgeTitle, nowIso)
        .run();
      return json({ ok: true, id: notifId }, 201);
    }

    // Ficha unificada de Seguimiento 360° por alumno
    const trackMatch = path.match(/^\/api\/students\/([^/]+)\/tracking$/);
    if (trackMatch && method === 'GET') {
      await ensureNutritionTable(db);
      await ensureRecoveryTable(db);
      const studentId = decodeURIComponent(trackMatch[1]);
      if (session.role === 'student' && session.user_id !== studentId) {
        return json({ error: 'No autorizado' }, 403);
      }
      const studentRow = await db.prepare('SELECT * FROM users WHERE id = ?').bind(studentId).first();
      if (!studentRow) return json({ error: 'Alumno no encontrado' }, 404);
      if (session.role === 'assistant' && studentRow.coach_id !== session.user_id) {
        return json({ error: 'Solo puedes ver el seguimiento de tus alumnos asignados' }, 403);
      }

      const todayLima = localTodayLima();
      const since7d = addDaysIso(todayLima, -6);

      const [asgRes, nutRes, recRes] = await Promise.all([
        db.prepare('SELECT * FROM assignments WHERE student_id = ? ORDER BY created_at DESC LIMIT 40').bind(studentId).all().catch(() => ({ results: [] })),
        db.prepare('SELECT * FROM nutrition_daily WHERE user_id = ? AND date >= ? ORDER BY date DESC LIMIT 7').bind(studentId, since7d).all().catch(() => ({ results: [] })),
        db.prepare('SELECT * FROM recovery_logs WHERE user_id = ? ORDER BY completed_at DESC LIMIT 20').bind(studentId).all().catch(() => ({ results: [] }))
      ]);

      const assignments = (asgRes.results || []).map(parseAssignment);
      const completedCount = assignments.filter((a) => a.status === 'completed').length;
      const pendingCount = assignments.filter((a) => a.status !== 'completed').length;
      const totalAssigned = assignments.length;
      const completionPct = totalAssigned ? Math.round((completedCount / totalAssigned) * 100) : 0;

      const nutrition7d = (nutRes.results || []).map((r) => {
        let meals = [];
        try { meals = JSON.parse(r.meals_json || '[]'); } catch (_) {}
        return {
          date: r.date,
          kcal: Number(r.kcal || 0),
          protein_g: Number(r.protein_g || 0),
          carbs_g: Number(r.carbs_g || 0),
          fat_g: Number(r.fat_g || 0),
          water_ml: Number(r.water_ml || 0),
          foods_count: Number(r.foods_count || 0),
          goal_kcal: Number(r.goal_kcal || 2200),
          goal_protein_g: Number(r.goal_protein_g || 140),
          meals: Array.isArray(meals) ? meals : [],
          updated_at: r.updated_at
        };
      });

      const recoveryLogs = recRes.results || [];
      const recoveryToday = recoveryLogs.filter((r) => r.date === todayLima).length;
      const recovery7d = recoveryLogs.filter((r) => r.date >= since7d).length;
      const avgKcal7d = nutrition7d.length ? Math.round(nutrition7d.reduce((s, r) => s + r.kcal, 0) / nutrition7d.length) : 0;
      const avgProt7d = nutrition7d.length ? Math.round(nutrition7d.reduce((s, r) => s + r.protein_g, 0) / nutrition7d.length) : 0;
      const nutToday = nutrition7d.find((r) => r.date === todayLima) || null;

      return json({
        student: publicUser(studentRow),
        summary: {
          today: todayLima,
          total_assigned: totalAssigned,
          completed_count: completedCount,
          pending_count: pendingCount,
          completion_pct: completionPct,
          recovery_today: recoveryToday,
          recovery_7d: recovery7d,
          avg_kcal_7d: avgKcal7d,
          avg_protein_7d: avgProt7d,
          water_today: nutToday ? nutToday.water_ml : 0,
          kcal_today: nutToday ? nutToday.kcal : 0,
          protein_today: nutToday ? nutToday.protein_g : 0,
          goal_kcal: nutToday ? nutToday.goal_kcal : (nutrition7d[0]?.goal_kcal || 2200),
          goal_protein_g: nutToday ? nutToday.goal_protein_g : (nutrition7d[0]?.goal_protein_g || 140)
        },
        assignments,
        nutrition_7d: nutrition7d,
        recovery_logs: recoveryLogs
      });
    }

    return json({ error: 'Ruta API no encontrada' }, 404);
  } catch (err) {
    console.error(JSON.stringify({ level: 'error', path, method, msg: String(err && err.message || err) }));
    return json({ error: 'Error interno del servidor' }, 500);
  }
}
