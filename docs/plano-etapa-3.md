# Plano — Etapa 3: chamada 1:1

Base: `main` em 8d26c56. Backlog da Etapa 3 (plano-fase-1.md), na ordem:

1. `libs/web/webrtc` com o padrão perfect negotiation
2. Máquina de estados da chamada em XState, com testes de cada transição (estende a `lobby-machine` da Etapa 2)
3. Ligar e desligar microfone e câmera, encerrar a chamada
4. TURN configurado e endpoint `/ice-servers` com credencial temporária
5. Testar chamada entre redes diferentes (Wi-Fi × 4G)

Fora desta etapa (Etapa 4): `getStats`, ICE restart, trocar dispositivo durante a chamada (a UI; o mecanismo de troca de track já nasce aqui, ver PR 3), compartilhar tela, chat, e **retomar a chamada depois de um F5 de qualquer um dos lados** (decisão D2, ver "Recarregar a página no meio da chamada").

## Conceitos (para a entrevista)

- **SDP (oferta/resposta):** cada lado descreve o que quer enviar e receber (codecs, trilhas, impressão digital DTLS). Um lado faz `createOffer` + `setLocalDescription` e manda pelo servidor; o outro faz `setRemoteDescription` + `createAnswer`. O servidor só repassa o texto.
- **ICE:** cada lado descobre endereços onde pode ser alcançado (candidatos: rede local, IP público via STUN, retransmissão via TURN) e troca esses candidatos pelo servidor; o navegador testa pares até achar um que funcione. TURN é o plano B quando a rede bloqueia a conexão direta (4G, rede corporativa): a mídia passa pelo servidor TURN, ainda cifrada ponta a ponta (DTLS-SRTP).
- **Perfect negotiation:** padrão do W3C em que os dois lados rodam o mesmo código e podem renegociar a qualquer momento. Se as duas ofertas se cruzam ("glare"), o lado **educado** (polite) desfaz a própria oferta (`rollback`) e aceita a do outro; o **mal-educado** (impolite) ignora a oferta que chegou. Aqui o paciente é o educado e o médico o mal-educado, fixo pelo papel.

## Entrega em 6 PRs (cada um com revisão, verify e CI verdes)

O PR `feat(signaling): relay media state` entrou entre o PR 3 e o PR 4 (decisão do Natannael na revisão do PR 3; ver ADR 0012 e a seção dele abaixo).

### PR 1 — `feat(signaling): add short-lived TURN credentials endpoint` (branch `feat/ice-servers`)

> **Fornecedor trocado em 2026-12-09:** a Cloudflare pediu cartão para ativar o Realtime; o TURN passou para a Metered (plano sem cartão de 500 MB por mês), com uma credencial compartilhada e rotação no servidor. Decisão completa no [ADR 0011](adr/0011-credenciais-turn.md).

Arquivos: `libs/shared/contracts/src/lib/ice-servers.ts` + spec; `apps/signaling/src/ice/{metered-turn,turn-credential-pool,ice-servers-route,credential-limits}.ts` + specs; `http/consultations.ts` (aquecimento); `rooms/consultation-store.ts` (consultar credencial e estado admitido); `config.ts` (variáveis da Metered); `app.ts`; `main.ts`; `.railway/railway.ts` (`preserve()` para as duas variáveis); `docs/deploy/railway.md` e `docs/deploy/metered-turn.md` (novo); `docs/plano-etapa-3.md` (este plano); `docs/adr/0011-credenciais-turn.md`; `docs/plano-fase-1.md` (fornecedor do TURN e backlog da Etapa 4: item "Retomar a chamada após F5 de qualquer lado: `sessionId` nos sinais + `peer:rejoined` + ICE restart", com os motivos: F5 do paciente no celular é comum, e a chamada admitida com credencial fria perde o TURN); `CLAUDE.md` (duas linhas aprovadas).

- **Contrato:** `IceServersResponseSchema` `{ iceServers: Array<{ urls: string | string[], username?: string, credential?: string }> }`, `urls` só com esquemas `stun:`, `turn:` ou `turns:`. Valida a lista da Metered no servidor (array solto, pelo `shape.iceServers`) e a resposta do servidor no front.
- **Metered (ADR 0011):** uma credencial de 4 h compartilhada por todas as chamadas, entregue só com 2 h ou mais restantes; a seguinte é criada em segundo plano depois de 1 h 50 min e entregue com 2 min de idade (a Metered leva até 2 min para ativar uma credencial nova). Sem timers: tudo em resposta a pedidos. Aquecimento no `POST /consultations`, sem esperar. Expiração gravada no label (`teleconsulta-signaling-exp-<epoch>`) para reaproveitar depois de reiniciar. Uma operação por vez, timeout de 5 s em cada requisição, 1 min sem tentar depois de falha, no máximo 6 criações por hora. `fetch` e relógio injetáveis nos testes.
- **Filtro de URLs, por regra (esquema, porta, transporte), não por texto exato:** nosso STUN (`stun:stun.cloudflare.com:3478`), `turn:` UDP na 80, `turn:` TCP na 80, `turns:` TCP na 443 (ou, sem ele, `turn:` TCP na 443). O Firefox avisa e fica mais lento com 5 URLs ou mais. Sem nenhuma URL TURN depois do filtro: `no-turn-urls` e fallback, com teste.
- **Rota `GET /ice-servers` (decisão D1: opção A com dois reforços):**
  - Credencial da consulta no cabeçalho `Authorization: Bearer <doctorKey ou participantToken>`, nunca na URL (o Fastify registra a URL no log), e `?consultationId=`. Comparação igual à do store (`timingSafeEqual` sobre SHA-256).
  - **Só com paciente admitido:** o médico e o paciente só recebem a credencial se a consulta já tiver um paciente **admitido**; antes disso, 403 para os dois.
  - **Limites de entrega (em memória, relógio injetável):** 10 por minuto por consulta e **30 por hora no servidor inteiro**; acima disso, 429.
  - `Cache-Control: no-store`. CORS existente mais o cabeçalho `Authorization` no preflight.
