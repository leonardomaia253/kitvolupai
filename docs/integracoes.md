# Integrações externas

As conexões são opcionais e por organização. Somente owner/admin podem autorizar ou desconectar provedores. Tokens OAuth ficam cifrados com AES-GCM no D1 `kitvolupai-app`; TLS protege o tráfego. Uma organização não pode consultar os tokens de outra.

## Provedores e capacidades

| Provedor | Capacidades | Permissões OAuth solicitadas |
| --- | --- | --- |
| HubSpot | Consultar negócios e registrar notas de qualificação | `crm.objects.deals.read`, `crm.objects.deals.write`, `crm.objects.contacts.read`, `crm.objects.contacts.write`, `crm.objects.companies.read` |
| Pipedrive | Consultar negócios e registrar notas de qualificação | `deals:full`, `contacts:read` |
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

A implementação aceita TXT, Markdown, CSV, PDF e DOCX, limita uploads a 5 MB e indexa no máximo 200 mil caracteres por arquivo. Arquivos de texto exigem UTF-8 estrito. O navegador extrai o texto de PDF e Word para indexação, preservando o original para download. PDFs digitalizados exigem OCR externo. O upload é uma ação explícita de um membro; os arquivos passam a ser compartilhados com a organização. A busca é textual.

Sem o binding R2 `MATERIALS`, os arquivos são armazenados em partes no D1, com a migração `0020_shared_material_chunks.sql`. O limite é de 5 MB por arquivo e 100 arquivos por organização. Monitore o consumo e os limites de armazenamento do D1. Para novos uploads em R2, habilite o serviço, crie um bucket privado `kitvolupai-materials` e adicione ao `wrangler.jsonc`:

```jsonc
"r2_buckets": [{ "binding": "MATERIALS", "bucket_name": "kitvolupai-materials" }]
```

Publique a migração D1 antes do Worker. Arquivos existentes no D1 continuam disponíveis após habilitar R2. A migração de arquivos antigos para R2 exige uma operação separada.

## E-mail de conta com Cloudflare

O código usa o binding nativo `EMAIL` do Cloudflare Email Sending para confirmação e recuperação por `contato@volupai.com`. A configuração do repositório define `ACCOUNT_EMAIL_ENABLED=true`. A entrega efetiva precisa ser validada no ambiente publicado.

Confirme no painel Cloudflare o domínio remetente e os registros DNS exigidos pelo serviço de e-mail. O endereço `workers.dev` não oferece envio transacional.

## GitHub Actions e deploy

O workflow de produção precisa do secret de repositório `CLOUDFLARE_API_TOKEN`, com acesso ao Worker e ao D1. Os segredos de integrações ficam no Cloudflare Worker. O workflow valida o código, aplica migrações e publica após push em `main`.

## Registro de qualificação

Na revisão do CRM, escolha um negócio conectado e uma qualificação salva na agenda do Kit. Confira a prévia e confirme para criar uma nota no negócio. Conexões anteriores precisam ser refeitas para conceder as permissões de escrita. Configure os escopos correspondentes nos aplicativos OAuth dos provedores.

O Kit registra a operação no D1 e evita reenviar uma nota confirmada. Se a resposta do provedor for inconclusiva, confira a nota no CRM antes de qualquer nova operação. A integração exige credenciais OAuth válidas e a migração `0021_crm_qualification_export.sql`.

## Limites dos conectores

O Kit não cria leads ou negócios no CRM, não sincroniza agendas continuamente e não envia e-mail comercial. Importações via CSV permanecem locais; convites de calendário são criados no provedor quando o usuário escolhe enviar convite. A busca de materiais extrai texto de PDF e DOCX no navegador.
# Diagnóstico do checkout transparente AbacatePay

Na verificação pelo navegador em `kit.volupai.com`, o SDK carregou e montou o formulário. A tentativa de tokenização sandbox recebeu HTTP 403 em `POST https://api.abacatepay.com/public/checkout/card/session`. A resposta não incluiu `Access-Control-Allow-Origin`, portanto o navegador apresentou erro de rede/CORS. Nenhuma cobrança foi enviada nesse teste.

O operador deve confirmar com a AbacatePay a habilitação de cartões transparentes e a associação da chave pública ao ambiente. A causa exata do 403 depende dos registros do provedor. Consulte a [documentação do SDK](https://docs.abacatepay.com/pages/transparents/abacatepay-js). Mantenha a produção desabilitada até validar tokenização, cobrança e reconciliação em sandbox.
