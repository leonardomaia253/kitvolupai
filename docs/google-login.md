# Login com Google

Crie um cliente OAuth 2.0 do tipo aplicativo da Web no Google Cloud e configure a tela de consentimento para o Kit Comercial Volup AI.

- Origem autorizada: `https://kit.volupai.com`
- URI de redirecionamento autorizada: `https://kit.volupai.com/api/auth/callback/google`

Configure os secrets do Worker `kitvolupai` com os comandos interativos:

```powershell
pnpm exec wrangler secret put GOOGLE_LOGIN_CLIENT_ID
pnpm exec wrangler secret put GOOGLE_LOGIN_CLIENT_SECRET
```

O botão aparece após a configuração dos dois secrets. O login solicita apenas identidade básica. A conexão opcional do Google Calendar usa configuração e consentimento próprios.

Em desenvolvimento, registre também a origem e o callback locais usados no teste. Nunca inclua o segredo em arquivos públicos ou no Git. Confira o login com uma conta de teste após configurar o cliente no Google Cloud.
