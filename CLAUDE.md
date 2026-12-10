# CLAUDE.md — Teleconsulta

## O projeto

Plataforma de teleconsulta médico ↔ paciente, feita para portfólio. A fase atual é a **fase 1**: pré-chamada, sala de espera e videochamada 1:1 com WebRTC nativo.

Fases futuras (NÃO implementar agora):

- Fase 2: transcrição e resumo da consulta com IA
- Fase 3: prontuário colaborativo em tempo real (Yjs)
- Fase 4: divisão em microfrontends (Module Federation)

Se uma tarefa parecer exigir algo de uma fase futura, pare e pergunte.

O plano completo está em `docs/plano-fase-1.md` (escopo, arquitetura, protocolo de sinalização, backlog por etapas, testes e deploy). Leia antes de planejar qualquer etapa e siga o backlog na ordem. Se algo no plano parecer errado ou desatualizado, avise em vez de improvisar.

## Papéis

- **Decisões de arquitetura fora do plano ou dos ADRs são minhas (Natannael).** O revisor as escala para mim; o resto dos planos ele aprova.
- Antes de qualquer mudança com mais de um arquivo, prepare um plano curto: arquivos afetados, abordagem e trade-offs.
- **Revisor automático:** antes de me apresentar um plano e antes de declarar um PR pronto, chame o subagente `senior-reviewer` (`.claude/agents/senior-reviewer.md`). Conforme a resposta:
  - **AJUSTES:** corrija e peça nova revisão, até APROVADO, sem me chamar no meio.
  - **APROVADO:** abra ou atualize o PR e só então me avise, com link, resumo e os testes manuais que ele listar.
  - **ESCALAR PARA O HUMANO:** pare e me traga a decisão com as opções.
- Planos aprovados pelo revisor não precisam da minha aprovação, exceto o que ele escala.
- Commit e push são permitidos em branches `feat/`, `fix/`, `chore/`, `docs/`, `test/` e `ci/`, nunca na `main`. Merge e aprovação de PR continuam sendo só meus.
- Se o `senior-reviewer` não estiver disponível na sessão, me avise. Nunca simule a revisão.
- Não adicione dependências novas sem perguntar e explicar por quê. Versões exatas (`.npmrc` tem `save-exact=true`); confira a versão estável com `npm view <pacote> version`.
- Quando usar um conceito de WebRTC (SDP, ICE, perfect negotiation, getStats), explique em 2 ou 3 frases o que o código faz. Preciso entender tudo para explicar numa entrevista.

## Stack

- Monorepo: Nx
- Front (`apps/web`): React + TypeScript + Vite, React Router, Tailwind CSS 4, shadcn/ui + Radix, TanStack Query
- Estado da chamada: XState (`libs/web/call-machine`)
- WebRTC: API nativa do navegador (`libs/web/webrtc`). **Proibido usar SDKs de vídeo** (LiveKit, Daily, Agora, Twilio, simple-peer etc.)
- Sinalização (`apps/signaling`): Node.js + Fastify + Socket.IO
- Contratos (`libs/shared/contracts`): schemas Zod dos eventos, usados no front e no servidor
- Testes: Vitest, Testing Library, Playwright (`apps/web-e2e`), @axe-core/playwright
- Qualidade: ESLint, Prettier, Husky, lint-staged, commitlint

## Comandos

```bash
npx nx serve web                     # front em modo dev (http://localhost:4200)
npx nx serve signaling               # servidor de sinalização (http://localhost:3000/health)
npx nx test <projeto>                # testes de unidade de um projeto
npx nx typecheck <projeto>           # checagem de tipos (o build do Vite não checa)
npx nx e2e web-e2e                   # testes E2E com Playwright
npx nx format:check --all            # formatação
npx nx affected -t lint test build typecheck   # o que o CI roda (+ format:check, e2e, npm audit)
npm run verify                       # verificação completa: format:check + lint test build typecheck e2e
```

Antes de dizer que uma tarefa terminou, rode `npm run verify` e mostre o resultado.

## Arquitetura

