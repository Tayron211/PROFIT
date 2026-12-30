-- PROFIT · Migración 0003: permitir rol 'assistant' (entrenador asistente) en users
-- Preserva el 100% de las cuentas existentes y actualiza los roles reales.
PRAGMA foreign_keys = OFF;

CREATE TABLE users_new (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('coach', 'assistant', 'student')),
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  phone TEXT DEFAULT '',
  address TEXT DEFAULT '',
  goal TEXT DEFAULT 'Tonificar y salud',
  level TEXT DEFAULT 'Intermedio',
  streak_days INTEGER DEFAULT 0,
  photo_url TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  coach_id TEXT DEFAULT ''
);

INSERT INTO users_new (
  id, username, email, name, role, password_hash, password_salt,
  phone, address, goal, level, streak_days, photo_url, created_at, updated_at, coach_id
)
SELECT
  id, username, email, name, role, password_hash, password_salt,
  phone, address, goal, level, streak_days, photo_url, created_at, updated_at, COALESCE(coach_id, '')
FROM users;

DROP TABLE users;
ALTER TABLE users_new RENAME TO users;

PRAGMA foreign_keys = ON;
