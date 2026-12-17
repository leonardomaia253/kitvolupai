import test from 'node:test';
import assert from 'node:assert/strict';
import { Document, Packer, Paragraph } from 'docx';
import { validateDocxArchive } from './frontend/src/scripts/docx-guard.js';

test('accepts a normal Word archive and rejects malformed or oversized metadata', async () => {
  const file = await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph('Contrato')] }] }));
  const bytes = Uint8Array.from(file).buffer;
  assert.equal(validateDocxArchive(bytes), bytes);
  assert.throws(() => validateDocxArchive(new ArrayBuffer(5)), /DOCX/);
  const corrupted = bytes.slice(0), view = new DataView(corrupted);
  const central = Buffer.from(corrupted).indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  assert.ok(central >= 0);
  view.setUint32(central + 24, 100 * 1024 * 1024, true);
  assert.throws(() => validateDocxArchive(corrupted), /DOCX/);
});
