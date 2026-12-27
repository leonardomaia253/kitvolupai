import assert from 'node:assert/strict';
import { DatabaseSync, backup } from 'node:sqlite';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';

// Isolated SQLite rehearsal using the actual D1 migrations. No remote access.
const root = await mkdtemp(join(tmpdir(), 'kit-recovery-'));
const databases = [];
const open = path => {
  const db = new DatabaseSync(path);
  databases.push(db);
  db.exec('PRAGMA foreign_keys=ON');
  return db;
};
const quote = name => '"' + name.replaceAll('"', '""') + '"';
try {
  const source = open(join(root, 'source.sqlite'));
  for (const folder of ['migrations', 'migrations-app']) {
    const db = folder === 'migrations-app' ? source : open(join(root, 'links.sqlite'));
    for (const name of (await readdir(folder)).filter(n => n.endsWith('.sql')).sort()) {
      db.exec(await readFile(join(folder, name), 'utf8'));
    }
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  }
  const now = new Date().toISOString();
  source.prepare('INSERT INTO user(id,name,email,createdAt,updatedAt) VALUES(?,?,?,?,?)').run('u','Teste','recovery@example.test',now,now);
  source.prepare('INSERT INTO organization(id,name,slug,createdAt) VALUES(?,?,?,?)').run('o','Teste','recovery',now);
  source.prepare("INSERT INTO member(id,organizationId,userId,role,createdAt) VALUES('m','o','u','owner',?)").run(now);
  source.prepare("INSERT INTO support_ticket(id,user_id,request_key,category,subject,message,created_at,updated_at) VALUES('t','u','r','technical','Teste','Chamado de teste',?,?)").run(now,now);
  const links = databases[1];
  const snapshots = [];
  const started = Date.now();
  for (const [index, db] of [links, source].entries()) {
    const path = join(root, `snapshot-${index}.sqlite`);
    await backup(db, path);
    snapshots.push(path);
  }
  // Open backup copies as independent restored databases.
  for (const [index, path] of snapshots.entries()) {
    const restored = open(path), original = index === 0 ? links : source;
    assert.equal(restored.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.deepEqual(restored.prepare('PRAGMA foreign_key_check').all(), []);
    const tables = original.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
    for (const { name } of tables) {
      const sql = 'SELECT * FROM ' + quote(name);
      // Some migrations create WITHOUT ROWID tables.
      const rows = db => db.prepare(sql).all().map(row => JSON.stringify(row)).sort();
      assert.deepEqual(rows(restored), rows(original), 'Restoration mismatch: ' + name);
    }
  }
  console.log(JSON.stringify({ scope:'local SQLite, synthetic data', databases:2, integrity:'ok', restoreMs:Date.now()-started }));
} finally {
  for (const db of databases.reverse()) db.close();
  if (dirname(resolve(root)) === resolve(tmpdir())) await rm(root, { recursive:true, force:true });
}
