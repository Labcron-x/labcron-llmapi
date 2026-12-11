// Migration: account column for api_keys (#146)
// Created: 2026-12-11
//
// DOWN: reversible
//
// The `account` column lets users identify which account a key belongs to
// (e.g., "sk-a.yAAA - su-correo@…"). Providers don't reveal account info,
// so users set it manually. It's separate from `label` because the panel
// uses `label` to match paid provider keys.
//
// Guarded like the baseline's column adds: catalog-sync re-runs migrations
// over a live schema, so ALTERs must be idempotent.

import type { Db } from '../types.js';

function hasColumn(db: Db, table: string, column: string): boolean {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return columns.some(col => col.name === column);
}

export function up(db: Db): void {
  if (!hasColumn(db, 'api_keys', 'account')) {
    db.prepare('ALTER TABLE api_keys ADD COLUMN account TEXT').run();
  }
}

export function down(db: Db): void {
  if (hasColumn(db, 'api_keys', 'account')) {
    db.prepare('ALTER TABLE api_keys DROP COLUMN account').run();
  }
}
