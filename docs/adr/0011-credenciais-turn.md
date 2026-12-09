# 11. Credenciais TURN pela Metered, com rotação no servidor

- Status: aceito
- Data: 2026-12-09
- Plano: [plano da Etapa 3](../plano-etapa-3.md), PR 1 e decisões D1 e D3

## Contexto

Sem TURN, uma chamada WebRTC não conecta em parte das redes (4G com NAT simétrico, redes corporativas): os dois navegadores não acham um caminho direto, e o TURN retransmite a mídia, ainda cifrada ponta a ponta (DTLS-SRTP).

O plano da fase 1 escolheu o Cloudflare Realtime TURN, mas a Cloudflare pede cartão para ativar o Realtime, e o projeto não usa serviços que pedem cartão. O TURN passou para a Metered. O plano de 20 GB da Metered também pedia cartão; a conta usa o plano **"TURN TRIAL GLOBAL 500MB"**, sem cartão:

- franquia de **500 MB por mês**, renovada todo mês;
- acima da franquia, segundo o painel, "the TURN Server will stop working", com "Overage amount $0". Sem cartão, não há como cobrar: o TURN só para até o mês seguinte.
- franquia e comportamento conferidos no painel da Metered pelo Natannael em 2026-12-09.

O STUN continua `stun:stun.cloudflare.com:3478`, público e sem conta.

Uma credencial TURN fixa no front seria pública: qualquer pessoa poderia usar o nosso TURN como retransmissor e gastar a franquia. O CLAUDE.md exige credenciais criadas no servidor, sem segredo no front.

A Metered tem um limite que muda o desenho: uma credencial recém-criada leva até 2 minutos para funcionar ("Allow up to 2 minutes for a new credential to propagate"), e a própria Metered recomenda criar antes e reaproveitar entre chamadas. Criar uma credencial por chamada, como estava na decisão D1, deixaria toda chamada sem TURN nos primeiros minutos.

## Decisão

- **Uma credencial compartilhada, com rotação.** O servidor mantém uma credencial da Metered que serve a todas as chamadas.
  - Ela vale 4 h (`expiryInSeconds` 14 400) e só é entregue enquanto restarem pelo menos 2 h. A expiração é um corte duro que derruba chamadas em andamento; com 2 h de folga, uma consulta de demonstração cabe.
  - Uma credencial com menos de 2 h deixa de ser entregue, mas não é apagada: as chamadas que já a usam continuam até ela vencer.
- **Rotação preguiçosa, sem timers.** O servidor dorme no Railway, então tudo acontece em resposta a pedidos.
  - Quando a credencial corrente passa de 1 h 50 min de idade, o próximo pedido cria a seguinte em segundo plano.
  - A seguinte passa a ser entregue quando tiver 2 min de idade, ou antes, se a atual deixar de ser entregável.
- **Aquecimento no `POST /consultations`.** Criar a consulta dispara a preparação da credencial sem esperar por ela: o 201 nunca espera a Metered. Até o paciente ser admitido costumam passar minutos. O servidor não cria credencial ao subir, para não criar uma a cada vez que o Railway o acorda.
- **Reaproveitamento depois de reiniciar.** A Metered não informa quando uma credencial foi criada nem quando vence. Por isso o label de cada credencial guarda a expiração absoluta: `teleconsulta-signaling-exp-<epoch em segundos>`.
  - Sem credencial na memória, o servidor lista as existentes (no máximo 3 páginas) e reaproveita a de maior expiração com pelo menos 2 h restantes.
  - Um label que não dá para ler é ignorado: nada é reaproveitado sem expiração conhecida.
  - Se a Metered recusar a lista (a documentação cita "api not available under free plan"), o servidor registra `turn-credential-list-failed` e cria uma credencial nova.
- **Uma operação com a Metered por vez.** Pedidos simultâneos esperam a mesma operação.
  - Cada requisição tem 5 s de timeout.
  - Depois de uma falha, o servidor passa 1 min sem chamar a Metered de novo.
  - São no máximo 6 criações por hora, por processo.
- **Criação parcial.** Se a criação dá certo e a leitura dos ICE servers falha:
  - por falha de rede, a credencial fica guardada e só a leitura é repetida;
  - por resposta inválida, a credencial é apagada (`DELETE /api/v1/turn/credential` pelo `username`). Se o `DELETE` falhar, isso só vai para o log.
