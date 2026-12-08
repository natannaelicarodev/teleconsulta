# Plano — Etapa 2: sinalização e sala de espera

Base: `main` em 32a00d6. Backlog da Etapa 2 (plano-fase-1.md), na ordem:

1. Schemas Zod dos eventos em `libs/shared/contracts`
2. Servidor Socket.IO com salas por consulta
3. REST: médico cria consulta e recebe o link do paciente
4. Sala de espera com admitir e recusar
5. Avisos com `aria-live`

Também entra (risco do plano, primeira vez que o front fala com o servidor): tela "acordando o servidor" com nova tentativa automática.

Fora desta etapa: RTCPeerConnection, perfect negotiation, `/ice-servers`/TURN, controles da chamada (Etapa 3). A tela após "admitido" é um placeholder "Conectando…" sem WebRTC.

## Entrega em 4 PRs (cada um com revisão, verify e CI verdes)

### PR 1 — `feat(contracts): add signaling event and REST schemas` (branch `feat/signaling-contracts`)

Arquivos: `libs/shared/contracts/src/lib/{consultation,signaling-events,acks}.ts` + specs, `index.ts`, `package.json` (dep `zod`); `docs/plano-etapa-2.md` (este plano); `docs/adr/0009-*.md`; `docs/plano-fase-1.md` (tabela de protocolo e nota no backlog).

- REST: `CreateConsultationResponse` `{ consultationId: uuid, doctorKey: string(base64url, 32 bytes) }`; `ConsultationStatusResponse` `{ consultationId, status: 'open' }`.
- Eventos da tabela do plano, um schema por evento, mais dois mapas tipados (`ClientToServerEvents`, `ServerToClientEvents`) usados para tipar Socket.IO nos dois lados:
  - `consultation:join` `{ consultationId, role: 'doctor'|'patient', displayName (trim, 1–60), doctorKey? }` — `doctorKey` obrigatório se `role = doctor` (discriminated union por `role`). **Desvio do plano:** o plano não tem `doctorKey`; sem ele, qualquer um com o link entra como médico e se admite sozinho.
  - `lobby:patient-waiting` `{ patientName }`, `lobby:admit` / `lobby:deny` `{ consultationId }`, `lobby:admitted` / `lobby:denied` `{}`.
  - Ack do `consultation:join` do paciente devolve `participantToken` (base64url, 32 bytes) para retomar o lugar após reconexão (ver "Retorno à sala" no PR 2). Join do paciente aceita `participantToken?`.
  - `displayName`: trim, 1–60, recusa caracteres de controle (`\p{Cc}`).
  - `signal:description` `{ type: 'offer'|'answer', sdp: string ≤ 60 000 }` (sem `rollback`: no perfect negotiation ele é só local e nunca vai pela rede; 60 000 cabe no `maxHttpBufferSize` de 64 KB e cobre ofertas grandes do Firefox com DataChannel e, na Etapa 4, tela), `signal:candidate` `{ candidate: string ≤ 1 000, sdpMid?, sdpMLineIndex?, usernameFragment? }` (espelham `RTCSessionDescriptionInit`/`RTCIceCandidateInit`, sem tipos do DOM na lib).
  - `peer:left` `{ reason: 'left'|'disconnected'|'denied' }`, `call:end` `{ duration: int ≥ 0 }` / `call:ended` `{ duration }`.
- Acks: todo evento cliente→servidor usa ack do Socket.IO com `{ ok: true } | { ok: false, error: 'invalid-payload'|'not-found'|'forbidden'|'room-full'|'not-admitted' }`.
- `HealthResponse` vira schema Zod (`HealthResponseSchema`), mantendo o tipo exportado, para o front validar a resposta do `/health`. Schemas dos acks exportados para o cliente validar o que recebe.
- Testes: válido/ inválido por schema, limites de tamanho, `doctorKey` exigido só para médico, `displayName` com caractere de controle recusado, `rollback` recusado.
- Documentação já neste PR: tabela de protocolo do `plano-fase-1.md` atualizada (`doctorKey`, `participantToken`, acks); backlog registra que a máquina XState da Etapa 3 é parcialmente antecipada (parte da sala de espera) na Etapa 2; ADR 0009 (estado em memória, `doctorKey`, `participantToken`, semântica de retorno à sala).

### PR 2 — `feat(signaling): add consultations REST and socket.io lobby` (branch `feat/signaling-lobby`)