- **Sem TURN configurado e falhas:**
  - Produção (`isProductionEnvironment`): a subida falha sem `METERED_APP_NAME` e `METERED_SECRET_KEY`, como `ALLOWED_ORIGINS`.
  - Local, CI e E2E (sem as variáveis): responde `{ iceServers: [] }`. Duas abas na mesma máquina conectam pelos candidatos locais, e o CI não depende de rede externa. As regras de credencial (403) valem do mesmo jeito.
  - Em produção, Metered fora do ar, resposta inválida, filtro vazio, limite de criação ou intervalo depois de falha: responde 200 só com o STUN e registra `turn-credentials-failed` com o motivo. Recusar com 503 derrubaria todas as chamadas.
  - O front trata 429 e qualquer falha do mesmo jeito: segue só com o STUN público (PR 4).
- **Logs:** só `consultationId`, papel e `reason`; nunca a `secretKey`, o `username`, o `password`, o `apiKey`, a `doctorKey` ou o `participantToken`. Teste que captura o logger.
- **Railway:** o valor das duas variáveis é definido à mão no painel do Railway (segredo fora do repositório); o `railway.ts` usa `preserve()`. Passos manuais na decisão D3.
- **Testes:** cliente da Metered com `fetch` falso (criar, listar com teto de páginas, ICE servers, apagar, timeout e erro de rede sem a chave em cada requisição); pool com relógio falso (rotação, reaproveitamento, credencial fria, single-flight, limite, intervalo, criação parcial); rota com `app.inject` (401, 403, 404, 429 por consulta e global, lista vazia sem configuração, fallback, aviso de credencial fria, logger sem segredos); `POST /consultations` com a Metered pendurada e falhando (201 sempre, no máximo uma requisição); config (produção sem as variáveis, uma sem a outra, valores inválidos sem ecoar).

### PR 2 — `feat(signaling): end the consultation on call:end` (branch `feat/end-consultation`)

Separado do PR 1 porque muda o protocolo e o ciclo de vida do ADR 0009, e não deve ficar escondido no squash do endpoint TURN. Arquivos: `apps/signaling/src/rooms/{consultation-store,lobby-gateway}.ts` + specs; `docs/adr/0009-consultas-em-memoria-e-credenciais-da-sala.md` (nota de alteração: consulta encerrada é apagada); `libs/shared/contracts/src/lib/signaling-events.ts` + spec (`reason` no `CallEndSchema`); `docs/plano-fase-1.md` (tabela de protocolo, linha do `call:end`).

- **Motivo do fim no contrato (revisão 3):** `CallEndSchema` ganha `reason` opcional, `'hang-up' | 'connection-lost' | 'connect-failed'`, validado com Zod nos dois lados e repassado sem mudança em `call:ended`. Sem ele, quem recebe `call:ended` porque o outro lado estourou um prazo veria "O outro participante encerrou a chamada", embora ninguém tenha desligado. Aditivo: um `call:end` sem `reason` continua válido (tratado como `hang-up`).

- **Fim da consulta no servidor:** hoje `call:end` só repassa a mensagem e a vaga continua `admitted`: um F5 na tela "Chamada encerrada" voltaria a "conectar" sem ninguém do outro lado. Passa a ser: `call:end` de um participante **admitido** (médico ou paciente) encerra a consulta, com ou sem o outro conectado. O servidor repassa `call:ended` se houver par, responde `{ ok: true }` e apaga a consulta do store. Depois disso, join, `GET /consultations/:id` e `/ice-servers` daquela consulta dão `not-found` (o front já mostra "Consulta não encontrada ou expirada"), e o relay dá `not-admitted`, porque o vínculo do socket some. O contrato só ganha o `reason` opcional, acima.
- **Testes:** `call:end` encerra a consulta (join, `GET /consultations/:id` e `/ice-servers` depois dão `not-found`; relay dá `not-admitted`), com e sem o par conectado; de paciente não admitido → `not-admitted`; `reason` repassado em `call:ended` e `reason` inválido → `invalid-payload`; depois de apagar a consulta, os vínculos dos sockets com ela são limpos, e um `disconnect` posterior não emite `peer:left` nem deixa entrada no store.

