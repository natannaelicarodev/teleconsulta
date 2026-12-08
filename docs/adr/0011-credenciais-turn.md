# 11. Credenciais TURN temporárias pela Cloudflare

- Status: aceito
- Data: 2026-12-08
- Plano: [plano da Etapa 3](../plano-etapa-3.md), PR 1 e decisões D1 e D3

## Contexto

Sem TURN, uma chamada WebRTC não conecta em parte das redes (4G com NAT simétrico, redes corporativas): os dois navegadores não acham um caminho direto, e o TURN retransmite a mídia, ainda cifrada ponta a ponta (DTLS-SRTP). O plano da fase 1 escolheu o Cloudflare Realtime TURN: 1.000 GB por mês gratuitos (compartilhados com o SFU), US$ 0,05 por GB acima disso. A documentação não diz o que acontece numa conta sem cartão que passa da franquia.

Uma credencial TURN fixa no front seria pública: qualquer pessoa poderia usar o nosso TURN como retransmissor e gastar a franquia. O CLAUDE.md exige credenciais geradas no servidor, com validade curta.

## Decisão

- **Geração:** `GET /ice-servers` no servidor de sinalização chama `POST https://rtc.live.cloudflare.com/v1/turn/keys/{CLOUDFLARE_TURN_KEY_ID}/credentials/generate-ice-servers` com `Authorization: Bearer {CLOUDFLARE_TURN_API_TOKEN}` e `ttl` de 2 h. A Cloudflare recomenda um TTL maior que a sessão, porque a alocação TURN é renovada com a mesma credencial durante a chamada.
- **Quem recebe (decisão D1):** só o médico (`doctorKey`) ou o paciente (`participantToken`) de uma consulta cujo paciente **já foi admitido**. Antes da admissão, 403 para os dois: sem essa regra, qualquer pessoa cria uma consulta pelo `POST /consultations`, recebe a `doctorKey` e gera credenciais. A credencial da consulta vai no cabeçalho `Authorization`, nunca na URL, que o Fastify registra no log.
- **Limites (decisão D1):** 10 credenciais por minuto por consulta e 30 por hora no servidor inteiro, em janelas deslizantes, em memória (como as consultas, [ADR 0009](0009-consultas-em-memoria-e-credenciais-da-sala.md)). Acima disso, 429 com `Retry-After`.
- **URLs:** a Cloudflare devolve 2 URLs STUN e 6 TURN; o Firefox fica mais lento com 5 ou mais servidores. O servidor escolhe por regra (esquema, porta, transporte), no máximo uma de cada: STUN na 3478, TURN UDP e TCP na 3478, TURNS (TLS) na 443.
- **Sem TURN:**
  - Em produção, a subida falha sem as duas variáveis (mesma regra do `ALLOWED_ORIGINS`).
  - Local, CI e E2E, sem as variáveis: `{ iceServers: [] }`. Duas abas na mesma máquina conectam pelos candidatos locais e o CI não depende de rede externa.
  - Cloudflare fora do ar, resposta inválida ou nenhuma URL TURN depois do filtro: 200 só com `stun:stun.cloudflare.com:3478` e o log `turn-credentials-failed` com o motivo. A chamada ainda funciona em muitas redes; um 503 derrubaria todas.
- **Segredos:** os valores ficam só no painel do Railway; o `.railway/railway.ts` usa `preserve()` para mantê-los sem expô-los. Logs nunca trazem o token da Cloudflare, o `username`/`credential` gerados, a `doctorKey` nem o `participantToken`.

## Consequências

- Só quem está numa chamada consome TURN, e um único abuso fica limitado a 30 credenciais por hora. Do outro lado, uma demonstração com muitas chamadas seguidas pode ter a 31ª chamada da hora só com STUN.
- O servidor passa a depender de uma API externa para o TURN, com fallback para STUN e aviso no log.
- Plano B, se a Cloudflare deixar de servir: Metered Open Relay (20 GB gratuitos por mês), trocando só o cliente em `apps/signaling/src/ice/cloudflare-turn.ts`.
