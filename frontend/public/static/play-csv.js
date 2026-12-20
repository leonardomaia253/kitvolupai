export function parseCsv(text) {
  const rows = []; let row = [], field = '', quoted = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && !field) quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (quoted) throw new Error('CSV inválido.');
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

export function writeCsv(rows) {
  return rows.map(row => row.map(value => {
    const s = String(value ?? '');
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(',')).join('\r\n') + '\r\n';
}

export function validatePlayTemplate(template) {
  const rows = parseCsv(template);
  const header = 'Question ID (machine readable)|Response ID (machine readable)|Response value|Answer requirement|Human-friendly question label';
  if (rows[0]?.join('|') !== header || rows.length > 2000) throw new Error('Modelo CSV incompatível.');
  const keys = new Set();
  for (const row of rows.slice(1)) {
    const key = row[0] + '|' + (row[1] || '');
    if (row.length !== 5 || !/^PSL_[A-Z0-9_:]+$/.test(row[0]) || keys.has(key)) throw new Error('O CSV contém linhas inválidas ou duplicadas.');
    keys.add(key);
  }
  for (const id of ['PSL_DATA_COLLECTION_COLLECTS_PERSONAL_DATA','PSL_DATA_COLLECTION_ENCRYPTED_IN_TRANSIT','PSL_DATA_COLLECTION_USER_REQUEST_DELETE']) {
    if (!keys.has(id + '|')) throw new Error('O modelo não contém as perguntas essenciais.');
  }
  if (!rows.some(r => r[0].startsWith('PSL_DATA_TYPES_') && r[1])) throw new Error('O modelo não contém tipos de dados.');
  return rows;
}

// Answers are keyed by the two machine-readable columns of Google's template.
export function fillPlayCsv(template, answers) {
  const rows = validatePlayTemplate(template);
  for (const row of rows.slice(1)) {
    const key = row[0] + '|' + (row[1] || '');
    row[2] = Object.hasOwn(answers, key) ? (answers[key] ? 'TRUE' : 'FALSE') : '';
  }
  return writeCsv(rows);
}
