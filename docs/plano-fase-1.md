# Plano da Fase 1 — Plataforma de Teleconsulta

## Objetivo

Ao fim da fase 1, um recrutador abre um link, entra como médico numa aba e como paciente em outra, e faz uma videochamada funcionando em menos de 1 minuto. Prazo estimado: 3 a 4 semanas em tempo parcial.

O que o projeto precisa provar nesta fase:

- **WebRTC de verdade**, sem SDK pronto: oferta/resposta SDP, ICE, STUN/TURN e o padrão _perfect negotiation_.
- **Estado complexo bem modelado**: a chamada é uma máquina de estados explícita, não um monte de `useState`.
- **Robustez**: rede ruim, permissão negada, troca de dispositivo e reconexão são tratadas, não ignoradas.
- **Qualidade de produção**: testes E2E com dois navegadores na mesma chamada, acessibilidade e CI/CD desde o primeiro dia.

## Escopo

A fase 1 é só a consulta por vídeo entre duas pessoas. Tudo que não serve a isso fica para depois.

**Entra na fase 1**

- Login de demonstração: botão "Entrar como médico", sem cadastro. O paciente entra pelo link que o médico envia; não há botão "Entrar como paciente" (decisão E2 do [plano da Etapa 2](plano-etapa-2.md)).
- Médico cria uma consulta e recebe um link para enviar ao paciente.
- Tela de pré-chamada: preview da câmera, escolha de câmera e microfone, medidor de volume do microfone.
- Sala de espera: o paciente aguarda, o médico é avisado e admite ou recusa.
- Chamada 1:1: ligar e desligar microfone e câmera, compartilhar a tela, chat de texto e encerrar.
- Indicador de qualidade da conexão e reconexão automática.
- Acessibilidade: tudo funciona pelo teclado e as mudanças importantes são anunciadas para leitor de tela.

**Fica para depois**

- Autenticação real e banco de dados persistente.
- Chamadas com mais de duas pessoas e gravação.
- Transcrição e resumo com IA (fase 2).
- Prontuário colaborativo (fase 3).
- Divisão em microfrontends (fase 4).

## Arquitetura

Vídeo e chat vão direto entre os navegadores; o servidor só faz a ponte.

```mermaid
flowchart LR
    M["Navegador do médico<br/>React + XState<br/>libs/web/webrtc"]
    P["Navegador do paciente<br/>React + XState<br/>libs/web/webrtc"]
    S["Servidor de sinalização<br/>Node + Fastify + Socket.IO<br/>Sala de espera, SDP e ICE<br/>Credenciais TURN temporárias"]
    T["STUN (Cloudflare) / TURN (Metered)<br/>Descobre o caminho na rede<br/>Retransmite se o P2P falhar"]

    M <-- WebSocket --> S
    P <-- WebSocket --> S
    M <== "Vídeo, áudio e chat (P2P, DTLS-SRTP)" ==> P
    M <-. ICE .-> T
    P <-. ICE .-> T
```

O servidor de sinalização só troca mensagens curtas (sala de espera, SDP e candidatos ICE). Quando a rede bloqueia a conexão direta, o TURN retransmite a mídia.

## Stack

A regra é: WebRTC na mão, sem SDK de vídeo pronto (LiveKit, Daily, Agora). É a parte que mais impressiona e a que mais vão perguntar na entrevista.

