# Deploy do servidor de sinalização (Railway)

O serviço `signaling` é definido em código, em [`.railway/railway.ts`](../../.railway/railway.ts), com o Infrastructure as Code (IaC) do Railway. Por que IaC e não `railway.json`: [ADR 0004](../adr/0004-railway-iac.md).

O Railway **não lê** `.railway/` durante o deploy. O arquivo só tem efeito quando você roda `railway config apply`. O deploy do código acontece sozinho a cada push na `main`, depois que o CI passa.

## O que está no código e o que fica no painel

| Configuração                | Onde            | Valor                                                                                                       |
| --------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------- |
| Repositório e branch        | `railway.ts`    | `main`                                                                                                      |
| Wait for CI (`checkSuites`) | `railway.ts`    | ligado                                                                                                      |
| Builder                     | `railway.ts`    | Railpack                                                                                                    |
| Comando de build            | `railway.ts`    | `npx nx build signaling`                                                                                    |
| Watch paths                 | `railway.ts`    | `apps/signaling/**`, `libs/shared/**`, `package.json`, `package-lock.json`, `nx.json`, `tsconfig.base.json` |
| Comando de start            | `railway.ts`    | `node apps/signaling/dist/main.js`                                                                          |
| Healthcheck                 | `railway.ts`    | `/health`                                                                                                   |
| Variável `NX_DAEMON`        | `railway.ts`    | `false`                                                                                                     |
| Domínio público             | painel          | gerado pelo Railway                                                                                         |
| Permissão do GitHub App     | painel e GitHub | acesso ao repositório                                                                                       |
| `PORT`                      | Railway injeta  | não configurar                                                                                              |

Wait for CI e watch paths existem nos tipos do SDK (`source.checkSuites`, `build.watchPatterns`), mas a página de referência do IaC não fala deles. Depois do primeiro `apply`, confira no painel que os dois aparecem aplicados (passo 7).

O plano gratuito põe o serviço para dormir depois de 5 a 10 minutos sem tráfego e o acorda na requisição seguinte. Isso já vem ligado; não existe configuração para isso.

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
5. Em `.railway/railway.ts`, troque `GITHUB_REPO` por `<seu-usuario>/<repo>`. Depois faça commit (`chore(repo): set railway github repo`).
6. Na raiz do repositório, ligue a pasta ao projeto, veja o plano e aplique:
   ```bash
   railway link              # escolha o projeto teleconsulta
   railway config plan
   railway config apply
   ```
   O `plan` deve mostrar **um serviço novo**, `signaling`, com a origem GitHub (branch `main`), build, start, healthcheck `/health` e a variável `NX_DAEMON`. Se ele mostrar algo para remover ou outro serviço, não aplique: confira se o `link` foi para o projeto certo.
7. No painel, abra o serviço `signaling`:
   - **Settings → Networking → Generate Domain**: gera a URL pública.
   - **Settings → Source**: confira que **Wait for CI** está ligado. Se não estiver, ligue. A opção só aparece depois que o GitHub tiver rodado o workflow com `on: push: branches: [main]`.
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
