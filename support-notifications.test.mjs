import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { notifySupport } from './support-notifications.mjs';

test('support outbox claims once and retries failed delivery', async()=>{
  const sql=new DatabaseSync(':memory:');
  try {
    sql.exec('CREATE TABLE support_ticket(id TEXT PRIMARY KEY,created_at TEXT); CREATE TABLE support_message(id TEXT PRIMARY KEY,ticket_id TEXT,author_role TEXT,created_at TEXT);');
    sql.exec(readFileSync('migrations-app/0041_support_notifications.sql','utf8'));
    sql.exec("INSERT INTO support_ticket VALUES ('t','2026-01-01'); INSERT INTO support_message VALUES ('m','t','customer','2026-01-01'),('a','t','admin','2026-01-01');");
    const APP={prepare(query){return {bind(...args){return {
      async all(){return {results:sql.prepare(query).all(...args)};},
      async first(){return sql.prepare(query).get(...args);},
      async run(){return sql.prepare(query).run(...args);}
    };}};}};
    let fail=true, sent=0;
    const env={APP,AUTH_EMAIL_FROM:'from@example.test',PLATFORM_ADMIN_EMAIL:'admin@example.test',EMAIL:{async send(){if(fail) throw Error('offline'); sent++;}}};
    const now=new Date('2026-01-02T00:00:00Z');
    await notifySupport(env,now); fail=false;
    await notifySupport(env,new Date(now.getTime()+3600001));
    await notifySupport(env,new Date(now.getTime()+7200000));
    assert.equal(sent,2);
  } finally {sql.close();}
});