| Camada            | Escolha                                           | Por quê                                                                                 |
| ----------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Monorepo          | Nx                                                | Já prepara a fase 4 (microfrontends) e é o que uso no trabalho.                         |
| Front             | React + TypeScript + Vite                         | Base principal, build rápido.                                                           |
| Rotas             | React Router                                      | Rotas simples: início, pré-chamada, sala de espera, chamada.                            |
| UI                | Tailwind 4 + shadcn/ui + Radix                    | Componentes acessíveis, criados conforme a necessidade.                                 |
| Estado da chamada | XState                                            | A chamada tem muitos estados e transições; uma máquina de estados explícita evita bugs. |
| Dados REST        | TanStack Query                                    | Criar e buscar consultas.                                                               |
| Validação         | Zod                                               | Os mesmos schemas validam eventos no front e no servidor.                               |
| Sinalização       | Node.js + Fastify + Socket.IO                     | Troca de SDP e ICE em tempo real, com reconexão pronta.                                 |
| Mídia             | WebRTC nativo (RTCPeerConnection, RTCDataChannel) | Vídeo P2P e chat pelo DataChannel.                                                      |
| NAT               | STUN da Cloudflare e TURN da Metered (gratuitos)  | Sem TURN, chamadas falham em muitas redes corporativas e 4G.                            |
| Testes            | Vitest, Testing Library, Playwright, axe-core     | Unidade, componente, E2E com dois navegadores e acessibilidade.                         |
| Qualidade         | ESLint, Prettier, Husky, lint-staged, commitlint  | Padrão de código e commits.                                                             |
| CI/CD             | GitHub Actions                                    | Lint, testes e deploy a cada merge.                                                     |

## Estrutura do repositório

A lógica de WebRTC fica numa lib sem React. Assim ela pode ser testada isolada e reaproveitada quando o app virar microfrontends.

```
teleconsulta/
├── apps/
│   ├── web/                  # React + Vite
│   │   └── src/
│   │       ├── routes/       # inicio, pre-chamada, sala-de-espera, chamada
│   │       ├── features/     # call, lobby, devices, chat
│   │       └── components/   # UI do app (shadcn/ui)
│   ├── web-e2e/              # Playwright
│   └── signaling/            # Node + Fastify + Socket.IO
│       └── src/
│           ├── rooms/        # estado das consultas e da sala de espera
│           ├── ice/          # endpoint que entrega a credencial TURN (rotação)
│           └── http/         # REST: criar e buscar consulta
├── libs/
│   ├── shared/contracts/     # schemas Zod dos eventos e tipos compartilhados
│   ├── web/webrtc/           # PeerConnection, perfect negotiation, getStats (sem React)
│   └── web/call-machine/     # máquina de estados XState da chamada
├── docs/
│   ├── plano-fase-1.md       # este arquivo
│   └── adr/                  # registros de decisões técnicas
├── CLAUDE.md
└── README.md
```

## Estados da chamada

```mermaid
stateDiagram-v2
    [*] --> PreChamada
    PreChamada --> SalaDeEspera: entrar
    SalaDeEspera --> Conectando: admitido
    SalaDeEspera --> Recusado: recusado
    Conectando --> Conectado: ICE conectado
    Conectando --> Encerrado: falhou ou 30 s sem conectar
    Conectado --> Reconectando: rede caiu
    Reconectando --> Conectado: reconectou
    Reconectando --> Encerrado: 30 s sem voltar
    Recusado --> [*]
    Encerrado --> [*]
```

Esse é o fluxo do paciente. O médico pula a sala de espera: ao admitir o paciente, vai direto para Conectando. Na máquina XState, "desligar" é um evento global que leva a Encerrado a partir de qualquer estado, e cada estado tem testes para as transições permitidas e proibidas.

## Protocolo de sinalização

O servidor só repassa mensagens e controla a sala de espera; vídeo, áudio e chat vão direto entre os navegadores. Todo evento tem um schema Zod em `libs/shared/contracts`, validado nos dois lados.