- **Quem recebe (decisão D1).** Só o médico (`doctorKey`) ou o paciente (`participantToken`) de uma consulta cujo paciente **já foi admitido**. Antes da admissão, 403 para os dois. A credencial da consulta vai no cabeçalho `Authorization`, nunca na URL, que o Fastify registra no log.
- **Limites de entrega (decisão D1).** 10 entregas por minuto por consulta e 30 por hora no servidor inteiro, em janelas deslizantes em memória (como as consultas, [ADR 0009](0009-consultas-em-memoria-e-credenciais-da-sala.md)). Acima disso, 429 com `Retry-After`.
- **URLs.** A Metered devolve o STUN dela e de 4 a 5 URLs TURN, e o Firefox fica mais lento com 5 servidores ou mais. A lista é validada pelo contrato, e toda entrada TURN tem de ser do `username` da credencial. O servidor escolhe por regra (esquema, porta, transporte):
  - nosso STUN;
  - TURN UDP na 80;
  - TURN TCP na 80;
  - TURNS (TLS) na 443 ou, se não houver, TURN TCP na 443.
- **Sem TURN:**
  - Em produção, a subida falha sem as duas variáveis (`METERED_APP_NAME`, `METERED_SECRET_KEY`), como acontece com o `ALLOWED_ORIGINS`.
  - Local, CI e E2E, sem as variáveis: `{ iceServers: [] }`. Duas abas na mesma máquina conectam pelos candidatos locais, e o CI não depende de rede externa.
  - Metered fora do ar, resposta inválida, limite de criação ou intervalo depois de falha: 200 só com o STUN e o log `turn-credentials-failed` com o motivo. A chamada ainda funciona em muitas redes; um 503 derrubaria todas.
- **Segredos:**
  - A `secretKey` da Metered fica só no painel do Railway; o `.railway/railway.ts` usa `preserve()`.
  - Ela vai na query das chamadas à Metered (é assim que a API deles funciona). As URLs são montadas com `URL`/`URLSearchParams`, e os erros guardam só o tipo de falha, sem URL, corpo, `cause` ou stack.
  - Os logs têm só o `reason`. Nunca trazem a `secretKey`, o `username`, o `password` ou o `apiKey` da credencial, a `doctorKey` nem o `participantToken`.

## Consequências

- **A credencial é compartilhada por até 4 h.** Quem a copiar de uma chamada pode usá-la como retransmissor até ela vencer e gastar a franquia. O 403 antes da admissão e os limites de entrega continuam, mas limitam entregas, não o uso de uma credencial já copiada. Foi aceito pelo Natannael ao trocar a credencial por chamada da decisão D1.
- **Admitir com credencial fria.** Uma credencial com menos de 2 minutos é entregue mesmo assim, e o log registra `turn-credential-warming`. Se a chamada depender de TURN, ela falha e termina. O ICE restart da Etapa 4 resolve isso. O aquecimento no `POST /consultations` torna esse caso raro.
- **Franquia de 500 MB por mês.** Acima dela, o TURN para até o mês seguinte, sem cobrança. O pior caso é igual a não ter TURN, e o consumo deve ser acompanhado no painel da Metered.
- **Risco do "TRIAL".** O plano se chama "TURN TRIAL" e mostra renovação mensal, mas não diz se termina. Se a Metered passar a pedir cartão, o projeto volta para só STUN.
- **Aquecimento disparável por anônimo.** O `POST /consultations` é público, então um anônimo pode disparar o aquecimento. Isso não cria mais de uma credencial, por causa do reaproveitamento, da operação única e do limite de 6 criações por hora.
- **Limite por processo.** O limite de criação não sobrevive a um reinício. O reaproveitamento pela lista evita criar uma credencial a cada vez que o servidor acorda, quando a Metered aceita listar.
- **A `secretKey` aparece nos logs de acesso da própria Metered**, porque vai na query. O remédio é a troca de chave do [guia](../deploy/metered-turn.md).
- **Plano B, se a Metered deixar de servir ou pedir cartão:** só STUN, com a limitação documentada (pode não conectar em 4G e em redes corporativas). O "static auth" do Open Relay foi descartado: o segredo seria público e não haveria controle de uso.
