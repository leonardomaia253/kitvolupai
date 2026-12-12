import test from "node:test";
import assert from "node:assert/strict";
import { readBoundedBytes, readBoundedText } from "./request-body.mjs";

test("bounded reader enforces byte limits", async () => {
  const request = new Request("https://example.test", { method: "POST", body: "a".repeat(10) });
  await assert.rejects(readBoundedText(request, 9), error => error.code === "body_too_large");
});

test("bounded text counts UTF-8 bytes rather than characters", async () => {
  const tooSmall = new Request("https://example.test", { method: "POST", body: "ação" });
  await assert.rejects(readBoundedText(tooSmall, 4), error => error.code === "body_too_large");
  const fits = new Request("https://example.test", { method: "POST", body: "ação" });
  assert.equal(await readBoundedText(fits, 6), "ação");
});

test("bounded byte reader preserves the body bytes", async () => {
  const body = new TextEncoder().encode("--boundary\r\nfield\r\n--boundary--");
  const request = new Request("https://example.test", { method: "POST", body });
  assert.deepEqual(await readBoundedBytes(request, body.byteLength), body);
});