| Evento                            | Direção                          | Dados                                                                                       | Ack                                                                                 | Quando                                                                                                    |
| --------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `consultation:join`               | cliente → servidor               | `consultationId`, `role`, `displayName`; médico: `doctorKey`; paciente: `participantToken?` | paciente: `{ ok, role, participantToken, status }`; médico: `{ ok, role, patient }` | Ao entrar na sala de espera ou na chamada, e a cada reconexão                                             |
| `lobby:patient-waiting`           | servidor → médico                | `patientName`                                                                               | —                                                                                   | Paciente chegou (ou voltou) à sala de espera                                                              |
| `lobby:patient-returned`          | servidor → médico                | `patientName`                                                                               | —                                                                                   | O paciente admitido caiu e voltou dentro da reserva de 60 s                                               |
| `lobby:admit` / `lobby:deny`      | médico → servidor                | `consultationId`                                                                            | `{ ok }`                                                                            | Médico decide                                                                                             |
| `lobby:admitted` / `lobby:denied` | servidor → paciente              | —                                                                                           | —                                                                                   | Resposta ao paciente                                                                                      |
| `signal:description`              | cliente ↔ cliente (via servidor) | `type` (`offer` ou `answer`), `sdp`                                                         | `{ ok }`                                                                            | Oferta e resposta SDP                                                                                     |
| `signal:candidate`                | cliente ↔ cliente (via servidor) | `RTCIceCandidateInit`                                                                       | `{ ok }`                                                                            | Cada candidato ICE encontrado                                                                             |
| `peer:left`                       | servidor → cliente               | `reason`                                                                                    | —                                                                                   | O outro lado saiu ou caiu                                                                                 |
| `call:end` / `call:ended`         | cliente → servidor → outro       | `duration`, `reason?` (`hang-up`, `connection-lost`, `connect-failed`)                      | `{ ok }`                                                                            | Alguém encerrou; o servidor encerra a consulta (ADR 0009)                                                 |
| `media:state`                     | cliente → servidor → outro       | `audio`, `video`                                                                            | `{ ok }`                                                                            | Microfone ou câmera ligados ou desligados; o servidor guarda o último e o entrega a quem volta (ADR 0009) |

Todo evento do cliente recebe um ack: `{ ok: true }` ou `{ ok: false, error }`, com `error` entre `invalid-payload`, `not-found`, `forbidden`, `room-full`, `not-admitted` e `rate-limited` (só no `media:state`, acima de 5 por segundo por conexão). A `doctorKey` (devolvida pelo `POST /consultations`) prova o papel de médico, e o `participantToken` (devolvido no ack do primeiro join do paciente) permite retomar o lugar depois de uma reconexão. O ack de sucesso do join diz em que ponto a sala está: para o paciente, `status` (`waiting` ou `admitted`); para o médico, `patient` (`null` ou `{ name, status }`), o que cobre o médico que entra depois ou recarrega a página. Detalhes e regras de retorno à sala no [ADR 0009](adr/0009-consultas-em-memoria-e-credenciais-da-sala.md). O `rollback` do perfect negotiation é local e não passa pelo servidor.

O chat não passa pelo servidor: usa um `RTCDataChannel` dentro da própria conexão P2P. A credencial TURN é criada pelo servidor na Metered, com validade limitada e rotação, e entregue pelo `GET /ice-servers` ([ADR 0011](adr/0011-credenciais-turn.md)); nenhum segredo fica no front.

## Backlog por etapas

São seis etapas, e cada uma termina com algo no ar. Uma etapa só está pronta quando o CI passa, o deploy está atualizado e o README descreve o que mudou.

**Etapa 0 — Fundação (2 a 3 dias)**

- [x] Criar o workspace Nx com `apps/web`, `apps/signaling` e as três libs
- [x] Configurar ESLint, Prettier, Husky, lint-staged e commitlint (Conventional Commits)
- [x] CI no GitHub Actions: `nx affected` para lint, test e build
- [x] Deploy "olá mundo" do front e do servidor de sinalização
- [x] Escrever o primeiro ADR (por que WebRTC nativo)

**Etapa 1 — Pré-chamada (3 a 4 dias)**

- [x] Preview da câmera com `getUserMedia`
- [x] Lista e troca de câmera e microfone (`enumerateDevices`, evento `devicechange`)
- [x] Medidor de volume do microfone com Web Audio API
- [x] Telas para permissão negada, nenhum dispositivo e dispositivo em uso
- [x] Navegação por teclado e rótulos acessíveis em todos os controles

**Etapa 2 — Sinalização e sala de espera (3 a 4 dias)**

- [x] Schemas Zod dos eventos em `libs/shared/contracts`
- [x] Servidor Socket.IO com salas por consulta
- [x] REST: médico cria consulta e recebe o link do paciente
- [x] Sala de espera com admitir e recusar
- [x] Avisos com `aria-live` ("Paciente entrou na sala de espera")

Plano detalhado: [plano da Etapa 2](plano-etapa-2.md).