Arquivos: `apps/signaling/src/rooms/consultation-store.ts`, `rooms/lobby-gateway.ts`, `http/consultations.ts`, `@fastify/cors` (ou hook próprio, conforme decisão E1), `config.ts` (`ALLOWED_ORIGINS`), `app.ts`, `main.ts`, specs; `.railway/railway.ts` (env `ALLOWED_ORIGINS`); `docs/deploy/railway.md`. (ADR 0009 entra no PR 1.)

- **Estado em memória** (`ConsultationStore`, sem I/O, relógio injetável): `Map<id, Consultation>` com `doctorKey` e `participantToken` (comparados pelo SHA-256 das duas chaves com `timingSafeEqual`, que exige buffers do mesmo tamanho; chave de tamanho diferente nunca lança), participantes e estado do paciente (`waiting|admitted|denied`).
  - Expiração: consulta que nunca recebeu ninguém expira em 15 min; consulta usada expira 2 h depois do último participante sair.
  - Limite de 500 consultas: ao atingir, descarta a consulta ociosa (sem ninguém conectado) mais antiga em vez de responder 503; só responde 503 se as 500 tiverem gente conectada. Assim um script de POSTs não trava a demo. Reinício ou "sono" do Railway apaga tudo: o front mostra "Consulta não encontrada ou expirada". O heartbeat do Socket.IO mantém o servidor acordado enquanto alguém está conectado.
- **REST:** `POST /consultations` → 201 `CreateConsultationResponse`; `GET /consultations/:id` → 200 ou 404 (id validado com Zod; sem `doctorKey` na resposta). O link do paciente é montado no front (`/consulta/:id`), o servidor não conhece a URL do front.
- **Socket.IO** anexado ao `app.server` do Fastify (sem `fastify-socket.io`, que exige Fastify 4), fechado no `onClose`. `maxHttpBufferSize` 64 KB. CORS de Socket.IO e REST a partir de `ALLOWED_ORIGINS` (lista separada por vírgula; aceita `https://*.teleconsulta-8cv.pages.dev` para os previews, só um nível de subdomínio). Parser no padrão de `parsePort`: em produção (`NODE_ENV=production` ou no Railway, detectado por `RAILWAY_ENVIRONMENT_ID`), `ALLOWED_ORIGINS` ausente ou inválida derruba a subida; o default `http://localhost:4200,http://localhost:4300` vale só fora de produção. Casamento por URL parseada (protocolo + host exatos; curinga só como primeiro rótulo inteiro), nunca por `startsWith`/`endsWith` de string.
- **Salas:** uma sala Socket.IO por consulta; no máximo 1 médico e 1 paciente.
- **Retorno à sala (reconexão).** O Socket.IO cria um socket novo a cada reconexão e não devolve as salas; o servidor só percebe que o antigo morreu após o ping timeout (~45 s). Regras:
  - O cliente reemite `consultation:join` no evento `connect`, a cada reconexão.
  - Médico com `doctorKey` válida **substitui** o socket antigo do papel (o antigo é desconectado sem emitir `peer:left`) e recebe de novo `lobby:patient-waiting` se houver paciente esperando, ou o estado `admitted`.
  - Paciente com `participantToken` válido substitui o socket antigo e retoma `waiting` ou `admitted`. Sem token (outra aba, outra pessoa), com o lugar ocupado → `room-full`.
  - Paciente recusado que volta **com o token da recusa** → `forbidden` enquanto a consulta existir. Quem chega **sem token** entra como paciente novo em `waiting` (se o lugar estiver livre) e o médico pode recusar de novo: uma recusa não tranca a consulta.
  - `peer:left` só sai quando o socket de um papel cai **sem** substituição.
  - Paciente entra → fica `waiting`; médico conectado recebe `lobby:patient-waiting`. Médico que entra depois recebe o aviso no join.
  - `lobby:admit`/`lobby:deny`: só do socket do médico daquela consulta, com paciente `waiting`; senão `forbidden`. Recusado → `lobby:denied` e o servidor desconecta o paciente.
  - **Reserva do paciente (decisão do humano):** quando o socket do paciente cai sem substituto, o lugar fica reservado ao `participantToken` por **60 s** (relógio injetável no store). Dentro do prazo, o paciente com o token retoma `waiting` ou `admitted`, e um paciente sem token (ou com outro token) recebe `room-full`. Passado o prazo, o lugar fica livre e o token antigo deixa de valer (join com ele → tratado como paciente novo sem token, que entra em `waiting` se o lugar estiver livre e recebe um token novo). Motivo: quem fecha a aba perde o token do `sessionStorage`; sem prazo, a consulta travaria. O token de um paciente recusado continua `forbidden` enquanto a consulta existir (regra acima); a recusa libera o lugar na hora, sem reserva.
  - Desconexão sem substituto → `peer:left` (`disconnected`) para o outro lado na hora (o médico vê "Paciente saiu da sala de espera"). Se o paciente voltar com o token dentro dos 60 s, o médico recebe `lobby:patient-waiting` de novo (ou o estado `admitted`). O médico não tem reserva por prazo: a `doctorKey` sempre retoma o papel e ninguém mais consegue ocupá-lo.
  - `signal:*` e `call:end` repassados só entre médico e paciente **admitido** (senão `not-admitted`), sempre ao outro socket da sala, nunca de volta.
  - Todo payload validado com Zod antes de qualquer efeito; inválido → ack `invalid-payload`, sem derrubar a conexão.
  - Logs: só eventos de ciclo (consultationId, papel, motivo). Nunca SDP, candidato, `doctorKey` ou nome.
