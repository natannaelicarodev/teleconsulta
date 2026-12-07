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

- **Eu (Natannael) decido a arquitetura.** Você propõe; eu aprovo.
- Antes de qualquer mudança com mais de um arquivo, apresente um plano curto: arquivos afetados, abordagem e trade-offs. Espere minha aprovação.
- Não adicione dependências novas sem perguntar e explicar por quê.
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
npx nx serve web                     # front em modo dev
npx nx serve signaling               # servidor de sinalização
npx nx test <projeto>                # testes de unidade de um projeto
npx nx e2e web-e2e                   # testes E2E com Playwright
npx nx affected -t lint test build   # o que o CI roda
```

Antes de dizer que uma tarefa terminou, rode lint, test e build dos projetos afetados e mostre o resultado.

## Arquitetura

```
apps/web            → telas e componentes React; NÃO contém lógica de WebRTC
apps/signaling      → salas, sala de espera, repasse de SDP/ICE, GET /ice-servers
apps/web-e2e        → Playwright
libs/shared/contracts   → schemas Zod + tipos dos eventos
libs/web/webrtc         → RTCPeerConnection, perfect negotiation, getStats (sem React)
libs/web/call-machine   → máquina de estados XState da chamada
docs/adr/               → registros de decisões técnicas
```

Regras:

- `libs/web/webrtc` não importa React nem nada de `apps/`.
- Componentes não chamam `RTCPeerConnection` diretamente; falam com a máquina de estados.
- Todo evento de Socket.IO tem schema em `libs/shared/contracts` e é validado com Zod nos dois lados.
- O servidor nunca recebe mídia. Vídeo, áudio e chat (RTCDataChannel) vão direto entre os navegadores.
- Credenciais TURN são geradas no servidor com validade curta, pela API do Cloudflare Realtime TURN (`GET /ice-servers`). Nunca colocar segredo no front.

## Infraestrutura (custo zero, sem cartão)

- Front: Cloudflare Pages
- Sinalização: Railway (plano Free). O servidor dorme quando fica ocioso: o front precisa mostrar "acordando o servidor" e tentar de novo sozinho.
- STUN/TURN: Cloudflare Realtime TURN (plano gratuito)
- CI/CD: GitHub Actions em repositório público
- Não sugira serviços pagos nem que peçam cartão de crédito.

## Estados da chamada

`preCall → lobby → connecting → connected ⇄ reconnecting → ended`, mais `denied` a partir de `lobby`.

- O médico vai de `preCall` direto para `connecting` ao admitir o paciente.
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
- E2E com dois contextos do Playwright (médico e paciente) e Chromium com:
  `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream`
- Não use `waitForTimeout`; espere por estado visível na tela.

## Git

- Uma tarefa por branch: `feat/<descricao-curta>` ou `fix/<descricao-curta>`.
- Conventional Commits: `feat(call): add screen sharing`.
- Commits pequenos. Não faça commit nem push sem eu pedir.

## Dados e LGPD

- Apenas dados fictícios. Nada de gravação de áudio ou vídeo.
- Não registrar SDP, candidatos ICE ou conteúdo do chat em logs de produção.

## Quando estiver em dúvida

Pergunte. Prefiro uma pergunta a uma suposição errada.
