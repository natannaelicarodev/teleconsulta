# 7. Microfone mudo por `track.enabled`, sem `stop()`

- Status: aceito
- Data: 2026-12-07
- Altera a decisão 3 do plano da Etapa 1 só para o microfone; a câmera continua com `stop()`.

## Contexto

No plano da Etapa 1, desligar câmera ou microfone na pré-chamada chamava `track.stop()`, e religar fazia um novo `getUserMedia`. No teste manual do preview (Windows, Chrome, webcam Logi C270 e um microfone USB Fifine separado), desligar o microfone fazia o vídeo piscar. O diagnóstico no console mostrou `video track ended`: quem encerrou a track foi a fonte, não o app. Abrir e fechar o dispositivo de áudio derrubava a câmera no nível do sistema operacional ou do driver. A suspeita é disputa de banda entre os dois dispositivos no mesmo barramento USB. A recuperação automática pedia a câmera de novo, e a prévia ainda desmontava o `<video>` nesse meio-tempo.

Com o dispositivo falso do Chromium nada disso acontece: o problema depende do hardware, e o app não pode assumir que ele não existe.

## Decisão

- **Mutar o microfone é `track.enabled = false`; desmutar é `true`.** A mesma track continua viva, sem `getUserMedia` e sem `stop()`. O dispositivo de áudio não abre nem fecha, então o sistema não mexe nos outros dispositivos. É o que as plataformas de vídeo costumam fazer.
- **O microfone só é parado** ao sair da tela, ao trocar de dispositivo (PR 5b) ou em erro.
- **O estado "mudo" vale para qualquer track nova:** uma track recuperada depois de cair, ou a primeira, se o usuário mutou antes da permissão, já nasce mudo.
- **A câmera continua com `stop()`,** porque a luz precisa apagar quando o usuário desliga a câmera. Se em algum hardware isso derrubar o áudio, a recuperação automática pede o microfone de novo (uma tentativa, ADR 0006) e preserva o "mudo".
- **O `<video>` da prévia nunca é desmontado** enquanto a tela existe. Desligada, carregando ou recuperando são `srcObject = null` com um overlay, e o `srcObject` só é reatribuído quando a referência muda de fato.

## Consequências

- Mutar e desmutar é instantâneo e não depende do dispositivo. O E2E confirma que não há nenhum `getUserMedia`.
- Com o microfone mudo, a luz ou o indicador de "microfone em uso" do sistema continua aceso. Isso é aceitável: a tela mostra o estado mudo, e sair dela libera o dispositivo.
- Uma track muda produz silêncio. O medidor do PR 6 não deve mostrar nível zero como se o microfone estivesse quebrado: com `micOn = false`, a UI mostra "Microfone mudo" no lugar do medidor. O `audioStream` não muda de referência ao mutar.
- Na chamada (Etapa 3) vale o mesmo: `enabled = false` na track local faz o WebRTC enviar silêncio, sem renegociar nem trocar a track no `RTCRtpSender`.
