import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { up, down } from '../../../db/migrations/20261211_000001_api_key_account.js';

function makeDb(): Database.Database {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE api_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      platform TEXT NOT NULL,
      label TEXT,
      encrypted_key TEXT NOT NULL,
      iv TEXT NOT NULL,
      auth_tag TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'unknown',
      enabled INTEGER NOT NULL DEFAULT 1
    )
  `);
  return db;
}

const dbs: Database.Database[] = [];
afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
});

describe('api_key_account migration (#146)', () => {
  it('adds account column to api_keys', () => {
    const db = makeDb();
    dbs.push(db);

    db.prepare('INSERT INTO api_keys (platform, label, encrypted_key, iv, auth_tag) VALUES (?, ?, ?, ?, ?)').run(
      'groq', 'test', 'encrypted', 'iv', 'auth_tag',
    );

    up(db);

    const row = db.prepare('SELECT account FROM api_keys WHERE platform = ?').get('groq') as { account: string | null };
    expect(row.account).toBeNull();
  });

  it('stores account values', () => {
    const db = makeDb();
    dbs.push(db);

    up(db);

    db.prepare('INSERT INTO api_keys (platform, label, encrypted_key, iv, auth_tag, account) VALUES (?, ?, ?, ?, ?, ?)').run(
      'groq', 'test', 'encrypted', 'iv', 'auth_tag', 'user@example.com',
    );

    const row = db.prepare('SELECT account FROM api_keys WHERE platform = ?').get('groq') as { account: string };
    expect(row.account).toBe('user@example.com');
  });

  it('is idempotent — a second up() produces no error', () => {
    const db = makeDb();
    dbs.push(db);

    up(db);
    up(db);

    const colCount = db.prepare('PRAGMA table_info(api_keys)').all() as { name: string }[];
    const accountColumn = colCount.find(c => c.name === 'account');
    expect(accountColumn).toBeDefined();
  });

  it('down() removes the account column', () => {
    const db = makeDb();
    dbs.push(db);

    up(db);
    down(db);

    const colCount = db.prepare('PRAGMA table_info(api_keys)').all() as { name: string }[];
    const accountColumn = colCount.find(c => c.name === 'account');
    expect(accountColumn).toBeUndefined();
  });
});