### PR 3 — `feat(webrtc): add peer connection with perfect negotiation` (branch `feat/webrtc-peer`)

Arquivos: `libs/web/webrtc/src/lib/{peer-session,perfect-negotiation}.ts` + specs, `src/testing.ts` (`RTCPeerConnection` falso, exportado só para specs, como `libs/web/media/src/testing.ts`); `package.json` da lib (dep `@teleconsulta/contracts`); `docs/adr/0012-perfect-negotiation-e-transceivers.md`.

- `createPeerSession({ polite, iceServers, iceTransportPolicy?, sendSignal, createPeerConnection? })`, sem React e sem `libs/web/media` (a fronteira `type:webrtc → type:contracts` continua):
  - **Perfect negotiation** como no exemplo do W3C: `makingOffer`, `ignoreOffer`, `isSettingRemoteAnswerPending`; `onnegotiationneeded` faz `setLocalDescription()` sem argumentos; oferta em colisão: o educado faz rollback implícito (`setRemoteDescription` faz o rollback sozinho nos navegadores atuais), o mal-educado ignora a oferta e os candidatos dela. Erro de `addIceCandidate` só é tolerado quando `ignoreOffer`, e mesmo assim vai para o estado de erro, nunca para um `catch {}` vazio.
  - **Transceivers fixos (ADR 0012):** o médico (oferta) cria um transceiver de áudio e um de vídeo `sendrecv` ao começar. O paciente usa os que chegam na oferta: transceivers criados por `setRemoteDescription` nascem `recvonly`, então o paciente define `direction = 'sendrecv'` e aplica as tracks **entre** o `setRemoteDescription` e o próprio `setLocalDescription()` da resposta. Se fizesse depois, dispararia `negotiationneeded` e passaria a ofertar. Motivo dos transceivers fixos: se os dois lados chamassem `addTransceiver`, cada um criaria os seus e a sessão teria 4 m-lines. Com eles, ligar e desligar a câmera é só `sender.replaceTrack(track | null)`, sem renegociar; a troca de dispositivo da Etapa 4 usa o mesmo caminho.
  - `setLocalTracks({ audio, video })`: guarda as tracks desejadas e aplica com `replaceTrack` por tipo assim que os transceivers existem (no paciente, as tracks da `LocalMedia` chegam antes da oferta). Idempotente: a mesma track não chama `replaceTrack` de novo.
  - Saída: `onStateChange` com `connectionState` (`new | connecting | connected | disconnected | failed | closed`); `onRemoteStream` com **um único** `MediaStream` para a sessão inteira (a identidade não muda quando o outro muta ou desliga a câmera). O aviso de câmera e microfone do outro lado **não** vem do `mute` da track (inconsistente entre navegadores e cego ao `enabled = false`): vem do evento `media:state` (ver o PR seguinte e o ADR 0012).
  - `handleSignal(description | candidate)`: candidatos que chegam antes da descrição remota ficam numa fila e entram depois.
  - `sendSignal` pode falhar (o servidor responde `not-admitted` quando o outro lado está fora): a falha vai para o estado de erro da sessão; não há reenvio na Etapa 3 (sem o outro lado, a conexão cai e a máquina trata como queda).
  - `close()`: remove listeners e faz `pc.close()`; não para as tracks locais (são da página, ver PR 5).
- **Testes** com o `RTCPeerConnection` falso (jsdom não tem WebRTC): oferta normal; glare com o educado (aceita a oferta remota) e com o mal-educado (ignora oferta e candidatos); a resposta do paciente sai com `sendrecv` e o paciente não gera oferta; tracks pedidas antes da oferta são aplicadas depois do `setRemoteDescription`; candidato antes da descrição remota; `replaceTrack` sem renegociação; o `MediaStream` remoto é o mesmo objeto do começo ao fim; falha de `sendSignal` vira estado de erro; `close()` sem listener sobrando. O comportamento real é provado no E2E do PR 5 com dois navegadores.

### PR 3b — `feat(signaling): relay media state` (branch `feat/media-state`)

Arquivos: `libs/shared/contracts/src/lib/{signaling-events,acks}.ts` + specs; `apps/signaling/src/rooms/{consultation-store,lobby-gateway}.ts` + specs; `app.ts`; `docs/plano-fase-1.md` (tabela de protocolo); `docs/adr/0009-…` (nota).

- **Contrato:** `media:state` com `{ audio, video }` (`true` = ligado), `strictObject`. O ack ganha o erro `rate-limited`.
- **Servidor:**
  - aceita o estado de quem tem vínculo com uma consulta de paciente admitido (reserva vencida → `not-admitted`), mesmo com o outro lado fora;
  - guarda o último estado de cada papel;
  - repassa ao outro lado, se conectado e se o estado mudou, um objeto novo montado só com `audio` e `video`;
  - no rejoin de qualquer lado com paciente admitido (inclusive o médico que volta com o paciente na reserva, cujo ack traz `patient: null`), entrega o último estado do outro, logo depois do ack.

  O estado volta a vazio quando o lugar passa a outro paciente e é apagado com a consulta. No máximo 5 `media:state` por segundo por conexão (os inválidos contam): acima disso, `rate-limited`. O payload não vai para o log.