**Etapa 3 — Chamada 1:1 (4 a 5 dias)**

- [ ] `libs/web/webrtc` com o padrão perfect negotiation
- [ ] Máquina de estados da chamada em XState, com testes de cada transição (a parte da sala de espera, `preCall → lobby → connecting | denied`, foi antecipada para a Etapa 2; ver [plano da Etapa 2](plano-etapa-2.md))
- [ ] Ligar e desligar microfone e câmera, encerrar a chamada
- [ ] TURN configurado e endpoint `/ice-servers` com credencial temporária
- [ ] Testar chamada entre redes diferentes (Wi-Fi × 4G)

Plano detalhado: [plano da Etapa 3](plano-etapa-3.md).

**Etapa 4 — Robustez (3 a 4 dias)**

- [ ] Indicador de qualidade com `getStats` (latência, perda de pacotes, bitrate)
- [ ] Reconexão com ICE restart e estado "reconectando" visível
- [ ] Trocar câmera ou microfone durante a chamada com `replaceTrack`
- [ ] Compartilhamento de tela
- [ ] Chat de texto pelo `RTCDataChannel`
- [ ] Retomar a chamada após F5 de qualquer lado: `sessionId` nos sinais + `peer:rejoined` + ICE restart. Motivos: o F5 do paciente no celular é comum, e na Etapa 3 ele encerra a chamada (decisão D2 do [plano da Etapa 3](plano-etapa-3.md)); e a chamada admitida com uma credencial TURN fria (menos de 2 min) perde o TURN e termina, o que o ICE restart resolve ([ADR 0011](adr/0011-credenciais-turn.md))

**Etapa 5 — Vitrine (2 a 3 dias)**

- [ ] Suíte E2E completa rodando no CI
- [ ] README com GIF, link da demo, diagrama e decisões técnicas
- [ ] Lighthouse e axe sem erros críticos
- [ ] Post no LinkedIn sobre a parte mais difícil (perfect negotiation ou reconexão)

## Testes

O destaque é o teste E2E com dois navegadores na mesma chamada: ele prova que a chamada funciona de verdade.

| Nível          | Ferramenta                 | O que cobre                                                                                   |
| -------------- | -------------------------- | --------------------------------------------------------------------------------------------- |
| Unidade        | Vitest                     | Cada transição da máquina de estados, parser do `getStats`, schemas Zod                       |
| Componente     | Vitest + Testing Library   | Controles da chamada, seleção de dispositivos, estados de erro                                |
| Servidor       | Vitest + cliente Socket.IO | Sala de espera, admitir e recusar, repasse de sinais, saída de participante                   |
| E2E            | Playwright                 | Médico e paciente em dois contextos do navegador, do link até a chamada conectada e encerrada |
| Acessibilidade | @axe-core/playwright       | Cada tela sem violações críticas                                                              |

Como rodar WebRTC no Playwright: abra o Chromium com as flags `--use-fake-ui-for-media-stream` e `--use-fake-device-for-media-stream`. Elas aceitam a permissão sozinhas e geram vídeo e áudio falsos. Para testar a reconexão, derrube a conexão do servidor de sinalização e verifique se a interface mostra "reconectando" e depois se recupera. `context.setOffline(true)` não fecha um WebSocket já aberto no Chromium; o E2E da Etapa 2 fecha o WebSocket pela própria página e recusa as novas requisições do Socket.IO enquanto a conexão está "cortada" (`apps/web-e2e/src/lobby-helpers.ts`).

## Deploy e CI/CD

Custo total: R$ 0, sem cadastrar cartão de crédito em nenhum serviço. O front e o servidor de sinalização sobem separados, porque o servidor precisa manter conexões WebSocket abertas.

