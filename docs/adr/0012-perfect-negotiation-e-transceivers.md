# 12. Perfect negotiation com papéis fixos e transceivers fixos

- Status: aceito
- Data: 2026-12-09
- Plano: [plano da Etapa 3](../plano-etapa-3.md), PR 3

## Contexto

A chamada é 1:1 entre médico e paciente, com `RTCPeerConnection` nativo (ADR 0001). Os dois lados precisam negociar a sessão (oferta e resposta SDP) e trocar candidatos ICE pelo servidor de sinalização, que só repassa o texto. Ligar e desligar câmera e microfone acontece o tempo todo, e a troca de dispositivo vem na Etapa 4.

Três problemas pedem uma regra:

- **Ofertas que se cruzam ("glare").** Se os dois lados ofertam ao mesmo tempo, sem regra os dois ficam em `have-local-offer` e a negociação trava.
- **Quantas linhas de mídia.** Se cada lado chamar `addTransceiver` para áudio e vídeo, a sessão acaba com 4 m-lines (dois pares de cada tipo), e metade não leva nada.
- **Mudar o que é enviado.** `addTrack`/`removeTrack` renegociam a cada vez que a câmera liga ou desliga: mais SDP pelo servidor, mais chance de glare e um intervalo sem mídia.

## Decisão

- **Perfect negotiation do W3C, com papéis fixos.** O mesmo código roda nos dois lados (`createPeerSession` em `libs/web/webrtc`). O paciente é o lado educado: numa colisão, o `setRemoteDescription` da oferta do médico desfaz a oferta dele sozinho (rollback implícito). O médico é o mal-educado: ignora a oferta que cruzou e os candidatos dela. O papel vem da consulta, sem sorteio.
- **Transceivers fixos, criados pelo médico.** No `start()`, o médico cria um transceiver de áudio e um de vídeo `sendrecv`, e isso gera a oferta. O paciente não cria nenhum. Os transceivers que a oferta cria no paciente nascem `recvonly`. Por isso, antes do `setLocalDescription()` da resposta, o paciente muda cada um para `sendrecv` e coloca as tracks com `replaceTrack`. Se fizesse isso depois, a mudança de direção dispararia `negotiationneeded` e o paciente passaria a ofertar. Sem mudar a direção, a resposta sairia `recvonly` e o médico não receberia mídia, sem erro nenhum.
- **Câmera e microfone por `replaceTrack`.** Ligar, desligar e trocar dispositivo são `sender.replaceTrack(track | null)` no transceiver fixo, sem renegociar.
- **Stream remoto montado pela sessão.** Com transceivers fixos e `replaceTrack`, as tracks remotas chegam no `ontrack` sem stream (não há associação de `msid`), principalmente no lado do médico. A sessão cria um único `MediaStream` (fábrica injetável, para os testes em Node), coloca nele cada track remota uma vez só (o `ontrack` dispara de novo em renegociação) e entrega o mesmo objeto do começo ao fim da chamada.
- **Validação nos dois sentidos.** A descrição local e cada candidato local passam pelos schemas Zod do contrato antes de sair. O fim da coleta (`candidate === null`) não é enviado.
- **Candidatos de uma oferta ignorada** são descartados antes do `addIceCandidate`, sem erro. É uma variação do exemplo do W3C: lá o `addIceCandidate` é chamado e o erro é engolido só se `ignoreOffer` estiver ligado. Descartar antes evita que, numa renegociação em que já existe uma descrição remota, um candidato da oferta ignorada seja aplicado à sessão atual. O `catch` do `addIceCandidate` mantém o ramo do W3C para o caso de o `ignoreOffer` ligar enquanto o candidato está sendo aplicado. Os candidatos que chegam antes da descrição remota ficam numa fila e entram depois dela.
- **Erros** chegam ao chamador como `{ kind, cause }` (`signal-send-failed`, `negotiation-failed`, `candidate-failed`). `handleSignal` nunca rejeita. A sessão nunca escreve a `cause` no console, porque mensagens de erro do navegador podem trazer trechos do SDP.

### Aviso de câmera e microfone do outro lado

O evento `mute` da track remota não serve para isso:

