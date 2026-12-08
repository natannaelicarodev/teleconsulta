# 10. Override do `ws` no `engine.io-client`

- Status: aceito
- Data: 2026-12-08
- Remoção acompanhada na issue [#18](https://github.com/natannaelicarodev/teleconsulta/issues/18)

## Contexto

O `socket.io-client` 4.8.4 (versão mais recente) depende do `engine.io-client` 6.6.8 (também a mais recente), que declara `ws ~8.21.0`. Todo `ws` de 8.0.0 até antes de 8.23.0 tem o aviso de gravidade alta [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) (CVE-2026-140009): o `ws` responde a cada ping com um pong sem limite de fila, e um servidor malicioso pode esgotar a memória do cliente mandando pings em excesso. A correção está no 8.23.0.

O `socket.io-client` entra no projeto como dependência de desenvolvimento, para os testes de integração do `signaling` (PR 2 da Etapa 2), e como dependência de produção, para a `call-machine` (PR 3). O CI roda `npm audit --omit=dev --audit-level=high`, que falharia a partir do PR 3.

O risco real é baixo:

- **No navegador**, o `engine.io-client` usa o `WebSocket` nativo. O `ws` é um pacote de Node e não entra no bundle do front.
- **No Node**, o `ws` só roda nos testes do `signaling`, que conectam ao nosso próprio servidor local. O servidor de produção usa o `engine.io`, que já pede `ws ^8.23.0`.

## Decisão

- Override com escopo mínimo no `package.json` da raiz, no mesmo estilo do [ADR 0003](0003-eslint-10-com-override-jsx-a11y.md):
  ```json
  "overrides": {
    "engine.io-client": { "ws": "8.23.1" }
  }
  ```
  Só o `ws` que o `engine.io-client` usa é forçado; nenhum outro pacote é afetado.
- O `socket.io-client` é declarado no `package.json` da **raiz**, nunca no de um workspace. No npm 11.9.0, quando já existe `package-lock.json`, o arborist monta a árvore a partir do lockfile (`load-virtual.js`) sem repassar os `overrides` da raiz aos pacotes de workspace; só a leitura do `node_modules` (`load-actual.js`) faz isso. Com o `socket.io-client` em `apps/signaling`, o override foi ignorado e o lockfile ficou com `ws` 8.21.3. Declarado na raiz, a dependência sai de um nó que tem os overrides. Por isso ele fica nas `devDependencies` da raiz (testes do `signaling`) e, no PR 3, nas `dependencies` da raiz, como o `react` e as demais dependências de terceiros do front.
- **O npm não substitui uma entrada já travada no lockfile.** Mesmo com o `socket.io-client` na raiz, o `npm install` reconheceu o override mas manteve a entrada aninhada `node_modules/engine.io-client/node_modules/ws` em 8.21.3, e o `npm ls ws` passou a acusar `ws@8.21.3 invalid: "8.23.1" from node_modules/engine.io-client`. A correção foi apagar do `package-lock.json` só essa entrada (22 linhas, sem mexer no `node_modules`) e rodar `npm install` de novo: o `engine.io-client` passou a usar o `node_modules/ws` 8.23.1 da raiz (deduped), e o `npm audit --audit-level=high` ficou sem nenhum aviso alto. Vale para qualquer override novo sobre um pacote que já está no lockfile: conferir com `npm ls <pacote> --package-lock-only` que nenhuma entrada ficou `invalid`. Sem `--package-lock-only`, o `npm ls ws` pode falhar nesta árvore com `Cannot read properties of null (reading 'edgesOut')`, outro sintoma do mesmo problema do arborist com workspaces; a leitura só do lockfile funciona.
- Os testes de integração do `signaling` com o `socket.io-client` real provam que o cliente funciona com o `ws` 8.23.1 (mesma linha 8.x, só correções).
- O `npm audit --omit=dev --audit-level=high` do CI continua bloqueando avisos altos em produção. Não abrimos exceção no audit.

## Consequências

- O CI continua verde sem afrouxar o portão de segurança.
- Forçamos um `ws` fora da faixa que o `engine.io-client` declara (`~8.21.0`). Como é a mesma versão maior e a diferença são correções, o risco de quebra é baixo, e os testes de integração cobrem o caminho que usamos.
- **Quando remover:** assim que sair um `engine.io-client` cujo intervalo de `ws` já aceite `>= 8.23.0` e o `socket.io-client` resolver para ele. Conferir com `npm view engine.io-client dependencies.ws`. O passo a passo está na issue [#18](https://github.com/natannaelicarodev/teleconsulta/issues/18); ao remover, este ADR passa a "substituído".
