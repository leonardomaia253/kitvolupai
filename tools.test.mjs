import test from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.mjs";
import { DatabaseSync } from "node:sqlite";

function quotaDb() {
  const db=new DatabaseSync(":memory:");
  db.exec("CREATE TABLE durable_rate_limits(key TEXT PRIMARY KEY,window_start INTEGER NOT NULL,hits INTEGER NOT NULL)");
  return {db, LINKS:{prepare(sql){return {bind(...args){return {
    async first(){return db.prepare(sql).get(...args);},
    async run(){return db.prepare(sql).run(...args);}
  };}};}}};
}

test("quota endpoint rejects inherited property names", async () => {
  const response = await worker.fetch(new Request("https://kit.test/api/tools/usage", {
    method: "POST", headers: { "Content-Type": "application/json", Origin: "https://kit.test" },
    body: JSON.stringify({ tool: "constructor" }),
  }), { LINKS: {} });
  assert.equal(response.status, 400);
});

test("CNPJ API rejects invalid check digits before provider calls", async () => {
  const {db,LINKS}=quotaDb();
  const response = await worker.fetch(new Request("https://kit.test/api/cnpj/52861011000161"), {LINKS});
  assert.equal(response.status, 400);
  assert.match(await response.text(), /CNPJ inválido/);
  db.close();
});

test("short links reject insecure HTTP destinations", async () => {
  const {db,LINKS}=quotaDb();
  const response = await worker.fetch(new Request("https://kit.test/api/links", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://kit.test", "Sec-Fetch-Site": "same-origin" },
    body: JSON.stringify({ url: "http://example.com/proposta" }),
  }), {LINKS});
  assert.equal(response.status, 400);
  assert.match(await response.text(), /HTTPS/);
  db.close();
});
