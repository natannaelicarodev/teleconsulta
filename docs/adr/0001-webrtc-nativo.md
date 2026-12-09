# 1. WebRTC nativo, sem SDK de vídeo

- Status: aceito
- Data: 2026-12-07

## Contexto

A fase 1 é uma videochamada 1:1 entre médico e paciente. Há SDKs prontos (LiveKit, Daily, Agora, Twilio, simple-peer) que entregam isso em poucas linhas, mas escondem justamente o que este projeto quer mostrar: oferta e resposta SDP, ICE, STUN/TURN, renegociação e reconexão. O projeto é de portfólio, e essas são as perguntas mais prováveis numa entrevista.

Com duas pessoas, a mídia pode ir direto entre os navegadores (P2P). Não precisamos de um servidor de mídia (SFU), que é o principal motivo para adotar esses SDKs.

## Decisão

- Usar a API nativa do navegador: `RTCPeerConnection`, `RTCDataChannel` e `getStats`.
- Implementar o padrão _perfect negotiation_ em `libs/web/webrtc`, uma lib sem React.
- A sinalização fica num servidor próprio (Fastify + Socket.IO), que só repassa mensagens. Ele nunca recebe mídia.
- STUN/TURN da Cloudflare, com credenciais temporárias geradas no servidor. (TURN trocado pela Metered, com credencial compartilhada e rotação: [ADR 0011](0011-credenciais-turn.md).)
- Nenhum SDK de vídeo é permitido (regra no `CLAUDE.md`).

## Consequências

- Mais código e mais casos para tratar: glare na negociação, ICE restart, troca de dispositivo, diferenças do Safari. É exatamente isso que o projeto quer provar.
- Sem SFU, o modelo não escala para chamadas em grupo. Isso está fora do escopo da fase 1.
- Sem um bom TURN, a chamada falha em redes restritivas. Mitigação: TURN desde a Etapa 3 e teste entre Wi-Fi e 4G.
- A lógica de WebRTC fica isolada e testável, pronta para a divisão em microfrontends da fase 4.