### PR 4 — `feat(call-machine): add call states over WebRTC` (branch `feat/call-machine-call`)

Arquivos: `libs/web/call-machine/src/lib/{signaling-client,lobby-machine → call-machine,ice-servers}.ts` + specs; `package.json` da lib (deps `@teleconsulta/webrtc` e `@teleconsulta/media`, do workspace); `index.ts` (reexporta os tipos que a UI precisa); `docs/plano-fase-1.md` e `CLAUDE.md` (diagrama e lista de estados: `connecting → ended` por falha ou 30 s).

- **Cliente de sinalização:** `sendDescription`, `sendCandidate`, `endCall(duration)` (acks validados); eventos `signal-description`, `signal-candidate`, `call-ended`, todos validados com Zod.
- **Estado de mídia (`media:state`):** o cliente de sinalização ganha `sendMediaState` (ack validado) e o evento `media-state` (validado com Zod). A máquina envia o estado ao entrar em `connected` e a cada `TOGGLE_MIC`/`TOGGLE_CAMERA`. Um envio que falha não é erro da chamada: o estado mais recente fica pendente. Depois de `not-admitted` (a própria queda), é reenviado no `JOINED` `admitted`. Depois de `rate-limited` (por exemplo, Enter ou Espaço segurado no botão "Microfone"), a máquina reenvia o estado pendente mais recente quando a janela de 1 s passa (timer `after` na máquina), para o outro lado não ficar com o selo ou "Câmera desligada" errado até o fim da chamada. Teste com relógio falso. O estado recebido vai para o contexto em `connecting`, `connected` e `reconnecting`, inclusive quando o `JOINED` do médico vem com `patient: null`; em `preCall`, `lobby`, `ended` e `denied` é ignorado. Teste por estado.
- **Fila de sinais na máquina:** sinais que chegam em `connecting` antes de a sessão existir (o paciente ainda busca as credenciais quando a oferta chega) ficam numa fila de no máximo 50 e são entregues na ordem quando a sessão nasce; acima do limite, o mais antigo sai e o erro vai para o contexto. Sinais em `preCall`, `lobby`, `ended` e `denied` são ignorados. A fila é descartada ao sair de `connecting`/`connected`/`reconnecting`.
- **`fetchIceServers(baseUrl, consultationId, credential)`:** `GET /ice-servers` com o cabeçalho `Authorization`, validado com `IceServersResponseSchema`; qualquer falha (rede, 403, 429, resposta inválida) → `stun:stun.cloudflare.com:3478`, com o motivo no contexto (para os testes; a UI não mostra). `?ice=relay` na URL da página vira `iceTransportPolicy: 'relay'` (teste manual do TURN, PR 5).
- **Máquina** (renomeada para `callMachine`; `lobbyMachine` deixa de existir), só estados de `CALL_STATES`:
  - **`connecting`** deixa de ser terminal. Invoca a sessão (`fromCallback`): busca as credenciais, cria a `PeerSession` (paciente `polite: true`, médico `false`) e repassa as tracks da `LocalMedia` recebida no `input` a cada mudança do snapshot (`setLocalTracks`).
    - `connectionState = connected` → `connected`, com `connectedAt` (relógio injetável).
    - `connectionState = failed` ou 30 s sem conectar (`after`) → `ended` com o motivo "Não foi possível conectar".
    - `call:ended` → `ended`, com o motivo pelo `reason` recebido: `hang-up` (ou ausente) → "O outro participante encerrou a chamada"; `connection-lost` → "A conexão caiu"; `connect-failed` → "Não foi possível conectar".
  - **`connected`:** `disconnected` ou `failed` → `reconnecting`; `call:ended` → `ended`.
  - **`reconnecting`:** `connected` de novo → `connected` (o navegador se recuperou sozinho); 30 s sem voltar → `ended` com o motivo "A conexão caiu"; `call:ended` → `ended`. Só há esse prazo: a reserva de 60 s do paciente (ADR 0009) é do servidor e não vira timer aqui. O ICE restart, que tira a conexão de `failed`, é da Etapa 4.
  - **`peer:left` durante `connecting`/`connected`/`reconnecting`** (o servidor só emite `reason: 'disconnected'`): não muda o estado. Queda só da sinalização do outro lado não é queda da mídia; a tela só mostra "Reconectando…" quando o `connectionState` cai. O contexto guarda `peerSignalingConnected: false` até o outro voltar.
  - **`HANG_UP`** (global): em `connecting`, `connected` e `reconnecting` envia `call:end` (duração 0 em `connecting`; em segundos desde `connectedAt` nos outros) e vai para `ended` sem esperar o ack; nos outros estados só vai para `ended`.
  - **Duração exibida no fim:** sempre a calculada localmente a partir de `connectedAt` (os dois lados medem o mesmo intervalo com diferença de milissegundos); o `duration` recebido em `call:ended` não é usado na tela.
  - **Toda entrada em `ended` a partir de `connecting`, `connected` ou `reconnecting` envia `call:end`** (best effort, sem esperar o ack), com o `reason` do próprio fim (`hang-up`, `connection-lost` ou `connect-failed`), não só o `HANG_UP`: "A conexão caiu" e "Não foi possível conectar" também encerram a consulta no servidor, coerente com o front que apaga as credenciais. Quem recebeu `call:ended` não envia de volta.
  - **Erro de sinal não muda o estado:** uma falha em `handleSignal` (ex.: `setRemoteDescription` recusando uma oferta) vai só para o contexto. O estado depende apenas do `connectionState` e dos timers.
  - **Rejoin durante a chamada:** `JOINED` com `status: 'admitted'` em `connected` ou `reconnecting` (o Socket.IO do paciente caiu e voltou, a mídia seguiu) não volta para `connecting`.
  - Em `ended` e `denied`, a máquina para: fecha a sessão (`pc.close()`) e o cliente de sinalização. A mídia local não é dela (PR 5).
  - `TOGGLE_MIC` e `TOGGLE_CAMERA` repassam para a `LocalMedia` (`setMicOn` / `setCameraOn`); o contexto lê `micOn` e `cameraOn` do snapshot dela.
