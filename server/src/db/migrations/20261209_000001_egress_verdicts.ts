// egress_verdicts — T104: persisted availability verdicts from the user's network exit.
//
// One row per (platform, model_id, key_id) with the last probe result, so the
// router's "Salud IA Sin API" card survives a restart instead of showing 0 until
// the next probe. The Map in services/egress-availability.ts stays the read
// source; this table is write-through plus a load-on-boot. key_id 0 means "no
// key" (a null keyId). No FK to api_keys on purpose: a deleted key leaves a row
// that expires on its own. DOWN drops the table; a verdict is a re-runnable
// measurement, not a record, so dropping it loses nothing.
import type { Db } from '../types.js';

export function up(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS egress_verdicts (
      platform TEXT NOT NULL,
      model_id TEXT NOT NULL,
      key_id INTEGER NOT NULL DEFAULT 0,
      verdict TEXT NOT NULL,
      http_status INTEGER,
      detail TEXT NOT NULL,
      probed_at_ms INTEGER NOT NULL,
      PRIMARY KEY (platform, model_id, key_id)
    )
  `);
}

export function down(db: Db): void {
  db.exec('DROP TABLE IF EXISTS egress_verdicts');
}
