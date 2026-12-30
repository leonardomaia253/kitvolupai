const escapeHtml=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");
export function emailHtml(text){
 const safe=escapeHtml(text).replace(/(https:\/\/[^\s]+)/g,'<a href="$1">Abrir link seguro</a>').replaceAll('\n','<br>');
 return `<main style="font-family:Arial,sans-serif;line-height:1.6;max-width:600px;margin:auto"><p style="color:#245544;font-weight:bold">Kit Volup AI</p><p>${safe}</p><p>Kit Comercial</p></main>`;
}
export async function sendKitEmail(env,{to,subject,text}){
 if(!env.EMAIL||!env.AUTH_EMAIL_FROM)throw Error('email_unavailable');
 await env.EMAIL.send({from:env.AUTH_EMAIL_FROM,to,subject,text,html:emailHtml(text)});
}
const money=n=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(n/100);
export function partnerTemplate(row){
 const amount=money(row.cents||0),date=row.available_at?new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short'}).format(new Date(row.available_at)):'';
 const templates={
 application_received:['Candidatura recebida','Recebemos sua candidatura ao programa de parceiros. A análise pode ser acompanhada na sua área de parceiro.'],
 application_rejected:['Candidatura analisada','Sua candidatura foi recusada. Consulte o motivo na área de parceiro e procure o suporte se precisar.'],
 beneficiary_verified:['Titularidade verificada','A titularidade da chave Pix foi verificada. Acesse a área de parceiro para revisar e aceitar as regras do programa.'],
 welcome:['Cadastro de parceiro','Seu cadastro no programa de parceiros foi criado.'],
 attribution:['Organização vinculada','Uma organização foi vinculada ao seu cadastro de parceiro. As cobranças elegíveis futuras poderão gerar comissão.'],
 earn:['Comissão registrada',`Uma comissão de ${amount} foi registrada. A liberação prevista é ${date}, sujeita à conciliação e a disputas.`],
 reverse:['Comissão estornada',`Uma comissão de ${money(Math.abs(row.cents||0))} foi revertida após um estorno de pagamento. O saldo pode ser ajustado.`],
 payout_reserved:['Repasse solicitado',`Foi solicitada uma transferência de ${amount}. Você receberá uma atualização após a conciliação.`],
 payout_complete:['Repasse registrado',`O provedor registrou o repasse de ${amount} como concluído. A disponibilidade depende do banco destinatário.`],
 payout_failed:['Repasse não concluído',`O repasse de ${amount} não foi concluído. A reserva foi liberada para revisão.`],
 payout_unknown:['Repasse em conciliação',`O resultado do repasse de ${amount} está em verificação. Evite solicitar outra transferência até a confirmação.`]
 };
 const t=templates[row.kind];if(!t)return null;
 return {subject:'Kit Volup AI · '+t[0],text:t[1]+'\n\nAcesse sua área de parceiro:\nhttps://kit.volupai.com/parceiros/painel/\n\nSuporte:\nhttps://kit.volupai.com/suporte/'};
}
