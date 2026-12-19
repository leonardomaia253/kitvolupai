import test from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.mjs";

test("quota endpoint rejects inherited property names", async () => {
  const response = await worker.fetch(new Request("https://kit.test/api/tools/usage", {
    method: "POST", headers: { "Content-Type": "application/json", Origin: "https://kit.test" },
    body: JSON.stringify({ tool: "constructor" }),
  }), { LINKS: {} });
  assert.equal(response.status, 400);
});

test("CNPJ API rejects invalid check digits before provider calls", async () => {
  const response = await worker.fetch(new Request("https://kit.test/api/cnpj/52861011000161"), {});
  assert.equal(response.status, 400);
  assert.match(await response.text(), /CNPJ inválido/);
});

test("short links reject insecure HTTP destinations", async () => {
  const response = await worker.fetch(new Request("https://kit.test/api/links", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://kit.test", "Sec-Fetch-Site": "same-origin" },
    body: JSON.stringify({ url: "http://example.com/proposta" }),
  }), {});
  assert.equal(response.status, 400);
  assert.match(await response.text(), /HTTPS/);
});
