// evaluaciones_modelos — T66: the "own test" that weighs 50 % of the Default
// capacity score (T64). One row per evaluated model: its puntaje in [0,1]
// (average of the 0-10 judge grades) and, in `detalle`, the JSON with the
// per-question and per-category grade. `fecha` marks when it was run so the
// pass can skip models evaluated within the last 7 days.
//
// DOWN drops the table: an evaluation is a re-runnable measurement, not a
// record, so dropping it loses nothing (the next run recomputes it).
import type { Db } from '../types.js';

export function up(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS evaluaciones_modelos (
      model_db_id INTEGER PRIMARY KEY REFERENCES models(id) ON DELETE CASCADE,
      puntaje REAL NOT NULL,
      detalle TEXT NOT NULL,
      fecha TEXT NOT NULL
    )
  `);
}

export function down(db: Db): void {
  db.exec('DROP TABLE IF EXISTS evaluaciones_modelos');
}
