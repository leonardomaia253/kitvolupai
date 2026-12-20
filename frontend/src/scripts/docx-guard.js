// Check ZIP metadata before passing a Word document to the parser.
export function validateDocxArchive(buffer) {
  const view = new DataView(buffer), bytes = new Uint8Array(buffer);
  const invalid = () => { throw new Error('DOCX inválido ou grande demais para processar com segurança.'); };
  if (bytes.length < 22) invalid();
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50 && i + 22 + view.getUint16(i + 20, true) === bytes.length) { end = i; break; }
  }
  if (end < 0 || view.getUint16(end + 4, true) || view.getUint16(end + 6, true)) invalid();
  const count = view.getUint16(end + 10, true), size = view.getUint32(end + 12, true), start = view.getUint32(end + 16, true);
  if (!count || count > 2000 || view.getUint16(end + 8, true) !== count || start + size !== end) invalid();
  let cursor = start, expanded = 0, document = false, types = false;
  const decoder = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || view.getUint32(cursor, true) !== 0x02014b50) invalid();
    const flags = view.getUint16(cursor + 8, true), method = view.getUint16(cursor + 10, true);
    const compressed = view.getUint32(cursor + 20, true), original = view.getUint32(cursor + 24, true);
    const nameSize = view.getUint16(cursor + 28, true), extra = view.getUint16(cursor + 30, true), comment = view.getUint16(cursor + 32, true);
    const local = view.getUint32(cursor + 42, true);
    if ((flags & 1) || ![0, 8].includes(method) || local + 30 > start || view.getUint32(local, true) !== 0x04034b50 || local + compressed > start || cursor + 46 + nameSize + extra + comment > end) invalid();
    if (local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true) + compressed > start) invalid();
    expanded += original;
    if (expanded > 64 * 1024 * 1024 || (original > 1024 * 1024 && original > Math.max(1, compressed) * 1000)) invalid();
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameSize));
    if (name.includes('\\') || name.split('/').includes('..')) invalid();
    document ||= name === 'word/document.xml'; types ||= name === '[Content_Types].xml';
    cursor += 46 + nameSize + extra + comment;
  }
  if (cursor !== end || !document || !types) invalid();
  return buffer;
}

export async function readValidatedDocx(file) {
  return validateDocxArchive(await file.arrayBuffer());
}