- com `replaceTrack(null)`, o Chrome só dispara `mute` quando os pacotes param, com atraso, e o Firefox não garante o disparo;
- com `track.enabled = false` (ADR 0007, microfone mudo), continuam saindo silêncio ou quadros pretos, e não há `mute` nenhum.

O aviso vem então de um evento explícito pela sinalização, `media:state` (`{ audio, video }`), com o último estado de cada lado guardado no servidor e entregue a quem entra de novo. O contrato e o servidor entram num PR próprio, entre o PR 3 e o PR 4 da Etapa 3.

O estado enviado é o da mídia de fato, não só o dos botões (PR 4): `audio` é o microfone ligado e existente, `video` é a track da câmera presente. Uma câmera que falha ou é desconectada no meio da chamada também aparece como desligada para o outro lado. Durante um `getUserMedia` em andamento (troca de câmera), o último estado enviado é mantido, para não mostrar um "câmera desligada" passageiro.

## Alternativas descartadas

- `addTransceiver` nos dois lados: 4 m-lines.
- `addTrack`/`removeTrack` para ligar e desligar a câmera: renegocia a cada clique.
- Papel educado sorteado ou pelo primeiro a chegar: o papel da consulta já distingue os lados e torna os testes determinísticos.
- Aviso de câmera pelo `mute` da track: inconsistente entre navegadores e cego ao `enabled = false`.

## Consequências

- O paciente nunca oferta no fluxo normal. Numa renegociação do médico (como o ICE restart da Etapa 4), o mesmo caminho da resposta vale.
- O `RTCPeerConnection` falso de `@teleconsulta/webrtc/testing` reproduz as regras de que a sessão depende (`recvonly` vindo da oferta, direção da resposta, `negotiationneeded` só em `stable`), com testes de controle que mostram que ele pega o erro. O comportamento real é provado no E2E com dois navegadores (PR 5).
- A troca de dispositivo da Etapa 4 usa o mesmo `replaceTrack`, sem mudança na negociação.

### Firefox no CI sem IPv6 (PR 4, 2026-12-10)

No E2E, o Firefox não conectava dentro do contêiner do Playwright, e o Chromium conectava. Reproduzido com `@playwright/test` 1.65.2 e Firefox 159, na imagem `mcr.microsoft.com/playwright:v1.65.2-noble` (fixada em `apps/web-e2e/Dockerfile`). A coleta de ICE começava e as duas trilhas falhavam na hora: zero candidatos e `iceConnectionState` direto em `failed`.

Um diagnóstico temporário no PR #31 contou candidatos e estados, sem registrar endereços.

- **O contêiner** (visto pelo processo do teste, em Node) tinha `lo` com IPv4 e IPv6 e `eth0` só com IPv4.
- **O Firefox**, pelo próprio log, recebia 3 endereços (`OnStunAddrsAvailable: receiving (3) stun addrs`), começava a coleta (`StartGathering`) e marcava as trilhas como falhas logo em seguida.
- **Variações que não resolveram:** IP do candidato escondido ou à mostra, loopback ligado, sandbox do processo de rede desligado, transporte do WebRTC fora desse processo.
- **O que resolveu:** IPv6 desligado no contêiner (`--sysctl net.ipv6.conf.all.disable_ipv6=1` nas `options` do job E2E). Todas as rodadas conectaram nos dois lados, e a suíte inteira passou sem nova tentativa (run 48633636102).

O sintoma é o do [bug 2047344 do Firefox](https://bugzilla.mozilla.org/show_bug.cgi?id=2047344): Linux sem rota padrão IPv6, coleta sem candidato nenhum. O bug está aberto e não foi confirmado pela Mozilla, e o relato original também usa o Firefox do Playwright. Nós só reproduzimos o problema nesse Firefox, dentro do contêiner do CI. A correção fica só no contêiner; o app não muda. Para saber se a opção ainda é necessária, retire-a numa atualização do Playwright ou do Firefox e veja se o `lobby-firefox` continua passando.

**Limitação conhecida:** no CI, a coleta falhava antes de qualquer candidato, inclusive os do STUN. O TURN não foi testado. Um usuário real com Firefox no Linux sem rota padrão IPv6 pode ter o mesmo problema, mas isso não foi reproduzido fora do CI.
