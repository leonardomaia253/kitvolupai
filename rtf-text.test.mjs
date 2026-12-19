import test from 'node:test';
import assert from 'node:assert/strict';
import { extractRtfText } from './frontend/src/scripts/rtf-text.js';

const parse = source => extractRtfText(new TextEncoder().encode(source));
test('RTF preserves Portuguese escapes, paragraphs and literal braces',()=>{
  assert.equal(parse("{\\rtf1\\ansi\\ansicpg1252 Ol\\'e1, a\\u231?\\u227?o\\par \\{teste\\}}"), 'Olá, ação\n{teste}');
});
test('RTF skips metadata, embedded objects and field instructions',()=>{
  assert.equal(parse('{\\rtf1{\\fonttbl{\\f0 Arial;}}{\\*\\generator editor;}Texto{\\pict 0123}{\\field{\\*\\fldinst HYPERLINK bad}{\\fldrslt link}}}'), 'Textolink');
});
test('RTF handles Unicode fallback and rejects malformed input',()=>{
  assert.equal(parse('{\\rtf1\\uc2\\u945?? \\u946??}'),'α β');
  assert.throws(()=>parse('{\\rtf1 incomplete'));
  assert.throws(()=>parse('plain text'));
  assert.throws(()=>parse('{\\rtf1\\ansicpg932 text}'));
});
