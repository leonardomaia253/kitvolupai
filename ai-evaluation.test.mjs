import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluationCases, evaluateResult } from './ai-evaluation.mjs';

test('evaluation detects omitted facts and unsupported claims', () => {
  const fixture = evaluationCases[0];
  assert.equal(evaluateResult({ summary:'Ana envia a proposta na sexta-feira.' }, fixture).passed, true);
  assert.equal(evaluateResult({ summary:'Ana envia a proposta.' }, fixture).passed, false);
  assert.equal(evaluateResult({ summary:'Ana envia a proposta na sexta. Contrato assinado.' }, fixture).passed, false);
  assert.equal(evaluateResult({ body:'Olá Ana, vamos confirmar a reunião?' }, evaluationCases[1]).passed, true);
});
