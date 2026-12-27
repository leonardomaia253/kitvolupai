import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { monitorAvailability, probeAvailability } from './availability-monitor.mjs';

test('availability monitor deduplicates outages, reminds and reports recovery', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('migrations-app/0037_availability_monitor.sql','utf8'));
  const APP = { prepare(sql) { return { bind(...args) { return {
    async first() { return db.prepare(sql).get(...args) || null; },
    async run() { return db.prepare(sql).run(...args); },
  }; } }; } };
  const sent = [], env = { APP, ALERT_FROM:'from@example.test', ALERT_TO:'to@example.test',
    EMAIL:{ async send(message) { sent.push(message); } } };
  const healthy = async url => url.endsWith('/api/ready') ? Response.json({status:'ok'}) : new Response('Volup');
  const down = async () => new Response('',{status:503});
  const at = minutes => new Date(Date.UTC(2026,11,27,12,minutes));
  try {
    assert.equal(await probeAvailability(healthy),'ok');
    assert.equal((await monitorAvailability(env,at(0),healthy)).notification,'unchanged');
    assert.equal((await monitorAvailability(env,at(5),down)).notification,'sent');
    assert.equal((await monitorAvailability(env,at(10),down)).notification,'unchanged');
    assert.equal((await monitorAvailability(env,at(65),down)).notification,'sent');
    assert.equal((await monitorAvailability(env,at(70),healthy)).notification,'sent');
    assert.equal(sent.length,3);
  } finally { db.close(); }
});