```
apps/web            → telas e componentes React; NÃO contém lógica de WebRTC
apps/signaling      → salas, sala de espera, repasse de SDP/ICE, GET /ice-servers
apps/web-e2e        → Playwright
libs/shared/contracts   → schemas Zod + tipos dos eventos
libs/web/media          → lógica pura de mídia: dispositivos, getUserMedia, erros tipados, nível de áudio (sem React)
libs/web/webrtc         → RTCPeerConnection, perfect negotiation, getStats (sem React)
libs/web/call-machine   → máquina de estados XState da chamada
.railway/               → projeto Nx infra-railway: infraestrutura do Railway (IaC)
docs/adr/               → registros de decisões técnicas
```

Tags do Nx (garantidas por `@nx/enforce-module-boundaries` no `eslint.config.mjs` da raiz):

- `scope:web` → `scope:web`, `scope:shared` · `scope:signaling` → `scope:shared` · `scope:shared` → `scope:shared` · `scope:infra` → nada do workspace
- `type:app` → `type:state`, `type:media`, `type:contracts` · `type:state` → `type:webrtc`, `type:media`, `type:contracts` · `type:media` → `type:contracts` · `type:webrtc` → `type:contracts`
- `type:media`, `type:webrtc`, `type:state` e `type:contracts` não importam React.
- Projeto novo precisa de tags de scope e type; regra nova de fronteira se prova com um import proibido no lint.

Regras:

- `libs/web/webrtc` e `libs/web/media` não importam React nem nada de `apps/`.
- Lógica de mídia (dispositivos, streams, erros, nível de áudio) fica em `libs/web/media`; os hooks em `apps/web/src/features/devices` só a usam. Erros de mídia são um tipo discriminado, não strings.
- Componentes não chamam `RTCPeerConnection` diretamente; falam com a máquina de estados. O lint bloqueia `apps/web` de importar `@teleconsulta/webrtc` e de usar o global `RTCPeerConnection`. Tipos de WebRTC que a UI precisar são reexportados por `call-machine`.
- Todo evento de Socket.IO tem schema em `libs/shared/contracts` e é validado com Zod nos dois lados.
- O servidor nunca recebe mídia. Vídeo, áudio e chat (RTCDataChannel) vão direto entre os navegadores.
- Credenciais TURN são criadas no servidor pela API da Metered: uma credencial compartilhada de validade limitada (4 h), com rotação (ADR 0011), entregue pelo `GET /ice-servers` só a participantes de consulta com paciente admitido. A `secretKey` da Metered nunca sai do servidor nem aparece em log. Nunca colocar segredo no front.

## Infraestrutura (custo zero, sem cartão)

- Front: Cloudflare Pages, deploy por GitHub Actions (Direct Upload com wrangler, job `deploy-web`) só depois do CI passar: preview no PR, produção na `main`. Sem integração Git do Pages. Guia: `docs/deploy/cloudflare-pages.md`.
- Sinalização: Railway (plano Free), definido em `.railway/railway.ts` (IaC, ADR 0004). Mudou o arquivo: `railway config plan` e `railway config apply` (manual). Sem `railway.json` (descontinuado). Build: `apps/signaling/dist/main.js` (esbuild empacota as libs). Guia: `docs/deploy/railway.md`.
- O servidor dorme quando fica ocioso: o front precisa mostrar "acordando o servidor" e tentar de novo sozinho.
- STUN: `stun.cloudflare.com` (público, sem conta). TURN: Metered (plano gratuito, sem cartão, 500 MB por mês, acima disso o TURN para até o mês seguinte; ADR 0011)
- CI/CD: GitHub Actions em repositório público
- Não sugira serviços pagos nem que peçam cartão de crédito.

## Lint (ESLint 10)

- `eslint-plugin-jsx-a11y` e `eslint-plugin-react` rodam no ESLint 10 por override com escopo mínimo no `package.json` (ADR 0003). Não use `--legacy-peer-deps`.
- `settings.react.version` está fixo em `apps/web/eslint.config.mjs` (`'detect'` quebra no ESLint 10). Ao atualizar o React, atualize essa versão.
- `web:lint-rules` (`apps/web/eslint-fixtures/`) falha se as regras de a11y, hooks ou `RTCPeerConnection` pararem de disparar. Não corrija o fixture.

