-- PROFIT · Rutinas personalizadas creadas por el Coach (v2)
CREATE TABLE IF NOT EXISTS custom_routines (
  id TEXT PRIMARY KEY,
  coach_id TEXT NOT NULL,
  title TEXT NOT NULL,
  focus TEXT DEFAULT 'Personalizada',
  level TEXT DEFAULT 'Intermedio',
  duration_min INTEGER DEFAULT 45,
  items_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_custom_routines_coach ON custom_routines(coach_id);