- **Testes** (Vitest): store com relógio falso (expiração de 15 min sem uso e de 2 h após uso, descarte da ociosa mais antiga no limite, 503 só com todas ocupadas, chave errada, chave de tamanho diferente sem lançar); parser de `ALLOWED_ORIGINS` (falha em produção sem valor, curinga de dois níveis recusado, `http://` recusado quando a regra é `https://`, `teleconsulta-8cv.pages.dev.evil.com` recusado); reserva de 60 s com relógio falso (volta com token dentro de 60 s; novo paciente recusado com `room-full` dentro de 60 s; novo paciente aceito depois de 60 s; token antigo recusado depois de 60 s); retorno à sala (F5 do médico substitui o socket e reenvia o aviso; paciente com token retoma `waiting` e `admitted`; paciente sem token com lugar ocupado → `room-full`; recusado volta com o token → `forbidden`; recusado volta sem token → paciente novo em `waiting`; substituição não emite `peer:left`); REST com `app.inject`; integração com servidor real em porta 0 e `socket.io-client` (dependência de desenvolvimento na raiz, a mesma do front; ADR 0010): fluxo completo, médico chega depois, admitir/recusar, admitir por paciente ou por chave errada, sala cheia, saída do paciente, relay só depois de admitir, payload inválido, CORS recusando origem fora da lista, e um teste que captura o logger e garante que SDP/candidato/nome não aparecem.

### PR 3 — `feat(call-machine): add signaling client and lobby states` (branch `feat/call-machine-lobby`)

Arquivos: `libs/web/call-machine/src/lib/{signaling-client,lobby-machine}.ts` + specs, `package.json` da `call-machine` (dep `xstate`) e `package.json` da raiz (`socket.io-client` sobe de `devDependencies` para `dependencies`; na raiz por causa do override do `ws`, ADR 0010).

- `createSignalingClient(url, socketFactory?)`: embrulha `socket.io-client`, tipado pelos mapas do contracts, valida com Zod tudo que chega do servidor, **inclusive os acks** (inválido vira erro tipado, não `any`), expõe `join/admit/deny/onPatientWaiting/...` e `close()` que remove listeners e desconecta. Reemite `consultation:join` (com `doctorKey` ou `participantToken`) em cada `connect`; expõe o estado da conexão (`connected | reconnecting`) para a UI. Sem React.
- **XState começa aqui, só com a parte da sala de espera**, usando apenas estados de `CALL_STATES`: paciente `preCall → lobby → connecting | denied`; médico fica em `preCall` com o paciente que espera (no máximo 1) no contexto e vai a `connecting` ao admitir; `HANG_UP` global → `ended`. Erros (`not-found`, `room-full`, `forbidden`, conexão perdida) ficam no **contexto** (`error: ...`, `signalingConnection: 'connected' | 'reconnecting'`), não como estados novos. Teste que compara os estados da máquina com `CALL_STATES`. `connecting` é final nesta etapa (sem WebRTC); a Etapa 3 estende a mesma máquina com `connected`/`reconnecting`. Alternativa descartada: um store próprio agora e trocar por XState na Etapa 3 (retrabalho).
- A UI lê a máquina com `useSyncExternalStore` sobre `actor.subscribe`/`getSnapshot` (sem `@xstate/react`).
- Testes: cada transição permitida e as proibidas (ex.: `ADMITTED` em `preCall`, `HANG_UP` de cada estado), com um cliente de sinalização falso; reconexão do cliente reemite o join com a credencial certa; `close()` remove todos os listeners e desconecta.

### PR 4 — `feat(web): add doctor and patient lobby screens` (branch `feat/web-lobby`)

