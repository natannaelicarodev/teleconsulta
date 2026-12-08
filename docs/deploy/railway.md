# Deploy do servidor de sinalização (Railway)

O serviço `signaling` é definido em código, em [`.railway/railway.ts`](../../.railway/railway.ts), com o Infrastructure as Code (IaC) do Railway. Por que IaC e não `railway.json`: [ADR 0004](../adr/0004-railway-iac.md).

O Railway **não lê** `.railway/` durante o deploy. O arquivo só tem efeito quando você roda `railway config apply`. O deploy do código acontece sozinho a cada push na `main`, depois que o CI passa.

## O que está no código e o que fica no painel

**No código** (`.railway/railway.ts`; `railway config plan` compara estes itens com o Railway):

| Configuração                              | Valor                                                                                                                                                                                                            |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repositório e branch                      | `natannaelicarodev/teleconsulta`, `main`                                                                                                                                                                         |
| Builder                                   | Railpack                                                                                                                                                                                                         |
| Comando de build                          | `npx nx build signaling`                                                                                                                                                                                         |
| Comando de start                          | `node apps/signaling/dist/main.js`                                                                                                                                                                               |
| Healthcheck                               | `/health`                                                                                                                                                                                                        |
| Dormir quando ocioso (`sleepApplication`) | `true`: o plano Free é serverless. O front trata o "acordando o servidor" (Etapa 2).                                                                                                                             |
| Variável `NX_DAEMON`                      | `false`                                                                                                                                                                                                          |
| Variável `ALLOWED_ORIGINS`                | `https://teleconsulta-8cv.pages.dev,https://*.teleconsulta-8cv.pages.dev`: origens do front que podem chamar a API e abrir o Socket.IO (produção e previews do Pages). Sem ela, em produção, o servidor não sobe |
| Wait for CI (`source.checkSuites`)        | `true`                                                                                                                                                                                                           |
| Watch paths (`build.watchPatterns`)       | `apps/signaling/**`, `libs/shared/**`, `package.json`, `package-lock.json`, `nx.json`, `tsconfig.base.json`, `.nvmrc`, `.npmrc`                                                                                  |

**Só no painel** (o IaC não gerencia estes itens):

| Configuração                           | Onde                                    |
| -------------------------------------- | --------------------------------------- |
| Auto deploy a cada push na branch      | Settings → Source                       |
| Domínio público                        | Settings → Networking → Generate Domain |
| Permissão do GitHub App no repositório | painel do Railway e GitHub              |
| `PORT`                                 | injetada pelo Railway; não configure    |

Watch paths e Wait for CI são gerenciados pelo IaC. Testado na prática: o painel mostrou os `watchPatterns` do arquivo, e com o Wait for CI desligado no painel o `railway config plan` acusou `source.checkSuites (null → true)`. `.nvmrc` e `.npmrc` entram nos watch paths porque o Railpack lê a versão do Node do `.nvmrc` e o `npm ci` lê o `.npmrc`.

## Passo a passo (uma vez)

Antes de começar, o repositório precisa estar no GitHub com o CI rodando na `main`.