| Parte                          | Serviço escolhido                   | Plano gratuito                                                                                   | Cuidado                                                                                                                                    |
| ------------------------------ | ----------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Front (`apps/web`)             | Cloudflare Pages                    | 500 builds por mês, banda e requisições ilimitadas                                               | Nenhum para este projeto                                                                                                                   |
| Sinalização (`apps/signaling`) | Railway Free                        | US$ 5 de uso por mês, sem cartão                                                                 | Dorme após 5 a 10 minutos sem tráfego e acorda na próxima requisição. Se o crédito acabar, o serviço para até o mês seguinte, sem cobrança |
| STUN e TURN                    | STUN da Cloudflare; TURN da Metered | STUN gratuito e ilimitado; TURN 500 MB por mês, sem cartão (acima disso para até o mês seguinte) | Credencial compartilhada criada pelo servidor, com rotação (ADR 0011)                                                                      |
| CI/CD                          | GitHub Actions                      | Gratuito em repositório público                                                                  | Manter o repositório público                                                                                                               |

Não usar: Fly.io (pede cartão e passa sozinho para pagamento por uso), Render Free (leva cerca de 1 minuto para acordar), Koyeb (sem instância gratuita de computação na página de preços atual). Plano B para o TURN: só STUN, com a limitação documentada (pode não conectar em 4G e redes corporativas). O "static auth" do Open Relay foi descartado: segredo público, sem controle de uso. A Cloudflare Realtime TURN, escolha original, pede cartão para ativar.

Pipeline no GitHub Actions:

1. Em todo PR: `nx affected -t lint test build`, depois Playwright E2E e axe.
2. Deploy de preview do front no PR.
3. No merge para `main`: deploy de produção do front e do servidor.
4. Relatório do Playwright publicado como artefato do job, para ver vídeo e trace quando um teste falhar.

Variáveis de ambiente: `VITE_SIGNALING_URL` no front; `METERED_APP_NAME`, `METERED_SECRET_KEY` e `ALLOWED_ORIGINS` no servidor.

## Checklist de vitrine

- [ ] Link da demo no topo, com instrução de uma linha: "entre como médico e use 'Abrir como paciente em nova aba'"
- [ ] GIF de 15 a 20 segundos: link → sala de espera → admitir → chamada conectada
- [ ] Badges de CI, testes e deploy
- [ ] Diagrama de arquitetura e diagrama de estados da chamada
- [ ] Seção "Decisões técnicas" com links para os ADRs (WebRTC nativo, XState, TURN temporário)
- [ ] Seção "O que foi difícil": perfect negotiation, reconexão e testes com dois navegadores
- [ ] Seção "Como usei IA neste projeto"
- [ ] Aviso de LGPD: dados fictícios, nada é gravado, vídeo não passa pelo servidor
- [ ] Notas do Lighthouse e resultado do axe
- [ ] Roadmap com as fases 2, 3 e 4

## Riscos

| Risco                                                       | Efeito                           | Como evitar                                                                                                                                          |
| ----------------------------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sem TURN, a chamada não conecta em redes corporativas ou 4G | Demo quebra para o recrutador    | TURN (Metered) desde a etapa 3 e teste entre redes diferentes; acompanhar a franquia de 500 MB no painel (acima dela o TURN para até o mês seguinte) |
| Servidor gratuito "dorme"                                   | Primeira conexão demora ou falha | Tela "acordando o servidor" com nova tentativa automática; o heartbeat do Socket.IO mantém o servidor acordado durante a chamada                     |
| Diferenças do Safari e do iOS                               | Chamada falha em iPhone          | Testar no Safari a partir da etapa 3; perfect negotiation ajuda aqui                                                                                 |
| Escopo crescer                                              | Fase 1 nunca termina             | Seguir a lista "Fica para depois" e marcar ideias novas para a próxima fase                                                                          |
| Código que eu não entendo                                   | Trava na entrevista              | Regras do `CLAUDE.md`                                                                                                                                |
| Dados de saúde                                              | Problema de imagem com LGPD      | Só dados fictícios, sem gravação e aviso claro no app                                                                                                |

## Próximas fases

| Fase | Entrega                                                             | O que prova                          |
| ---- | ------------------------------------------------------------------- | ------------------------------------ |
| 2    | Transcrição em tempo real e resumo da consulta com IA, em streaming | Saber construir produto com IA       |
| 3    | Prontuário colaborativo com Yjs, cursores ao vivo                   | Sistemas em tempo real e CRDT        |
| 4    | Divisão em microfrontends com Module Federation                     | Arquitetura de front em larga escala |