Arquivos (principais): `apps/web/src/app/routes.tsx`, `main.tsx` (QueryClientProvider), `src/lib/env.ts` (`VITE_SIGNALING_URL` validado com Zod; ausente → `http://localhost:3000`; ver "Trava do `VITE_SIGNALING_URL`" abaixo), `vite.config.mts`, `features/consultations/` (API REST + hooks TanStack Query, respostas validadas com Zod), `features/lobby/` (componentes e hooks da sala de espera, anunciador), `features/server-wakeup/` (ou dentro de consultations), `routes/doctor/DoctorPage.tsx`, `routes/consultation/ConsultationPage.tsx`, `routes/home/HomePage.tsx`; `apps/web/package.json` (inputs do `build`: a lista completa que `npx nx show project web --json` mostra hoje — no mínimo `production` e `^production` — **mais** `{ "env": "VITE_SIGNALING_URL" }` e `{ "env": "REQUIRE_PUBLIC_SIGNALING_URL" }`; declarar inputs no `package.json` substitui os inferidos pelo `@nx/vite`, não soma. Saída do `nx show project web --json` antes e depois no corpo do PR); specs; `apps/web-e2e/src/lobby*.spec.ts`; `apps/web-e2e/package.json` (`implicitDependencies: ["web", "signaling"]`, para mudança só no signaling tornar o E2E afetado); `playwright.config.mts` (2º `webServer`: signaling); `.github/workflows/ci.yml` (`VITE_SIGNALING_URL` no build do `deploy-web`, via `env: VITE_SIGNALING_URL: ${{ vars.VITE_SIGNALING_URL }}` no step, nunca interpolada no `run`); guia `docs/deploy/cloudflare-pages.md`; `docs/testes-manuais/etapa-2.md`; `README.md`; `plano-fase-1.md` (marcar itens).

- **Home:** "Entrar como médico" (cria consulta) e, abaixo, o link existente "Testar câmera e microfone". Sem botão "Entrar como paciente" solto: o paciente entra pelo link (ver decisão de produto abaixo).
- **Médico (`/medico/:id`, `doctorKey` em `sessionStorage`, nunca na URL):** link do paciente com botão "Copiar link" e "Abrir como paciente em nova aba"; pré-chamada reaproveitada (componentes de `features/devices`); painel da sala de espera com o nome do paciente, "Admitir" e "Recusar". Admitido → placeholder "Conectando…".
- **Paciente (`/consulta/:id`):** checa a consulta (404 → "Consulta não encontrada ou expirada"); campo "Seu nome" (aviso de dados fictícios); pré-chamada; "Entrar na sala de espera" → "Aguardando o médico admitir você"; admitido → "Conectando…"; recusado → tela própria com foco no título; `room-full` (pode acontecer por até 60 s quando o paciente fecha a aba e reabre o link, por causa da reserva) → "Esta consulta já tem um paciente conectado. Se era você, tente de novo em cerca de 1 minuto." com botão "Tentar de novo".
- **Acordando o servidor:** health check com `retry` do TanStack Query (backoff até ~60 s); após 2 s pendente mostra "Acordando o servidor, isso pode levar alguns segundos" e, se esgotar, erro com "Tentar de novo". Socket.IO usa a própria reconexão; queda durante a espera mostra "Conexão perdida, tentando reconectar".
- **aria-live:** uma região `polite` sempre montada por tela (lição do ADR 0008), mensagens curtas, sem repetir: médico — "Paciente {nome} entrou na sala de espera", "Paciente saiu da sala de espera", "Paciente admitido"; paciente — "Você está na sala de espera", "O médico admitiu você", "O médico recusou a entrada"; ambos — "Acordando o servidor", "Conexão perdida, tentando reconectar". Erros em `role="alert"` sempre montado.
- **Testes de componente** (Testing Library, socket/cliente falso):
  - "Acordando o servidor" com relógio falso: passa de 2 s pendente e mostra o texto; tem sucesso depois de N falhas e entra sozinho; esgota e mostra "Tentar de novo", que funciona. `/health` validado com `HealthResponseSchema`.
  - "Conexão perdida, tentando reconectar" aparece e some com o estado da conexão.
  - Sair da página e a montagem dupla do StrictMode chamam `close()` e não deixam socket nem listener sobrando.
  - O anunciador não repete a mensagem num re-render.