- **Recarregar a página no meio da chamada (decisão D2: Etapa 4).** Sem identificar a que conexão cada sinal pertence, recriar a conexão quando o outro lado volta quebra uma chamada saudável: uma simples queda do Socket.IO do paciente faz o servidor emitir `lobby:patient-returned`, e uma oferta nova chegaria a uma conexão antiga com outra impressão digital DTLS. Por isso, na Etapa 3, **ninguém recria a conexão**:
  - O médico ignora `PATIENT_RETURNED` durante a chamada (só atualiza o contexto).
  - **F5 do paciente** (determinístico): a conexão do médico cai, ele vai para "Reconectando…" e, depois de 30 s, "Chamada encerrada" com "A conexão caiu" (e o `call:end` apaga a consulta). O paciente que recarregou entra de novo, vai para `connecting` (o ack diz `admitted`) e, sem oferta do médico (o paciente só responde), recebe o `call:ended` do médico com `connection-lost` e termina com "A conexão caiu" (se o médico ainda não tiver estourado o prazo quando o paciente estourar o dele, o paciente termina com "Não foi possível conectar" e o médico recebe `connect-failed`).
  - **F5 do médico** (depende do navegador): o médico recarregado recebe `admitted`, vai para `connecting` e **oferta**. A oferta nova (outra impressão digital DTLS e outro ufrag) chega à conexão antiga do paciente: alguns navegadores tratam como um restart e reconectam; outros recusam no `setRemoteDescription`, o erro vai para o contexto e a chamada termina pelos timers (30 s). O comportamento por navegador fica anotado no teste manual.
  - Etapa 4: `sessionId` nos sinais (ou o evento `peer:rejoined`) junto com o ICE restart, para retomar a chamada nos dois sentidos.
- **Testes:** cada transição nova, permitida e proibida (ex.: `CONNECTION_STATE connected` em `lobby`, `call:ended` em `preCall`), com cliente de sinalização falso, `PeerSession` falsa e relógio falso; `failed` e timeout de 30 s em `connecting`; `call:ended` em `connecting`, `connected` e `reconnecting`, com cada `reason` (e sem `reason`) levando ao motivo certo; `HANG_UP` de cada estado (envia `call:end` só de `connecting`, `connected` e `reconnecting`, com a duração certa); timeout de 30 s em `reconnecting` e volta a `connected` antes dele; `peer:left` não muda o estado; `PATIENT_RETURNED` durante a chamada não recria a sessão; fila de sinais (entrega em ordem, limite de 50, ignorada fora de `connecting`); `call:end` em toda entrada em `ended` a partir de `connecting`/`connected`/`reconnecting` (inclusive por timeout e `failed`) e nunca depois de `call:ended`; uma oferta que falha em `reconnecting` não muda o estado; `JOINED` `admitted` em `connected`/`reconnecting` não volta a `connecting`; parada fecha sessão e cliente e não para a mídia; o teste que compara os estados com `CALL_STATES` continua.

