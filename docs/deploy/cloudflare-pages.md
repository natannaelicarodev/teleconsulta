# Deploy do front (Cloudflare Pages)

O front é publicado pelo GitHub Actions com `wrangler pages deploy` (Direct Upload). A integração Git do Pages não é usada porque ela publica mesmo quando o CI falha.

Como funciona ([`.github/workflows/ci.yml`](../../.github/workflows/ci.yml)):

- O job `deploy-web` só roda depois que `main` (lint, test, build, typecheck, format) e `e2e` passam.
- Push na `main` vai para `--branch=main`, que é a branch de produção: deploy de produção.
- Um PR vai para `--branch=<branch-do-pr>`: deploy de preview, com URL própria.
- Sem os segredos `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`, o job `deploy-gate` avisa e o `deploy-web` é pulado. O CI continua verde. Em PR vindo de fork, os segredos não ficam disponíveis, então o deploy também é pulado.
- O wrangler roda com `npx --yes wrangler@4.171.1`, sem a `cloudflare/wrangler-action` e sem entrar no `package.json` ([ADR 0005](../adr/0005-deploy-pages-via-npx-wrangler.md)). O deploy leva `--commit-hash` e `--commit-message` do commit (em PR, o head do PR e o título).
- A URL do deploy aparece no **summary** do job (`Production:` ou `Preview:`), lida da saída estruturada do wrangler por `.github/scripts/pages-deploy-summary.mjs`.
- Antes e depois do deploy, o job falha se `git status --porcelain` não estiver vazio. Assim o problema de arquivo alterado no runner não volta sem ninguém ver.
- O build do `deploy-web` recebe `VITE_SIGNALING_URL` (variável de repositório) e `REQUIRE_PUBLIC_SIGNALING_URL=true`. Com essa trava, o build falha se a URL faltar, não for `https://` ou apontar para `localhost` (`apps/web/src/lib/signaling-url.ts`). Os outros builds (job `main`, E2E, `npm run verify`, local) não têm a trava e usam `http://localhost:3000`. Preview e produção falam com o mesmo servidor do Railway, cujo `ALLOWED_ORIGINS` aceita `https://teleconsulta-8cv.pages.dev` e `https://*.teleconsulta-8cv.pages.dev`.
- O projeto não tem `404.html`, então o Pages serve `index.html` para rotas desconhecidas (SPA). Não precisa de `_redirects`.

## Passo a passo (uma vez)

1. Crie a conta gratuita em dash.cloudflare.com. As páginas da documentação que li não dizem se o plano Free pede cartão. Se pedir, pare.
2. Crie o projeto Direct Upload pela CLI, com produção na `main`:
   ```bash
   npx wrangler@4.171.1 login
   npx wrangler@4.171.1 pages project create teleconsulta --production-branch=main
   ```
   Se o nome `teleconsulta` não estiver disponível, escolha outro e troque `CLOUDFLARE_PAGES_PROJECT` no `ci.yml`.
3. Pegue o **Account ID**: rode `npx wrangler@4.171.1 whoami` ou veja na barra lateral de **Workers & Pages** no painel.
4. Crie o **API token** com a permissão mínima: **My Profile → API Tokens → Create Token → Create Custom Token**.
   - Permissions: `Account` · `Cloudflare Pages` · `Edit`. Nada além disso.
   - Account Resources: `Include` · a sua conta.
5. No GitHub: **Settings → Secrets and variables → Actions → New repository secret**:
   - `CLOUDFLARE_API_TOKEN`: o token do passo 4.
   - `CLOUDFLARE_ACCOUNT_ID`: o ID do passo 3.
6. Ainda em **Settings → Secrets and variables → Actions**, na aba **Variables**, crie a variável de repositório `VITE_SIGNALING_URL` com a URL pública do Railway (`https://<serviço>.up.railway.app`, sem barra no final). Não é segredo: vai no JavaScript do front.
7. Rode o CI de novo (um push ou **Re-run all jobs**). O `deploy-web` publica em `https://teleconsulta-8cv.pages.dev`, e cada PR ganha `https://<branch>.teleconsulta-8cv.pages.dev`. O sufixo `-8cv` aparece porque o subdomínio `teleconsulta` já estava em uso no `pages.dev`; o nome do projeto continua `teleconsulta`.