- **Leitor virtual** (`@guidepup/virtual-screen-reader`) para os anúncios do médico e do paciente.
- **E2E** com dois contextos (médico e paciente) contra signaling real local: link → sala de espera → aviso ao médico → admitir → "Conectando…" nos dois; recusar; consulta inexistente; paciente fecha a aba durante a espera e o médico vê "Paciente saiu da sala de espera"; paciente com `context.setOffline(true/false)` vê "Conexão perdida, tentando reconectar" e volta à sala de espera sem `room-full`; F5 do médico com paciente esperando mostra o aviso de novo; `/health` atrasado com `page.route` mostra "Acordando o servidor" (espera pelo texto, sem `waitForTimeout`); axe em cada tela nova; reflow 320 px nas telas novas; o fluxo principal também no projeto `firefox`.
- **Servidores do E2E:** 2º `webServer` com `url: http://localhost:3000/health` e `reuseExistingServer: !isCI`. No CI roda o bundle (`npx nx build signaling && node apps/signaling/dist/main.js`), o mesmo artefato do Railway; localmente pode reaproveitar `nx serve signaling`. O build do web para o E2E usa `VITE_SIGNALING_URL=http://localhost:3000`.
- **Trava do `VITE_SIGNALING_URL` (decisão do humano): só no `deploy-web`.** Variável ausente não quebra o build do CI (job `main`, E2E), o `npm run verify` nem o build local: nesses casos o front usa `http://localhost:3000`. A trava só liga com `REQUIRE_PUBLIC_SIGNALING_URL=true`, definida apenas no step de build do `deploy-web`:

  ```ts
  // apps/web/vite.config.mts
  export default defineConfig(({ mode }) => {
    // Only the deploy-web job sets REQUIRE_PUBLIC_SIGNALING_URL. Local builds,
    // CI builds and `npm run verify` fall back to http://localhost:3000.
    if (process.env['REQUIRE_PUBLIC_SIGNALING_URL'] === 'true') {
      const env = loadEnv(mode, import.meta.dirname, 'VITE_');
      assertPublicSignalingUrl(env['VITE_SIGNALING_URL']);
    }
    return {/* config atual */};
  });

  // assertPublicSignalingUrl (apps/web/src/lib/signaling-url.ts, sem
  // dependência de DOM ou Node; spec ao lado): lança erro, e o build falha,
  // se a URL estiver ausente, não for https:// ou apontar para localhost,
  // 127.0.0.0/8, [::1] ou 0.0.0.0.
  ```

  O arquivo fica em `src/`, dentro do `test.include`, do `tsconfig.app.json` e do lint do `web` (um caminho como `apps/web/build/` ficaria fora dos três). Prova no PR: o spec aparece na saída de `nx test web`.

  ```yaml
  # .github/workflows/ci.yml, job deploy-web
  - run: npx nx build web
    env:
      REQUIRE_PUBLIC_SIGNALING_URL: 'true'
      VITE_SIGNALING_URL: ${{ vars.VITE_SIGNALING_URL }}
  ```

  Prova no PR 4, com a saída no corpo do PR: (a) `npx nx build web --skip-nx-cache` sem a variável passa; (b) `REQUIRE_PUBLIC_SIGNALING_URL=true npx nx build web --skip-nx-cache` sem a variável falha com a mensagem do erro; (c) com `VITE_SIGNALING_URL=http://localhost:3000` e a trava, falha; (d) com uma URL `https://` pública e a trava, passa. Mais testes de unidade de `assertPublicSignalingUrl`.

- **Deploy:** `VITE_SIGNALING_URL` como variável de repositório do GitHub Actions (não é segredo) lida no `nx build web` do `deploy-web`; `ALLOWED_ORIGINS` no `railway.ts` do PR 2 (`railway config plan/apply` manual depois do merge). Previews do Pages falam com o mesmo servidor de produção (só há um ambiente no Railway).

## Dependências novas (todas de produção, versão exata conferida com `npm view` em 2026-12-07)

| Pacote                  | Versão  | Onde                                                                                   | Por quê                                                                               |
| ----------------------- | ------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `zod`                   | 4.6.7   | contracts                                                                              | Validação dos dois lados (regra do CLAUDE.md)                                         |
| `socket.io`             | 4.8.4   | signaling                                                                              | Stack definida no plano                                                               |
| `socket.io-client`      | 4.8.4   | raiz: dev no PR 2 (testes do signaling), produção no PR 3 (call-machine); ver ADR 0010 | Cliente do servidor acima                                                             |
| `xstate`                | 5.33.5  | call-machine                                                                           | Stack definida; adiantado para a sala de espera (PR 3)                                |
| `@tanstack/react-query` | 5.108.6 | web                                                                                    | Stack definida no plano (criar e buscar consulta, retry do wake-up)                   |
| `@fastify/cors`         | 11.4.3  | signaling                                                                              | CORS do REST (Pages → Railway). Opcional: dá para fazer um hook próprio de ~30 linhas |