- **Decisões e desvios na implementação (2026-12-10, aprovados pelo Natannael):**
  - **A2: o PR 4 e o PR 5 entram juntos.** A partir do PR 4 a chamada conecta de verdade no navegador. Para a produção nunca ter uma chamada sem controles, o PR 4 fica aberto e revisado, o PR 5 sai da branch dele, e os dois merges são feitos em sequência. Depois do squash do PR 4: `git rebase --onto origin/main <último commit do PR 4>` na branch do PR 5, conferindo que o diff do PR 5 mostra só o que é dele.
  - **A mídia local sobe para a página já no PR 4** (estava no PR 5): `useLocalMedia` é chamado em `DoctorPage`, `ConsultationPage` e `PreCallPage`, o `PreCallPanel` recebe a mídia por prop e a página entrega a `LocalMedia` à máquina. O hook ganha `enabled`: a página desliga a câmera e o microfone ao chegar a `ended`, `denied` ou "Consulta não encontrada". Textos provisórios ("Conectando…", "Conectado", "Reconectando…", "Chamada encerrada") até a tela da chamada do PR 5.
  - **Fila de sinais dentro do ator da sessão**, não no contexto da máquina: ela some junto com o ator. **Fila cheia (51º sinal antes de a sessão existir) encerra a chamada com `connect-failed`**, em vez de descartar um sinal: descartar perderia a oferta ou um candidato em silêncio e deixaria a chamada parada até o prazo de 30 s.
  - **Motivo do fim como código** (`local-hang-up`, `remote-hang-up`, `connection-lost`, `connect-failed`); a UI do PR 5 traduz para texto.
  - **`media:state` vem da mídia de fato** (snapshot da `LocalMedia`), não só dos toggles (nota no ADR 0012). Depois de uma falha que não seja `rate-limited`, o reenvio espera o próximo `JOINED`, para não repetir em laço.
  - `GET /ice-servers` com prazo próprio de 5 s; o cliente de sinalização espera até 2 s o ack do `call:end` antes de fechar.

### PR 5 — `feat(web): add the call screen and controls` (branch `feat/web-call`)

Arquivos (principais): `features/call/` (`CallView`, `RemoteVideo`, `LocalVideo`, `CallControls`, `CallEndedView`, `call-announcements.ts`); `routes/doctor/DoctorPage.tsx` e `routes/consultation/ConsultationPage.tsx` (passam para a chamada em `connecting`); `features/devices/components/PreCallPanel.tsx` (recebe a mídia por prop); `features/consultations/consultation-storage.ts` (limpar credenciais); `features/lobby/useLobby.ts` → `features/call/useCall.ts`; specs; `apps/web-e2e/src/call*.spec.ts`; `docs/testes-manuais/etapa-3.md`; `README.md`; `plano-fase-1.md` (marcar itens).

- **Mesma URL:** a chamada acontece em `/medico/:id` e `/consulta/:id`; a página troca a pré-chamada pela chamada em `connecting`.
- **Dono da mídia local:** a página. Ela cria a `LocalMedia` (o `useLocalMedia` subiu do `PreCallPanel` para a página no PR 4), entrega à pré-chamada por prop e à máquina pelo `input`, e é ela quem chama `stop()`: ao desmontar e quando a máquina chega a `ended` ou `denied`. A câmera e o mudo escolhidos na pré-chamada continuam na chamada, sem segundo `getUserMedia`. `stop()` já é idempotente (`createLocalMedia`); o PR prova com teste de StrictMode e desmontagem sem track viva.
- **Tela da chamada:** vídeo remoto grande; vídeo local pequeno, espelhado e sem som (`muted`); "Conectando…" sobre o vídeo remoto até `connected`; "Câmera desligada" quando o `media:state` recebido diz `video: false` (sem estado recebido, a tela assume ligado); selo de microfone desligado no vídeo do outro lado quando diz `audio: false`; "Reconectando…" em `reconnecting`.
- **Controles** (um `CallControls`, todos pelo teclado, com rótulo): "Microfone" e "Câmera" com `aria-pressed`; "Encerrar chamada" sem confirmação (um clique encerra, como nas plataformas de vídeo).
- **Áudio remoto:** o `<video>` remoto toca o som. Se o `play()` for bloqueado pela política de autoplay (ex.: paciente que entrou e ficou sem interagir), aparece o botão "Ativar som" no lugar de falhar calado.
- **Fim:** `CallEndedView` com o foco no título "Chamada encerrada" (sem anúncio extra na região `aria-live`: o foco no título já faz o leitor ler; dois avisos repetiriam), o motivo ("Você encerrou a chamada", "O outro participante encerrou a chamada", "A conexão caiu", "Não foi possível conectar") e a duração. A tela diz o que fazer em seguida (decisão da revisão 2): médico, o botão "Criar nova consulta"; paciente, o texto "Peça um novo link ao médico." e o link "Voltar para o início". Em `ended`, a página apaga do `sessionStorage` a `doctorKey` ou o token e o nome do paciente daquela consulta.
- **aria-live** (a mesma região sempre montada da Etapa 2): "Conectado", "Reconectando", "Conexão restabelecida" e "O outro participante desligou a câmera" (só na transição de ligado para desligado **em relação a um estado já recebido**: nunca no início, nunca num estado entregue no rejoin, nunca na reconexão; teste de componente para cada caso). Microfone e câmera próprios não ganham anúncio: o leitor já lê o `aria-pressed` do botão ao apertar.
- **Testes de componente:** controles (`aria-pressed`, rótulos, um clique repassa à máquina); troca pré-chamada → chamada sem novo `getUserMedia`; "Ativar som" quando `play()` rejeita; fim com foco no título e sem anúncio duplicado; credenciais apagadas em `ended`; StrictMode e saída da página fecham tudo (sem track nem listener sobrando). Leitor virtual para os anúncios da chamada e para o fim (uma leitura só).
- **E2E** (dois contextos, mídia falsa, signaling real sem TURN, lista ICE vazia, sem rede externa):
  - Fluxo completo até os dois verem o vídeo do outro tocando (`videoWidth > 0` e `currentTime` avançando, esperando por estado, sem `waitForTimeout`) e com **áudio remoto**: `<video>` remoto com `muted === false` e `srcObject` com uma track de áudio `live`.
  - Mutar o microfone e desligar a câmera não renegociam (contagem de `signal:description`) e não trocam a identidade do `srcObject` remoto.
  - Desligar a câmera mostra "Câmera desligada", e mutar o microfone mostra o selo, no outro lado, **em Chromium e Firefox**, pelo `media:state`.
  - "Encerrar chamada" leva os dois a "Chamada encerrada"; reabrir o link depois mostra "Consulta não encontrada ou expirada".
  - Paciente fecha a aba durante a chamada → médico em "Reconectando…" e, com `page.clock` avançando 30 s, "Chamada encerrada" com "A conexão caiu".
  - F5 do paciente durante a chamada, com ordem fixa pelo `page.clock` das duas páginas: o paciente recarrega e entra de novo (fica em `connecting`); avança primeiro o relógio do médico, que termina com "A conexão caiu"; depois o paciente, sem avançar o próprio relógio, termina com "A conexão caiu" (recebido por `call:ended` com `connection-lost`). O F5 do médico não é determinístico e fica só no teste manual.
  - Axe na tela da chamada e na de fim; reflow 320 px; fluxo principal também no `firefox`.
