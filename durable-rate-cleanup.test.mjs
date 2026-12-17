import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { cleanDurableRateLimits } from './durable-rate-cleanup.mjs';

test('limpeza preserva cotas mensais ativas e remove janelas expiradas',async()=>{
  const sqlite=new DatabaseSync(':memory:');
  try {
    sqlite.exec('CREATE TABLE durable_rate_limits (key TEXT PRIMARY KEY,window_start INTEGER NOT NULL,hits INTEGER NOT NULL)');
    const db={prepare(sql){return {bind(...args){return {async run(){return sqlite.prepare(sql).run(...args);}};}};}};
    const now=Date.parse('2026-12-31T23:59:00Z'), day=86400000;
    const insert=sqlite.prepare('INSERT INTO durable_rate_limits VALUES (?,?,?)');
    insert.run('tool-quota:play:active',Date.parse('2026-12-01T00:00:00Z'),3);
    insert.run('tool-quota:play:old',now-63*day,3);
    insert.run('cnpj:expired',now-2*day,30);
    insert.run('pagespeed-browser-day:active',now-day/2,10);
    await cleanDurableRateLimits(db,now);
    assert.equal(sqlite.prepare("SELECT hits FROM durable_rate_limits WHERE key='tool-quota:play:active'").get().hits,3);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM durable_rate_limits").get().n,2);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM durable_rate_limits WHERE key='cnpj:expired'").get().n,0);
  } finally {sqlite.close();}
});
