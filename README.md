# Teleconsulta

[![CI](https://github.com/natannaelicarodev/teleconsulta/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/natannaelicarodev/teleconsulta/actions/workflows/ci.yml)
[![Deploy (Cloudflare Pages)](https://img.shields.io/website?url=https%3A%2F%2Fteleconsulta-8cv.pages.dev&label=deploy&up_message=online&down_message=offline)](https://teleconsulta-8cv.pages.dev)

Plataforma de teleconsulta entre médico e paciente, com videochamada 1:1 feita com **WebRTC nativo**, sem SDK de vídeo pronto. É um projeto de portfólio.

**Demo:** https://teleconsulta-8cv.pages.dev · **Sinalização:** https://signaling-production-ea1c8c28.up.railway.app/health (no plano gratuito o servidor dorme quando fica ocioso; a primeira requisição pode levar alguns segundos)

> **Status:** Etapas 1 (pré-chamada) e 2 (sinalização e sala de espera) concluídas. A próxima é a Etapa 3: chamada 1:1.

> **Dados e LGPD:** só dados fictícios. Nada é gravado. Vídeo, áudio e chat vão direto entre os navegadores; o servidor nunca recebe mídia.

## O que já funciona

**Sala de espera** ([início](https://teleconsulta-8cv.pages.dev)): entre como médico e use "Abrir como paciente em nova aba".

- O médico cria a consulta e recebe o link do paciente, com "Copiar link". A chave do médico fica só na aba (`sessionStorage`), nunca na URL ([ADR 0009](docs/adr/0009-consultas-em-memoria-e-credenciais-da-sala.md)).
- O paciente abre o link, digita um nome fictício, testa câmera e microfone e entra na sala de espera. O médico é avisado e admite ou recusa.
- Se a conexão cai, os dois veem "Conexão perdida, tentando reconectar" e voltam sozinhos; o paciente mantém o lugar por 60 s.
- O servidor gratuito dorme quando ocioso: depois de 2 s sem resposta, a tela mostra "Acordando o servidor" e tenta de novo sozinha por cerca de 1 minuto.
- Avisos com `aria-live` em cada mudança (paciente entrou, admitido, recusado, conexão perdida).
- Sinalização em Fastify + Socket.IO (`apps/signaling`), contratos em Zod validados nos dois lados (`libs/shared/contracts`) e a sala de espera numa máquina XState (`libs/web/call-machine`).

**Pré-chamada** ([/pre-chamada](https://teleconsulta-8cv.pages.dev/pre-chamada)):

- Preview da câmera. Câmera e microfone ligam e desligam de forma independente. Mutar o microfone não reinicia o vídeo ([ADR 0007](docs/adr/0007-microfone-mudo-por-track-enabled.md)).
- Escolha de câmera, microfone e saída de áudio (a saída só onde o navegador suporta `setSinkId`). A escolha fica salva no navegador e é recuperada pelo id ou, se o id mudar, pelo nome do dispositivo.
- Medidor de volume do microfone (Web Audio API). Se o navegador suspender o áudio até o primeiro clique, aparece o botão "Ativar medidor de áudio".
- "Testar microfone": você ouve a própria voz ao vivo, sem gravação e sem o cancelamento de eco, que cortaria a voz.
- Telas para permissão negada, dispositivo ausente, dispositivo em uso e dispositivo desconectado no meio do uso.
- Teclado e leitor de tela: rótulos acessíveis, `aria-pressed` nos botões de alternância e anúncios com `aria-live`.

Toda a lógica de mídia fica em `libs/web/media`, sem React, e roda como um loop de reconciliação ([ADR 0006](docs/adr/0006-midia-local-por-reconciliacao.md)).

**Testes:**

- **Automatizados em todo PR:** unidade e componente (Vitest); E2E no **Chromium e no Firefox** com dispositivos falsos (Playwright), com axe em cada estado da tela e reflow a 320 px; e um **leitor de tela virtual** que confere o que é anunciado em cada controle e em cada aviso.
- **NVDA real automatizado:** o mesmo roteiro, com o NVDA de verdade no Chrome de um runner Windows. Roda pelo workflow manual, pela etiqueta `nvda` no PR ou toda semana, sem bloquear o merge ([ADR 0008](docs/adr/0008-leitor-de-tela-em-duas-camadas.md)).
- **Validação manual** no Chrome do Windows, com hardware real (webcam Logi C270 e microfone USB Fifine).
- **Ainda não validados:** Safari no macOS e no iOS, e Chrome no Android.

Detalhes e resultado de cada item nos checklists de testes da [Etapa 1](docs/testes-manuais/etapa-1.md) e da [Etapa 2](docs/testes-manuais/etapa-2.md).

## Stack

| Camada                         | Escolha                                                         |
| ------------------------------ | --------------------------------------------------------------- |
| Monorepo                       | Nx 24 (npm workspaces, TypeScript project references)           |
| Front (`apps/web`)             | React 19, TypeScript 6, Vite 8, Tailwind CSS 4                  |
| Sinalização (`apps/signaling`) | Node.js 24, Fastify 5 (Socket.IO entra na Etapa 2)              |
| Mídia                          | WebRTC nativo (`RTCPeerConnection`, `RTCDataChannel`)           |
| Testes                         | Vitest 5, Testing Library, Playwright                           |
| Qualidade                      | ESLint 10, Prettier, Husky, lint-staged, commitlint             |
| CI/CD                          | GitHub Actions, Cloudflare Pages (front), Railway (sinalização) |

Ainda não instaladas, entram nas próximas etapas: React Router, XState, Zod, Socket.IO, shadcn/ui, TanStack Query e axe-core.

## Estrutura

```
apps/
  web/                  React + Vite. Telas; sem lógica de WebRTC
  web-e2e/              Playwright
  signaling/            Fastify: sala de espera, repasse de SDP/ICE, /health
libs/
  shared/contracts/     contratos dos eventos (front e servidor)
  web/media/            dispositivos, getUserMedia, erros de mídia, nível de áudio (sem React)
  web/webrtc/           RTCPeerConnection, perfect negotiation (sem React)
  web/call-machine/     máquina de estados da chamada
.railway/               infraestrutura do Railway como código
docs/                   plano, ADRs e guias de deploy
```

As regras de dependência entre projetos são garantidas no lint, com tags do Nx e `@nx/enforce-module-boundaries`:

- O app web não importa `libs/web/webrtc` e não usa `RTCPeerConnection`. Ele fala com `call-machine`.
- `media`, `webrtc`, `call-machine` e `contracts` não importam React.
- O servidor só importa `scope:shared`.

## Como rodar localmente

Pré-requisitos: Node.js 24 (veja `.nvmrc`) e npm 11.

```bash
npm ci                              # instala dependências e ativa os hooks do Husky
npx nx serve web                    # front em http://localhost:4200
npx nx serve signaling              # servidor em http://localhost:3000/health
```

Testes e verificações:

```bash
npx nx run-many -t lint test build typecheck   # tudo
npx nx test <projeto>                          # unidade de um projeto
npx playwright install chromium                # uma vez, antes do E2E
npx nx e2e web-e2e                             # E2E (build + preview + Playwright)
npx nx format:check --all                      # formatação
npx nx graph                                   # grafo de dependências
```

Commits seguem o Conventional Commits, com escopo opcional, mas restrito: `web`, `web-e2e`, `signaling`, `contracts`, `webrtc`, `media`, `call-machine`, `ci`, `deps`, `docs`, `repo`. Exemplo: `feat(web): add device picker`.

## CI/CD

Todo PR e todo push na `main` rodam [`ci.yml`](.github/workflows/ci.yml):

1. `nx format:check` e `nx affected -t lint test build typecheck`
2. E2E com Playwright (Chromium e Firefox). O relatório fica como artefato por 7 dias.
3. Deploy do front no Cloudflare Pages, só se tudo passou: preview no PR, produção na `main`.

O servidor faz deploy no Railway a cada push na `main`, depois que o CI passa (Wait for CI).

Fora do CI obrigatório, [`screen-reader.yml`](.github/workflows/screen-reader.yml) roda o NVDA real num runner Windows: pela etiqueta `nvda` no PR, por Actions → Run workflow, ou toda segunda na `main`.

Guias: [Cloudflare Pages](docs/deploy/cloudflare-pages.md) · [Railway](docs/deploy/railway.md)

## Decisões técnicas

- [ADR 0001: WebRTC nativo, sem SDK de vídeo](docs/adr/0001-webrtc-nativo.md)
- [ADR 0002: TypeScript 6.0, não 7](docs/adr/0002-typescript-6.md)
- [ADR 0003: ESLint 10 com override para jsx-a11y e eslint-plugin-react](docs/adr/0003-eslint-10-com-override-jsx-a11y.md)
- [ADR 0004: Infraestrutura do Railway como código](docs/adr/0004-railway-iac.md)
- [ADR 0005: Deploy do Pages com `npx wrangler`, sem a wrangler-action](docs/adr/0005-deploy-pages-via-npx-wrangler.md)
- [ADR 0006: Mídia local por loop de reconciliação](docs/adr/0006-midia-local-por-reconciliacao.md)
- [ADR 0007: Microfone mudo por `track.enabled`, sem `stop()`](docs/adr/0007-microfone-mudo-por-track-enabled.md)
- [ADR 0008: Leitor de tela testado em duas camadas](docs/adr/0008-leitor-de-tela-em-duas-camadas.md)
- [ADR 0009: Consultas em memória, chave do médico e token do paciente](docs/adr/0009-consultas-em-memoria-e-credenciais-da-sala.md)
- [ADR 0010: Override do `ws` no `engine.io-client`](docs/adr/0010-override-do-ws-no-engine-io-client.md)

## Roadmap

Fase 1, videochamada 1:1 ([plano completo](docs/plano-fase-1.md)):

- [x] Etapa 0: fundação (monorepo, qualidade, CI, deploy preparado, ADRs)
- [x] Etapa 1: pré-chamada (preview da câmera, escolha de dispositivos, medidor de volume, teste de microfone)
- [x] Etapa 2: sinalização e sala de espera
- [ ] Etapa 3: chamada 1:1 (perfect negotiation, XState, TURN)
- [ ] Etapa 4: robustez (qualidade da conexão, reconexão, compartilhar tela, chat)
- [ ] Etapa 5: vitrine (E2E completo, Lighthouse, axe, demo)

Próximas fases:

- Fase 2: transcrição e resumo da consulta com IA
- Fase 3: prontuário colaborativo em tempo real (Yjs)
- Fase 4: divisão em microfrontends (Module Federation)

## Licença

[MIT](LICENSE)