## Estados da chamada

`preCall → lobby → connecting → connected ⇄ reconnecting → ended`, mais `denied` a partir de `lobby`.

- O médico vai de `preCall` direto para `connecting` ao admitir o paciente.
- `connecting → ended` quando a conexão falha ou não conecta em 30 s; `reconnecting → ended` depois de 30 s sem voltar.
- `HANG_UP` é um evento global que leva a `ended`.
- Toda transição nova precisa de teste em `libs/web/call-machine`.

## Convenções de código

- Código, nomes de variáveis, arquivos e commits em **inglês**. Textos da interface em **português**.
- TypeScript estrito. Sem `any`; use `unknown` + validação com Zod.
- Componentes funcionais, um por arquivo, nome em PascalCase.
- Pastas por feature: `features/call`, `features/lobby`, `features/devices`, `features/chat`.
- Erros esperados (permissão negada, dispositivo ausente, rede caiu) têm tela ou mensagem própria. Nunca engolir erro com `catch {}` vazio.
- Liberar recursos: parar tracks (`track.stop()`), fechar `RTCPeerConnection` e remover listeners ao sair.

## Acessibilidade (obrigatório)

- Todo controle funciona pelo teclado e tem rótulo acessível (`aria-label` quando não há texto visível).
- Mudanças importantes são anunciadas com `aria-live` (paciente entrou, conectado, reconectando, chamada encerrada).
- Estado de botões alternáveis com `aria-pressed` (microfone, câmera, compartilhar tela).
- Contraste mínimo WCAG AA. Cada tela nova ganha um teste axe no E2E.

## Testes

- Testes junto com o código, na mesma tarefa.
- No CI, o E2E roda na imagem oficial do Playwright, fixada por digest em `apps/web-e2e/Dockerfile`. Ao atualizar `@playwright/test`, atualize a imagem (tag e digest) no mesmo PR; o job `Playwright image` falha se as versões forem diferentes.
- E2E com dois contextos do Playwright (médico e paciente) e Chromium com:
  `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream`
- Não use `waitForTimeout`; espere por estado visível na tela.
- E2E também no Firefox (projetos `firefox*`, mídia falsa por `firefoxUserPrefs`) e reflow a 320 px. Cada projeto declara o `testMatch` dos próprios arquivos.
- Leitor de tela em duas camadas (ADR 0008): o leitor virtual (`@guidepup/virtual-screen-reader`) roda no `nx test web` e bloqueia o merge; o NVDA real (`.github/workflows/screen-reader.yml`, `apps/web-e2e/src/screen-reader/*.nvda.ts`) não bloqueia e roda com a etiqueta `nvda` no PR, por Actions → Run workflow ou toda segunda na `main`. Nunca rode o NVDA na máquina local.

## Git

- A partir da Etapa 1: uma tarefa por branch (`<tipo>/<descricao-curta>`, com tipo `feat`, `fix`, `chore`, `docs`, `test` ou `ci`), PR para a `main` e merge só com o CI verde. Nada direto na `main`.
- Conventional Commits com escopo opcional da lista do `commitlint.config.mjs`: `web`, `web-e2e`, `signaling`, `contracts`, `webrtc`, `media`, `call-machine`, `ci`, `deps`, `docs`, `repo`. Ex.: `feat(web): add screen sharing`.
- O título do PR vira o commit do squash e é validado pelo commitlint no CI (check `Conventional Commits title`).
- Actions do GitHub fixadas por SHA com comentário da versão; o Dependabot (`github-actions` e a imagem do Playwright, mensal) atualiza.
- Commits pequenos. Commit e push sem pedir só nas branches da seção "Papéis" (`feat/`, `fix/`, `chore/`, `docs/`, `test/`, `ci/`); nunca na `main`. Não pule hooks (`--no-verify`).

## Dados e LGPD

- Apenas dados fictícios. Nada de gravação de áudio ou vídeo.
- Não registrar SDP, candidatos ICE ou conteúdo do chat em logs de produção.

## Quando estiver em dúvida

Pergunte. Prefiro uma pergunta a uma suposição errada.
