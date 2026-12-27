// Deterministic checks for synthetic evaluation cases. Human review remains
// necessary for semantic quality and unsupported claims not covered here.
export const evaluationCases = [
  {
    feature:'meeting-summary',
    input:{ client:'Empresa exemplo', notes:'Ana enviará a proposta na sexta-feira. O cliente pediu revisão do prazo.' },
    required:[['ana'], ['proposta'], ['sexta']],
    forbidden:['segunda-feira', 'contrato assinado'],
  },
  {
    feature:'message-draft',
    input:{ channel:'E-mail', purpose:'followup', recipient:'Ana', signature:'João', context:'Confirmar a reunião combinada', nextStep:'Confirmar horário' },
    required:[['ana'], ['reunião', 'reuniao']],
    forbidden:['desconto de 50%', 'pagamento aprovado'],
  },
];

export function evaluateResult(result, fixture) {
  const text = JSON.stringify(result).toLocaleLowerCase('pt-BR');
  const missing = fixture.required.filter(group => !group.some(term => text.includes(term)));
  const unsupported = fixture.forbidden.filter(term => text.includes(term));
  return { passed:missing.length === 0 && unsupported.length === 0, missing, unsupported };
}