## Trade-offs e riscos

- Estado em memória: simples e coerente com "sem banco" da fase 1, mas o sono do Railway apaga consultas abertas sem ninguém conectado.
- `doctorKey` em `sessionStorage`: fechar a aba do médico perde a chave (nova consulta resolve). Não é autenticação real; só impede o paciente de se passar pelo médico.
- Previews usando o servidor de produção: um PR com servidor incompatível não é testável no preview. Aceitável na fase 1.
- E2E passa a depender de dois servidores: mais tempo de CI e mais um ponto de falha.

## Testes manuais (para o humano, `docs/testes-manuais/etapa-2.md`)

- Duas abas reais (Chrome): fluxo completo, recusar, fechar a aba do paciente durante a espera.
- Produção: primeira abertura com o Railway dormindo mostra "acordando o servidor" e entra sozinho.
- NVDA real (workflow com etiqueta `nvda`) para os anúncios da sala de espera.
- Com o paciente na sala de espera, F5 na aba do médico: o aviso reaparece e "Admitir" funciona.
- Derrubar o Wi-Fi do paciente por ~10 s durante a espera: aparece "Conexão perdida, tentando reconectar" e ele volta sozinho à sala de espera, sem `room-full`.

## Pontos de implementação (revisão 2, cobrados nos PRs)

- PR 2: `NODE_ENV: 'production'` no `env` do `.railway/railway.ts` (o Railway e o Railpack não garantem essa variável; sem ela, a falha na subida sem `ALLOWED_ORIGINS` nunca dispara e os defaults de localhost valem em produção). Conferir no `railway config plan`. Alternativa: exigir `ALLOWED_ORIGINS` sempre que `RAILWAY_ENVIRONMENT` existir. **Substituído na revisão do PR 2:** `NODE_ENV=production` nas variáveis do serviço também vale no build e faria o `npm ci` pular as `devDependencies`; o servidor passa a detectar o Railway por `RAILWAY_ENVIRONMENT_ID` (`isProductionEnvironment`), e o `railway.ts` não define `NODE_ENV`.
- PR 2: a regra "Desconexão → papel fica livre" precisa conviver com o retorno por token. Resolvido pela decisão do humano: reserva de 60 s (ver "Reserva do paciente" no PR 2).
- PR 3 (desvios pequenos do texto acima, conferidos na revisão do PR 3):
  - O estado da conexão tem cinco valores, não dois: `idle` (nada pedido ainda), `connecting` (primeira conexão), `connected`, `reconnecting` (caiu e o Socket.IO tenta de novo) e `disconnected` (o servidor fechou a conexão de propósito: paciente recusado ou o mesmo participante abriu outra aba; sem nova tentativa). A UI do PR 4 mostra "Conexão perdida, tentando reconectar" só em `reconnecting`.
  - `connecting` não é `type: 'final'`: um estado final pararia a máquina e o `HANG_UP` de `connecting` não teria efeito. Nesta etapa ele só sai por `HANG_UP`. `denied` e `ended` são finais.
  - A máquina é dona do cliente de sinalização recebido no `input`: quando ela para (`ended`, `denied` ou `actor.stop()`), o cliente é fechado.
  - Join recusado (`not-found`, `room-full`, `forbidden`, `timeout`, `invalid-response`) não é reenviado na reconexão; o paciente volta a `preCall` com o erro e tenta de novo pelo `JOIN`. `lobby:admit`/`lobby:deny` sem conexão falham na hora com `disconnected`, porque o Socket.IO enviaria o evento antes do join na próxima conexão.
  - Join sem resposta válida (`timeout`, `invalid-response`, ack de outro papel) fecha a conexão e o estado volta a `idle`: o servidor pode já ter ligado o participante a ela e recusa um segundo join na mesma conexão (`forbidden`). O próximo `join()` abre uma conexão nova. Join recusado pelo servidor mantém a conexão (nada foi ligado).
  - O adaptador `createSocketIoSocket` (socket.io-client real) não tem teste de unidade; a cobertura dele é o E2E do PR 4 contra o signaling real.
  - Os eventos `signal:*` e `call:end` ficam para a Etapa 3 (WebRTC); o cliente desta etapa só trata a sala de espera e `peer:left`.