- **Forçar o TURN (teste manual):** `?ice=relay` na URL usa `iceTransportPolicy: 'relay'`, para provar no preview que o TURN da Metered funciona (sem ele, a chamada não conecta). O parâmetro não expõe nada além do que o próprio navegador já pode configurar.

## Dependências novas

Nenhuma. `@teleconsulta/webrtc` e `@teleconsulta/media` entram como dependências do workspace na `call-machine` (`"*"`, como as outras libs). Fronteiras: `type:state` já pode importar `type:webrtc` e `type:media`.

## Decisões do humano (2026-12-08)

- **D1: A, com dois reforços.** Credencial da consulta no `Authorization`; `/ice-servers` só entrega credencial se a consulta já tiver paciente admitido, para o médico e para o paciente (senão 403); limite global de 30 credenciais por hora no servidor (429), além das 10 por minuto por consulta. Testes para os dois casos. Incorporado no PR 1.
- **D2: Etapa 4.** Na Etapa 3, quem perde o outro lado vai para "Reconectando…" e, depois de 30 s, para "Chamada encerrada" com o motivo "A conexão caiu". Incorporado no PR 4. Detalhe que segue a mesma decisão: o "F5 do paciente" que o plano anterior cobria recriando a conexão no `PATIENT_RETURNED` também fica para a Etapa 4, porque, sem identificar a sessão nos sinais, essa recriação quebraria chamadas saudáveis a cada queda do Socket.IO do paciente (achado da revisão 1).
- **D3: aprovado.** Passos guiados quando chegar a hora. Ordem (o deploy da `main` no Railway é automático, `docs/deploy/railway.md`; passo a passo em `docs/deploy/metered-turn.md`):
  1. Metered: conta no plano de 500 MB sem cartão (feito em 2026-12-09). Se algum dia pedir cartão, parar e voltar para só STUN.
  2. Railway (painel do serviço `signaling`): criar `METERED_APP_NAME` e `METERED_SECRET_KEY`, direto no painel.
  3. **Logo antes do merge do PR 1**, com o `railway.ts` da branch: `railway config plan` (as duas variáveis aparecem como preservadas, com o valor oculto) e `railway config apply`. Sem as variáveis, a produção se recusa a subir de propósito.
- **F5 do paciente (revisão 2): A.** Aceito que o F5 de qualquer lado encerre a chamada até a Etapa 4, com duas condições: (1) o item "Retomar a chamada após F5 de qualquer lado: `sessionId` nos sinais + `peer:rejoined` + ICE restart" entra no backlog da Etapa 4 do `plano-fase-1.md`, com o motivo (F5 do paciente no celular é comum), no PR 1; (2) a tela final de cada lado diz o que fazer: médico "Criar nova consulta", paciente "Peça um novo link ao médico" (PR 5).
- **Troca de fornecedor do TURN (2026-12-09):** a Cloudflare pediu cartão; TURN pela Metered, plano de 500 MB sem cartão. Acima da franquia o TURN para até o mês seguinte, sem cobrança: o pior caso é igual a só STUN. A credencial por chamada do D1 virou uma credencial compartilhada com rotação (ADR 0011), com o abuso possível (até 4 h com uma credencial copiada) e o caso da credencial fria (menos de 2 min, sem TURN até o ICE restart da Etapa 4) registrados. Se a Metered pedir cartão, volta para só STUN.
- **UX:** "Encerrar chamada" sem confirmação e o botão "Ativar som" mantidos como recomendado pela revisão; o Natannael não pediu mudança nas decisões de 2026-12-08 (confirmar no PR 5, com os textos novos).

## Trade-offs e riscos