1. Crie a conta em railway.com entrando com o GitHub. Plano Free: sem cartão. Se pedir cartão, pare.
2. Instale a CLI e faça login:
   ```bash
   npm install -g @railway/cli
   railway login
   ```
   **No Windows**, faça também o ajuste da seção [Windows: erro "requires Railway CLI 5.42.1"](#windows-erro-requires-railway-cli-5421).
3. No painel, crie um projeto vazio chamado `teleconsulta` (**New Project → Empty Project**).
4. Dê ao GitHub App do Railway acesso ao repositório. O painel pede isso na primeira vez que um serviço usa o GitHub.
5. Confira que `GITHUB_REPO` em `.railway/railway.ts` é `natannaelicarodev/teleconsulta`.
6. Na raiz do repositório, ligue a pasta ao projeto, veja o plano e aplique:
   ```bash
   railway link              # escolha o projeto teleconsulta
   railway config plan
   railway config apply
   ```
   O `plan` deve mostrar **um serviço novo**, `signaling`, com a origem GitHub (branch `main`), Wait for CI, build, watch paths, start, healthcheck `/health`, `sleepApplication` e a variável `NX_DAEMON`. Se ele mostrar algo para remover ou outro serviço, não aplique: confira se o `link` foi para o projeto certo.
7. No painel, abra o serviço `signaling`:
   - **Settings → Networking → Generate Domain**: gera a URL pública.
   - **Settings → Source**: confira que o deploy automático da branch `main` está ligado (só no painel).
8. Faça um push na `main`. O deploy fica em `WAITING` até o CI terminar. Depois rode `curl https://<dominio>/health`; a resposta deve ser `{"status":"ok"}`.

## Depois de mudar o `railway.ts`

O merge na `main` não aplica o arquivo: rode `plan` e `apply` à mão, na raiz. Quando o PR traz uma variável de que o código novo depende (como `ALLOWED_ORIGINS` na Etapa 2), faça isso **logo antes do merge**, com o `railway.ts` da branch: a variável nova não afeta a versão atual do servidor, e o deploy do merge já sobe com ela.

```bash
railway config plan
```

Confira que as diferenças são só as do PR (na Etapa 2, só `ALLOWED_ORIGINS`) e então rode `railway config apply`. Se a variável `ALLOWED_ORIGINS` faltar no Railway, o servidor para na subida com `ALLOWED_ORIGINS is required in production`: é proposital, para nunca aceitar só `localhost` em silêncio. O servidor reconhece que está no Railway pela variável `RAILWAY_ENVIRONMENT_ID`, que o próprio Railway injeta.

## Segredos do TURN

`CLOUDFLARE_TURN_KEY_ID` e `CLOUDFLARE_TURN_API_TOKEN` (Etapa 3, [ADR 0011](../adr/0011-credenciais-turn.md)) são segredos: os valores ficam só no painel do Railway, e o `railway.ts` marca as duas com `preserve()`. Crie as duas no painel **antes** do `plan`/`apply` e do merge (passo a passo em [cloudflare-turn.md](cloudflare-turn.md)). Sem elas, o servidor para na subida em produção, como com `ALLOWED_ORIGINS`.

Não defina `NODE_ENV` nas variáveis do serviço: elas também valem durante o build, e com `NODE_ENV=production` o `npm ci` deixa de fora as `devDependencies` de que o build precisa (`nx`, `esbuild`).

## Como saber se está sincronizado

```bash
railway config plan
```

Sem diferenças, o painel está igual ao `railway.ts`. Se mudar algo no painel, rode `railway config plan` e leve a mudança para o arquivo, ou aplique o arquivo de novo.

## Problemas comuns

### Windows: erro "requires Railway CLI 5.42.1"

O `railway config plan` falha com `This version of railway/iac requires Railway CLI 5.42.1 or newer`, mesmo com a CLI mais nova. Não é questão de versão.

Ao ser carregado pela CLI, o SDK `railway` (todas as versões de 3.18.0 a 3.20.3) roda `execFileSync(process.env._ || "railway", ["--version"])`. Instalada pelo npm, a CLI só cria `railway.cmd` e `railway.ps1`, e o Node não executa esses arquivos sem shell: dá `ENOENT` ou `EINVAL`. O SDK captura esse erro e mostra a mensagem de versão antiga.

Correção, uma vez só: coloque a pasta do `railway.exe` no início do PATH do usuário.

```powershell
$bin = "$env:APPDATA\npm\node_modules\@railway\cli\bin"
[Environment]::SetEnvironmentVariable('Path', "$bin;" + [Environment]::GetEnvironmentVariable('Path', 'User'), 'User')
```

Feche e abra o terminal, rode `(Get-Command railway).Source` e confira que o caminho termina em `railway.exe`. Alternativas que também resolvem: instalar a CLI com `scoop install railway`, ou usar o WSL, que é o caminho que a documentação do Railway recomenda no Windows.

Para uma sessão só, sem mexer no PATH: `$env:_ = "$env:APPDATA\npm\node_modules\@railway\cli\bin\railway.exe"`.

### Outros

- `nx: not found` no build: as devDependencies não foram instaladas. O Nx está em devDependencies e roda no build.
- O healthcheck falha: o servidor escuta em `0.0.0.0:$PORT`. Confira se você não definiu uma `PORT` fixa no painel.
- O deploy foi pulado: o CI falhou nesse commit ou passou de 2 horas sem terminar.