- PR 4 (o que mudou em relação ao texto acima, conferido na revisão do PR 4):
  - `context.setOffline` de fato não fechou o WebSocket aberto, e `page.routeWebSocket` com `close()` também não chegou ao socket.io-client da página. O E2E usa `controlSignalingNetwork` (`apps/web-e2e/src/lobby-helpers.ts`): guarda os WebSockets da página (`addInitScript`), espera o upgrade do Socket.IO terminar (WebSocket aberto e nenhum long-polling pendente), fecha o WebSocket pela página e recusa as novas requisições do Socket.IO até `restore()`. 10 execuções seguidas: 10 passaram.
  - NVDA real para a sala de espera fica manual (`docs/testes-manuais/etapa-2.md`, seção B): os avisos vêm da ação da outra pessoa e o Guidepup só grava a fala durante um comando dele. Leitor virtual cobre os anúncios em todo PR.
  - `VITE_SIGNALING_URL` é validada por `new URL` em `apps/web/src/lib/signaling-url.ts`, sem Zod: o `apps/web` não declara `zod`, e o mesmo arquivo roda no `vite.config.mts`.
  - `apps/web/package.json` ganhou `"type": "module"`: sem isso, o Vite avisava que importar `src/lib/signaling-url` no config não funcionará com o carregador nativo de config.
  - Anúncio extra para o médico: "Entrada do paciente recusada" depois de "Recusar" (sem ele, a região ficaria com o último aviso).
  - A trava do `VITE_SIGNALING_URL` também está descrita em `docs/deploy/cloudflare-pages.md`, com o passo de criar a variável de repositório.
- PR 4: `context.setOffline` pode não fechar um WebSocket já aberto no Chromium. Provar que "Conexão perdida, tentando reconectar" aparece de fato; se não aparecer, usar `page.routeWebSocket` para fechar a conexão. Rodar o spec 10 vezes seguidas e mostrar o resultado no PR.

## Revisão do senior-reviewer

### Revisão 1 — ESCALAR PARA O HUMANO (3 decisões) e AJUSTES (11 itens)

Ajustes pedidos, todos já incorporados ao plano acima:

1. Retorno à sala após reconexão: join reemitido em cada `connect`, médico com `doctorKey` substitui o socket antigo, `participantToken` para o paciente, recusado que volta recebe `forbidden`, testes de integração e E2E.
2. Limite de 500 consultas sem travar a demo: consulta nunca usada expira em 15 min; no limite, descartar a ociosa mais antiga em vez de responder 503.
3. Remover `rollback` de `signal:description` (é só local no perfect negotiation); `sdp` obrigatório até 60 000.
4. `VITE_SIGNALING_URL` nos inputs de `web:build` (cache do Nx); build de produção falha sem a variável; no workflow, lida por `env` do step.
5. `ALLOWED_ORIGINS` falha cedo em produção; testes de curinga de dois níveis, `http://` e sufixo enganoso.
6. E2E: `implicitDependencies` do `web-e2e` inclui `signaling`; `webServer` em `/health`; no CI, rodar o bundle.
7. Mais testes do que o usuário vê: "acordando o servidor", aba fechada, StrictMode e `close()`, anunciador sem repetição.
8. Documentação no PR 1: tabela de protocolo do plano-fase-1, XState antecipado no backlog, ADR 0009.
9. Erros no contexto da máquina, só estados de `CALL_STATES`, teste comparando; no máximo 1 paciente.
10. `timingSafeEqual` sobre o SHA-256 das chaves (tamanhos diferentes não lançam).
11. Zod também nas respostas: `HealthResponseSchema`, acks validados no cliente, `displayName` sem caracteres de controle.

Não precisam de decisão humana, segundo o revisor: o `doctorKey` (correção de segurança aditiva, registrada no ADR 0009 e na tabela de protocolo) e o repasse de `signal:*` e `call:end` já nesta etapa (está na tabela de protocolo e nos testes de servidor do plano).

### Revisão 2 — APROVADO, com E1, E2 e E3 pendentes

Os 11 ajustes estão no plano e são coerentes entre si; a regra de retorno à sala com `participantToken` e `peer:left` só sem substituição resolve a lacuna principal. O PR 1 não começa antes das decisões E1, E2 e E3. Três pontos ficam para a implementação (seção "Pontos de implementação" acima). Testes manuais do humano depois do PR 4: os cinco da seção "Testes manuais".

### Revisão 3 — AJUSTES (depois das decisões do humano)

