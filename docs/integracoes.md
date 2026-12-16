# Integrações externas

As conexões são opcionais e por organização. Somente owner/admin podem autorizar ou desconectar provedores. Tokens OAuth ficam cifrados com AES-GCM no D1 `kitvolupai-app`; TLS protege o tráfego. Uma organização não pode consultar os tokens de outra.

## Provedores e capacidades

| Provedor | Capacidades | Permissões OAuth solicitadas |
| --- | --- | --- |
| HubSpot | Consultar negócios | `crm.objects.deals.read`, `crm.objects.contacts.read`, `crm.objects.companies.read` |
| Pipedrive | Consultar negócios e contatos | `deals:read`, `contacts:read` |
| Google Calendar | Consultar disponibilidade, criar evento e opcionalmente convidar participante | `calendar.events.owned`, `calendar.events.freebusy`, `openid`, `email` |
| Outlook Calendar | Consultar disponibilidade, criar evento e opcionalmente convidar participante | `Calendars.ReadWrite`, `User.Read`, `openid`, `profile`, `email`, `offline_access` |

Crie um aplicativo OAuth por provedor e registre a URL de retorno exata `https://kit.volupai.com/api/integrations/<provedor>/callback`, substituindo `<provedor>` por `hubspot`, `pipedrive`, `google` ou `microsoft`. Durante a transição, mantenha também a URL antiga em `https://kitvolupai.volup-gerencia.workers.dev` se o provedor permitir múltiplos retornos.

Configure os seguintes secrets no Worker (nunca os commite):

- `HUBSPOT_CLIENT_ID`, `HUBSPOT_CLIENT_SECRET`
- `PIPEDRIVE_CLIENT_ID`, `PIPEDRIVE_CLIENT_SECRET`
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`
- `INTEGRATION_ENCRYPTION_KEY`: chave aleatória de 32 bytes codificada em Base64. Gere com `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"` e cadastre diretamente no secret store. Rotacionar a chave sem recriptografar os tokens invalida as conexões existentes.

Publique a migração D1 após confirmar o backup: `pnpm exec wrangler d1 migrations apply kitvolupai-app --remote`.

## Biblioteca compartilhada de materiais

A implementação aceita TXT, Markdown e CSV, limita uploads a 5 MB, exige UTF-8 estrito e indexa no máximo 200 mil caracteres por arquivo. O upload é uma ação explícita de um membro; os arquivos passam a ser compartilhados com a organização. A busca é textual, sem extração de PDFs nem embeddings.

O binding R2 `MATERIALS` ainda não foi habilitado nessa conta. Cloudflare respondeu erro 10042 ao consultar buckets, instruindo ativar R2 no Dashboard. Após habilitar R2 e criar um bucket privado `kitvolupai-materials`, adicione ao `wrangler.jsonc`:

```jsonc
"r2_buckets": [{ "binding": "MATERIALS", "bucket_name": "kitvolupai-materials" }]
```

Depois publique a migração D1 e faça deploy. Até isso ocorrer, a biblioteca retorna mensagem de configuração pendente; os arquivos locais continuam funcionando no navegador.

## E-mail de conta com Resend

O código usa o binding nativo `EMAIL` do Cloudflare Email Sending para confirmação de cadastro e recuperação de senha. O binding já está declarado no `wrangler.jsonc`, restrito ao remetente `contato@volupai.com`; `AUTH_EMAIL_FROM` também está configurado com esse endereço. A ativação do fluxo é controlada por `ACCOUNT_EMAIL_ENABLED`, atualmente `false`, para evitar exigir confirmação de e-mail antes do domínio estar habilitado e verificado no Cloudflare Email Service. O endereço genérico `workers.dev` não é um domínio remetente.

Verificação feita nesta conta: `wrangler email sending list` não encontrou subdomínios de envio, e a consulta de zonas não encontrou `volupai.com` nesta conta Cloudflare. Portanto, antes de ativar confirmação e recuperação, adicione/controla `volupai.com` nesta conta Cloudflare, habilite Email Sending e configure os registros DNS SPF/DKIM pedidos pelo painel. Só então altere `ACCOUNT_EMAIL_ENABLED` para `true` e publique. Não é necessária chave Resend nem outro token de API.

## GitHub Actions e deploy

O workflow de produção precisa do secret de repositório `CLOUDFLARE_API_TOKEN`, com permissões limitadas ao deploy deste Worker e acesso ao D1 necessário. Segredos de integrações e Resend são cadastrados no Cloudflare Worker, não no repositório. O fluxo usa GitHub Actions somente para build/test e deploy.

## Conectores ainda não implementados

O Kit não escreve dados de volta nos CRMs, não cria leads/deals, não sincroniza agendas continuamente e não envia e-mail comercial. Importações via CSV permanecem locais; convites de calendário são criados no provedor quando o usuário escolhe enviar convite. A busca de materiais não indexa PDF/DOCX.