- **Franquia do TURN:** a Metered dá 500 MB por mês no plano sem cartão; acima disso o TURN para até o mês seguinte. Mitigação: credencial só com paciente admitido, limites de entrega, e o TURN só é usado quando a conexão direta falha. Acompanhar o consumo no painel durante os testes. O plano se chama "TRIAL" e não diz se termina.
- **Credencial compartilhada:** quem copiar a credencial pode usá-la por até 4 h (ADR 0011).
- **Credencial fria:** admitir com uma credencial de menos de 2 min pode deixar a chamada sem TURN; sem ICE restart (Etapa 4), a chamada que dependia dele termina. O aquecimento no `POST /consultations` torna isso raro.
- **Limite global de 30 por hora:** numa demonstração com muitas chamadas seguidas, a 31ª chamada da hora sai só com STUN (pode não conectar em 4G ou rede corporativa). Aceitável para portfólio.
- **Fallback só com STUN** quando a Metered falha: a chamada pode não conectar em 4G e redes corporativas, mas não cai para todo mundo.
- **F5 no meio da chamada encerra a chamada** até a Etapa 4 (D2).
- **Safari/iOS:** risco do plano-fase-1. O E2E roda Chromium e Firefox; Safari fica no teste manual (iPhone, se disponível).
- **`RTCPeerConnection` falso nos testes de unidade:** prova a lógica do padrão, não o navegador. O E2E com dois navegadores é a prova real.

## Testes manuais (para o humano, `docs/testes-manuais/etapa-3.md`)

- Duas abas no Chrome (preview): chamada completa, mutar, desligar câmera, encerrar; reabrir o link depois mostra "Consulta não encontrada ou expirada".
- Celular no 4G (Wi-Fi desligado) × computador no Wi-Fi: a chamada conecta (item 5 do backlog). Em `chrome://webrtc-internals`, o par de candidatos escolhido.
- `?ice=relay` nos dois lados: conecta pelo TURN (candidato `relay` em `chrome://webrtc-internals`).
- Fechar a aba do paciente durante a chamada: médico vê "Reconectando…" e, depois de 30 s, "Chamada encerrada" com "A conexão caiu".
- F5 do médico durante a chamada, no Chrome e no Firefox: anotar por navegador se a chamada se recupera sozinha ou termina em 30 s.
- Desligar o Wi-Fi do paciente por uns 5 s durante a chamada: os dois voltam a "Conectado" sozinhos, sem trocar de tela.
- NVDA real (máquina que não seja a de desenvolvimento): anúncios "Conectado", "Reconectando", título "Chamada encerrada" lido uma vez, estado dos botões.
- Safari (Mac ou iPhone), se disponível.

## Revisão do senior-reviewer

### Revisão 1 — ESCALAR PARA O HUMANO (D1, D2 ampliada, D3) e 16 ajustes

Ajustes incorporados acima: saída de `connecting` por `failed` e por 30 s; `peer:left` e `call:ended` também em `connecting`; `HANG_UP` em `connecting` envia `call:end`; `peer:left` com `reason: 'left'` nunca é emitido (caso removido); fim da consulta no servidor e limpeza do `sessionStorage`; falha no envio de sinal; direção `sendrecv` do paciente entre `setRemoteDescription` e `setLocalDescription`; tracks guardadas até os transceivers existirem; fila de sinais com limite e escopo; um só prazo em `reconnecting`; "Câmera desligada" provado em Chromium e Firefox e só depois de ter havido vídeo; sem anúncio duplicado no fim; a página é dona da `LocalMedia`; E2E com áudio remoto, identidade do `srcObject`, `page.clock` e sem rede externa; filtro de URLs por regra com aviso quando vazio; duração local no fim. Ordem do D3 corrigida (aplicar antes do merge).

### Revisão 2 — ESCALAR PARA O HUMANO (F5 do paciente) e 6 ajustes

Ajustes incorporados acima: F5 do médico descrito como dependente do navegador (erro de sinal só no contexto, estado só por `connectionState` e timers); E2E do F5 do paciente com `page.clock` e F5 do médico no teste manual; `call:end` em toda entrada em `ended` vinda da chamada; teste de rejoin do paciente durante a chamada; fim da consulta no servidor num PR próprio (PR 2) com nota no ADR 0009 e teste de limpeza dos sockets; diagrama de estados com `connecting → ended` no PR 4.

### Revisão 3 — AJUSTES (2)

Incorporados acima: `reason` opcional no `CallEndSchema` (`hang-up`, `connection-lost`, `connect-failed`) no PR 2, para quem recebe `call:ended` mostrar o motivo real, com testes na máquina (cada motivo em cada estado) e no servidor (repasse e `invalid-payload`); E2E do F5 do paciente com ordem fixa pelo `page.clock` e um único resultado esperado.

### Revisão 4 — APROVADO

Os dois ajustes da revisão 3 estão no plano; as decisões D1, D2, D3 e a do F5 do paciente, com as duas condições, estão registradas. Passos manuais do Natannael: antes do merge do PR 1, a chave TURN e as duas variáveis no Railway, com `plan`/`apply` (D3); no preview do PR 5, os testes manuais listados acima.