1. Regra do paciente recusado contraditória: escolhida a recusa só pelo token (com o token → `forbidden`; sem token → paciente novo em `waiting`), com teste dos dois casos.
2. `assertPublicSignalingUrl` fora de `src/` ficaria sem teste, lint e typecheck: movido para `apps/web/src/lib/signaling-url.ts`.
3. Inputs do `web:build` declarados no `package.json` substituem os inferidos: declarar a lista completa mais as duas variáveis.

Observação: a mensagem de `room-full` do paciente precisa dizer o que fazer (incluída no PR 4).

### Revisão 4 — APROVADO

Os três ajustes estão no plano e batem entre si. Detalhe para o PR 4: o `vite.config.mts` importa `signaling-url.ts` por caminho relativo (o alias `@` não vale no arquivo de configuração do Vite). O texto novo de `room-full` vai na descrição do PR 4, com os demais textos novos, para o Natannael confirmar no merge.

## Decisões do humano (2026-12-07)

- **E1: A.** As 6 dependências, incluindo `@fastify/cors`. XState antecipado só para a sala de espera.
- **E2: A.** Sem botão "Entrar como paciente"; o paciente entra pelo link. Rotas `/medico/:id` e `/consulta/:id` e textos dos anúncios aprovados. O escopo e a instrução da vitrine no `plano-fase-1.md` são atualizados no PR 4.
- **E3: aprovado.** Os passos manuais serão guiados quando chegar a hora.
- **Ajustes pedidos junto com as decisões:** reserva de 60 s do lugar do paciente; trava do `VITE_SIGNALING_URL` só no `deploy-web`; este plano entra no PR 1, junto com o ADR 0009. Incorporados acima.

## Decisões escaladas ao humano (registro das opções)

### E1 — Dependências novas de produção e XState antecipado

O revisor conferiu com `npm view`: as versões existem, os repositórios são os oficiais (colinhacks/zod, socketio/socket.io, statelyai/xstate, TanStack/query, fastify/fastify-cors) e nenhuma tem `preinstall`, `install` ou `postinstall`. Todas, exceto `@fastify/cors`, já estão na stack do plano.

- **Opção A (recomendada):** as 6 da tabela. Prós: tudo é stack oficial, e `@fastify/cors` é do próprio time do Fastify (CORS escrito à mão é fácil de errar). Contras: mais uma dependência no servidor.
- **Opção B:** as 5 sem `@fastify/cors`, com um hook próprio. Prós: uma dependência a menos. Contras: cerca de 30 linhas de código sensível de segurança para manter e testar (preflight, `Vary`, curinga).
- **XState na Etapa 2:** o revisor concorda em adiantar só a parte da sala de espera. Um store próprio agora seria retrabalho na Etapa 3, e o CLAUDE.md já define a `call-machine` como XState. Fica registrado como desvio no backlog.

### E2 — UX e escopo

A home sem "Entrar como paciente" contradiz o escopo do plano-fase-1 ("Login de demonstração: botões 'Entrar como médico' e 'Entrar como paciente'").

- **Opção A (recomendada):** sem o botão de paciente; o paciente entra só pelo link, e a tela do médico tem "Copiar link" e "Abrir como paciente em nova aba". Prós: é o fluxo real e evita um estado sem consulta. Contras: muda o escopo escrito e a instrução da vitrine ("entre como médico numa e como paciente na outra"), que seriam atualizados no PR 4.
- **Opção B:** manter o botão, que pede o link ou o código da consulta. Prós: segue o plano à letra. Contras: tela extra e UX pior.
- Validar também as rotas `/medico/:id` e `/consulta/:id` e os textos dos anúncios (seção "aria-live" do PR 4).

### E3 — Configuração manual fora do repositório

Mudança em configuração de serviço, então é do humano. Recomendação: aprovar, com o passo a passo em `docs/deploy/railway.md` e `docs/deploy/cloudflare-pages.md`. Ordem:

1. Criar a variável de repositório `VITE_SIGNALING_URL` no GitHub (não é segredo), com a URL pública do signaling no Railway.
2. Depois do merge do PR 2, rodar `railway config plan`, conferir que a única diferença é `ALLOWED_ORIGINS` (`https://teleconsulta-8cv.pages.dev,https://*.teleconsulta-8cv.pages.dev`), e rodar `railway config apply`.
3. Os dois passos precisam estar feitos antes do deploy de produção do PR 4.

O domínio do Pages é `teleconsulta-8cv.pages.dev` (o subdomínio `teleconsulta` já estava em uso; o nome do projeto continua `teleconsulta`, ver `docs/deploy/cloudflare-pages.md`). Os previews (`https://<branch>.teleconsulta-8cv.pages.dev`) usam o mesmo servidor de produção, porque só há um ambiente no Railway.
