# 6. Mídia local por loop de reconciliação

- Status: aceito
- Data: 2026-12-07

## Contexto

Na pré-chamada, câmera e microfone mudam por vários motivos: o usuário liga e desliga cada um, troca de dispositivo (PR 5b), um dispositivo é desconectado ou conectado (`devicechange`), a permissão é revogada (track `ended`) e a tela é fechada. A primeira versão fazia um pedido direto por evento, sempre do conjunto inteiro, e isso trazia três problemas:

- **Pedidos concorrentes:** cliques rápidos geravam vários `getUserMedia` ao mesmo tempo. O resultado dependia da ordem em que cada um voltava, e no iOS uma segunda captura do mesmo tipo derruba a primeira.
- **Desligar um reiniciava o outro:** como o pedido era sempre do conjunto, desligar a câmera parava e pedia de novo o microfone.
- **Regras espalhadas:** "pedir só o que existe", "uma tentativa automática quando a track termina" e "parar o que chegar atrasado" ficavam divididas entre vários handlers.

## Decisão

`createLocalMedia` (em `libs/web/media`, sem React) separa dois estados:

- **Desejado:** câmera ligada e, a partir do PR 5b, o dispositivo escolhido. As ações do usuário só alteram esse estado. O microfone é sempre desejado: mutar só muda `track.enabled`, sem passar pelo loop (ADR 0007).
- **Real:** as tracks vivas, a lista de dispositivos e os erros de cada um.

Um único processo assíncrono compara os dois e dá **um passo por vez** (listar, pedir os dois, ligar um, desligar um) até que fiquem iguais:

- **Pedidos:** nunca há dois `getUserMedia` em andamento, e o último clique vence, porque cada passo lê o estado desejado na hora em que começa.
- **Troca de um tipo:** `switchMediaStream` mexe só nele e para a track antiga antes de pedir a nova, como o iOS exige.
- **Erros:** um erro trava aquele dispositivo até uma ação do usuário (tentar de novo, ligar ou desligar) ou até a conexão de um dispositivo novo. Com isso, uma track que termina sozinha gera no máximo uma tentativa automática.
- **Dispositivo escolhido (PR 5b):** a escolha do usuário é pedida com `exact`; se falhar, vira erro daquele tipo. O dispositivo lembrado (`localStorage`, por id e, se o id mudou, por rótulo) é pedido com `ideal` no pedido dos dois, porque um `exact` que falhasse ali derrubaria o outro também. O Chromium ignora `ideal` em `deviceId`, então, quando a lista com rótulos confirma que o dispositivo existe e a track veio de outro, o loop pede uma vez com `exact` só aquele tipo. Se falhar, esquece o lembrado e volta ao padrão sem mostrar erro (exceto permissão negada). Se o navegador ainda entregar outro, aceita: não há laço.
- **`start`/`stop`:** `stop()` incrementa uma geração. Um passo que termina numa geração antiga tem as tracks paradas e é descartado.
- **Estado para fora:** um snapshot imutável, que é o mesmo objeto enquanto nada muda (contrato do `useSyncExternalStore`). `audioStream` e `videoStream` só mudam de referência quando a track daquele tipo muda; o medidor e o teste de microfone do PR 6 dependem disso.

O hook `useLocalMedia` é só uma ligação com o React.

## Consequências

- Corrida, iOS, ausência de dispositivo e repetição de pedidos ficam num só lugar e são testados em Node, com um ambiente falso que conta as chamadas simultâneas.
- Há mais código do que num `useEffect` por evento, e é preciso entender o modelo "desejado × real" antes de mexer.
- **Relação com a máquina de estados da chamada (Etapa 3):** elas não competem. A `call-machine` (XState) cuida do ciclo da consulta (`preCall → lobby → connecting → connected ⇄ reconnecting → ended`). O `createLocalMedia` cuida dos dispositivos locais e vira um serviço que a máquina usa: ela lê o snapshot (por exemplo, `audioStream` e `videoStream` para `replaceTrack`) e envia intenções (`setCameraOn`, `setMicOn`, `stop` no `HANG_UP`). Os estados da chamada não se misturam com os de cada dispositivo, e a mesma lógica de mídia serve à pré-chamada e à chamada.
