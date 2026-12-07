# Deploy do servidor de sinalização (Railway)

O serviço `signaling` é definido em código, em [`.railway/railway.ts`](../../.railway/railway.ts), com o Infrastructure as Code (IaC) do Railway. Por que IaC e não `railway.json`: [ADR 0004](../adr/0004-railway-iac.md).

O Railway **não lê** `.railway/` durante o deploy. O arquivo só tem efeito quando você roda `railway config apply`. O deploy do código acontece sozinho a cada push na `main`, depois que o CI passa.

## O que está no código e o que fica no painel

**No código** (`.railway/railway.ts`; `railway config plan` compara estes itens com o Railway):

| Configuração                              | Valor                                                                                                                                  |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Repositório e branch                      | `natannaelicarodev/teleconsulta`, `main`                                                                                               |
| Builder                                   | Railpack                                                                                                                               |
| Comando de build                          | `npx nx build signaling`                                                                                                               |
| Comando de start                          | `node apps/signaling/dist/main.js`                                                                                                     |
| Healthcheck                               | `/health`                                                                                                                              |
| Dormir quando ocioso (`sleepApplication`) | `true`: o plano Free é serverless. O front trata o "acordando o servidor" (Etapa 2).                                                   |
| Variável `NX_DAEMON`                      | `false`                                                                                                                                |
| Wait for CI (`source.checkSuites`)        | `true` (veja a observação abaixo)                                                                                                      |
| Watch paths (`build.watchPatterns`)       | `apps/signaling/**`, `libs/shared/**`, `package.json`, `package-lock.json`, `nx.json`, `tsconfig.base.json` (veja a observação abaixo) |

**Só no painel** (o SDK não tem campo para estes itens):

| Configuração                           | Onde                                    |
| -------------------------------------- | --------------------------------------- |
| Auto deploy a cada push na branch      | Settings → Source                       |
| Domínio público                        | Settings → Networking → Generate Domain |
| Permissão do GitHub App no repositório | painel do Railway e GitHub              |
| `PORT`                                 | injetada pelo Railway; não configure    |

Observação sobre Wait for CI e watch paths: o SDK `railway` 3.20.3 coloca os dois no que gera para a CLI (`source.checkSuites` e `build.watchPatterns`). A referência do IaC não diz se o motor da CLI os aplica. Se o `railway config plan` não mostra diferença para eles, o painel está igual ao código. Mesmo assim, confira no painel depois de um `apply` (passo 7). Se o motor passar a ignorá-los, configure os dois no painel e remova-os do `railway.ts`, para o código não prometer o que não aplica.

## Passo a passo (uma vez)

Antes de começar, o repositório precisa estar no GitHub com o CI rodando na `main`.

1. Crie a conta em railway.com entrando com o GitHub. Plano Free: sem cartão. Se pedir cartão, pare.
2. Instale a CLI e faça login:
   ```bash
   npm install -g @railway/cli
   railway login
   ```
3. No painel, crie um projeto vazio chamado `teleconsulta` (**New Project → Empty Project**).
4. Dê ao GitHub App do Railway acesso ao repositório. O painel pede isso na primeira vez que um serviço usa o GitHub.
5. Confira que `GITHUB_REPO` em `.railway/railway.ts` é `natannaelicarodev/teleconsulta`.
6. Na raiz do repositório, ligue a pasta ao projeto, veja o plano e aplique:
   ```bash
   railway link              # escolha o projeto teleconsulta
   railway config plan
   railway config apply
   ```
   O `plan` deve mostrar **um serviço novo**, `signaling`, com a origem GitHub (branch `main`), build, start, healthcheck `/health` e a variável `NX_DAEMON`. Se ele mostrar algo para remover ou outro serviço, não aplique: confira se o `link` foi para o projeto certo.
7. No painel, abra o serviço `signaling`:
   - **Settings → Networking → Generate Domain**: gera a URL pública.
   - **Settings → Source**: confira que o deploy automático da branch `main` está ligado (só no painel) e que **Wait for CI** está ligado. Se não estiver, ligue. A opção só aparece depois que o GitHub tiver rodado o workflow com `on: push: branches: [main]`.
   - **Settings → Build**: confira que os watch paths da tabela estão lá.
8. Faça um push na `main`. O deploy fica em `WAITING` até o CI terminar. Depois rode `curl https://<dominio>/health`; a resposta deve ser `{"status":"ok"}`.

## Como saber se está sincronizado

```bash
railway config plan
```

Sem diferenças, o painel está igual ao `railway.ts`. Se mudar algo no painel, rode `railway config plan` e leve a mudança para o arquivo, ou aplique o arquivo de novo.

## Problemas comuns

- `nx: not found` no build: as devDependencies não foram instaladas. O Nx está em devDependencies e roda no build.
- O healthcheck falha: o servidor escuta em `0.0.0.0:$PORT`. Confira se você não definiu uma `PORT` fixa no painel.
- O deploy foi pulado: o CI falhou nesse commit ou passou de 2 horas sem terminar.
