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

// Answers are keyed by the two machine-readable columns of Google's template.
export function fillPlayCsv(template, answers) {
  const rows = parseCsv(template);
  if (rows[0]?.slice(0, 3).join('|') !== 'Question ID (machine readable)|Response ID (machine readable)|Response value') throw new Error('Modelo CSV incompatível.');
  for (const row of rows.slice(1)) {
    const key = row[0] + '|' + (row[1] || '');
    row[2] = Object.hasOwn(answers, key) ? (answers[key] ? 'TRUE' : 'FALSE') : '';
  }
  return writeCsv(rows);
}
