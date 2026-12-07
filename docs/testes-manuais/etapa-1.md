# Testes manuais da Etapa 1: pré-chamada

Os testes automáticos (Vitest, Playwright e axe) rodam só no Chromium, com câmera e microfone falsos. Este checklist cobre o que eles não alcançam: dispositivos reais, outros navegadores e leitor de tela.

**Onde testar:** o preview do PR ou https://teleconsulta-8cv.pages.dev/pre-chamada

**Resultado:** ✅ ok · ❌ falhou (com nota) · ⏭ não testado (com motivo)

## Ambiente

| Campo          | Valor                                                            |
| -------------- | ---------------------------------------------------------------- |
| Data           |                                                                  |
| Sistema        | Windows                                                          |
| Dispositivos   | Webcam Logitech C270 (câmera e microfone) e microfone USB Fifine |
| Saída de áudio | Fone de ouvido (obrigatório em A6 e A8)                          |
| Chrome         | versão:                                                          |
| Firefox        | versão:                                                          |
| NVDA           | versão:                                                          |
| Android        | aparelho e versão do Chrome (opcional):                          |

## Escopo por navegador

| Navegador         | O que roda                                       |
| ----------------- | ------------------------------------------------ |
| Chrome (Windows)  | Seção A completa e seção D (NVDA)                |
| Firefox (Windows) | A1, A3, A4, A6, A9 e A10, mais a seção B inteira |
| Safari            | Não testado (seção C)                            |
| Chrome (Android)  | Opcional: seção E                                |

## A. Cenários comuns

No Firefox, os itens fora do escopo ficam como "⏭ coberto no Chrome (mesmo código, sem diferença conhecida de navegador)".

| #   | O que fazer                                                                    | Resultado esperado                                                                                                                                                                                                                                      | Chrome | Firefox                                                                  |
| --- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------ |
| A1  | Abrir `/pre-chamada` pela primeira vez no navegador.                           | Um único pedido de permissão para câmera e microfone. Depois aparecem o preview, os seletores "Câmera em uso" e "Microfone em uso" e o medidor.                                                                                                         |        |                                                                          |
| A2  | Ligar e desligar a câmera 5 vezes.                                             | O vídeo some ("Câmera desligada") e volta. A luz da C270 apaga e acende. Nada trava.                                                                                                                                                                    |        | ⏭ coberto no Chrome (mesmo código, sem diferença conhecida de navegador) |
| A3  | Mutar e desmutar o microfone 5 vezes, com a câmera ligada.                     | O vídeo **não pisca**. Aparece "Microfone mudo" no lugar do medidor. A luz da C270 continua acesa.                                                                                                                                                      |        |                                                                          |
| A4  | Trocar a câmera e o microfone nos seletores.                                   | Só o dispositivo escolhido muda. Trocar o microfone não reinicia o vídeo.                                                                                                                                                                               |        |                                                                          |
| A5  | Escolher outra câmera, outro microfone e outra saída, depois recarregar.       | As três escolhas continuam.                                                                                                                                                                                                                             |        | ⏭ coberto no Chrome (mesmo código, sem diferença conhecida de navegador) |
| A6  | **Com fone**, ligar "Testar microfone" e falar.                                | A voz sai natural, sem cortes e sem soar abafada. Desligar o teste para o som.                                                                                                                                                                          |        |                                                                          |
| A7  | Mutar o microfone com o teste ligado.                                          | O teste para. O botão fica indisponível, com "Ative o microfone para testar" ao lado. Desmutar não religa o teste.                                                                                                                                      |        | ⏭ coberto no Chrome (mesmo código, sem diferença conhecida de navegador) |
| A8  | Com o teste ligado, trocar a "Saída de áudio" (se o seletor aparecer).         | O som do teste passa para a saída escolhida.                                                                                                                                                                                                            |        | ⏭ coberto no Chrome (mesmo código, sem diferença conhecida de navegador) |
| A9  | Copiar o endereço de `/pre-chamada`, abrir numa aba nova e não clicar em nada. | O medidor mexe ao falar. Se aparecer "Ativar medidor de áudio", um clique em qualquer lugar da página ativa o medidor. No Chrome, o esperado é o medidor funcionar direto, porque a página está capturando áudio.                                       |        |                                                                          |
| A10 | Bloquear a câmera nas configurações do site e recarregar.                      | Aparece "Acesso à câmera e ao microfone bloqueado", com as instruções. O pedido é conjunto, então não diz qual dos dois foi negado. Desligar a câmera faz o microfone voltar sozinho. Liberar a câmera e clicar em "Tentar de novo" faz o vídeo voltar. |        |                                                                          |
| A11 | Abrir o app Câmera do Windows usando a C270 e recarregar a pré-chamada.        | Aparece "A câmera ou o microfone está em uso". Fechar o app Câmera e clicar em "Tentar de novo" faz o vídeo voltar.                                                                                                                                     |        | ⏭ coberto no Chrome (mesmo código, sem diferença conhecida de navegador) |
| A12 | Com a página aberta, desconectar a C270 e depois conectar de novo.             | Ao desconectar: nenhuma tela de erro, aparece "Nenhuma câmera encontrada — você pode seguir só com o microfone." e o microfone segue no Fifine. Ao conectar: a câmera volta sem recarregar a página.                                                    |        | ⏭ coberto no Chrome (mesmo código, sem diferença conhecida de navegador) |
| A13 | Usar só o teclado: Tab, Shift+Tab, Enter, Espaço e setas nos seletores.        | Todos os controles são alcançáveis, o foco está sempre visível e a ordem segue a tela.                                                                                                                                                                  |        | ⏭ coberto no Chrome (mesmo código, sem diferença conhecida de navegador) |
| A14 | Zoom de 200% no navegador.                                                     | Nada fica cortado e não aparece rolagem horizontal.                                                                                                                                                                                                     |        | ⏭ coberto no Chrome (mesmo código, sem diferença conhecida de navegador) |

## B. Firefox (Windows)

| #   | O que fazer                                                                                                                                    | Resultado esperado                                                                                        | Por que testar                                                                                                                                  | Resultado |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| B1  | No pedido de permissão, deixar "Lembrar esta decisão" **desmarcado**. Recarregar.                                                              | O Firefox pergunta de novo e, depois de aceitar, tudo volta a funcionar.                                  | Sem permissão persistente, cada visita começa do zero.                                                                                          |           |
| B2  | Numa janela privada: escolher a outra câmera e recarregar.                                                                                     | A câmera escolhida continua.                                                                              | Na janela privada os ids dos dispositivos mudam, então a escolha é recuperada pelo rótulo.                                                      |           |
| B3  | Ver se o seletor "Saída de áudio" aparece.                                                                                                     | Aparecer ou não aparecer é aceitável. Nenhum erro na tela. Se aparecer, a troca funciona (A8).            | O Firefox só lista as saídas em alguns casos. O seletor depende de detecção de suporte.                                                         |           |
| B4  | Com o teste ligado, rodar no console (F12): `document.querySelector('[data-testid=mic-loopback]').srcObject.getAudioTracks()[0].getSettings()` | `echoCancellation: false`, `noiseSuppression: true`, `autoGainControl: true`.                             | O teste abre uma segunda captura sem cancelamento de eco (ADR 0006). O Firefox pode tratar a segunda captura do mesmo microfone de outro jeito. |           |
| B5  | Repetir A6 com atenção à qualidade da voz.                                                                                                     | A voz sai natural. Se sair cortada e B4 mostrar `echoCancellation: true`, o Firefox ignorou a constraint. | Confirma B4 pelo que se ouve.                                                                                                                   |           |
| B6  | Depois de desligar o teste, ver o ícone de captura na barra de endereço.                                                                       | Só a captura da chamada continua; não sobra fluxo extra.                                                  | A captura do teste precisa ser encerrada.                                                                                                       |           |

## C. Safari (macOS e iOS)

⏭ **Não testado (sem macOS/iOS).** Nenhum aparelho Apple disponível. Riscos conhecidos, a conferir quando houver acesso:

- **Regra de autoplay:** o Safari aplica a regra de verdade. Ao recarregar, o medidor pode começar suspenso, mostrando "Ativar medidor de áudio". Esse caminho só foi testado com simulação no Playwright.
- **Uma captura por dispositivo (iOS):** abrir a captura do teste de microfone pode encerrar a captura da chamada. O código para o teste com a mensagem "O teste de microfone parou porque o microfone foi interrompido" e não religa sozinho, para não entrar em laço, mas isso não foi verificado num aparelho.
- **Ids que mudam entre sessões:** a escolha de dispositivo deve ser recuperada pelo rótulo.
- **`setSinkId`:** o suporte depende da versão. O seletor de saída só aparece se houver suporte.

## D. NVDA no Chrome (Windows)

Antes de começar, confira que a voz do NVDA está em português.

| #   | O que fazer                                                                          | O NVDA deve dizer                                                                                                    | Resultado |
| --- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | --------- |
| D1  | Tab até os botões "Câmera" e "Microfone".                                            | O nome, o tipo "botão de alternância" e o estado ("pressionado" ou "não pressionado"). O nome não muda; só o estado. |           |
| D2  | Ativar cada um com Espaço.                                                           | O novo estado, uma vez.                                                                                              |           |
| D3  | Tab até "Câmera em uso", "Microfone em uso" e "Saída de áudio"; trocar com as setas. | O rótulo, "caixa de combinação" e o dispositivo selecionado. A troca é anunciada.                                    |           |
| D4  | No modo de navegação, chegar ao medidor com as setas.                                | Algo como "Nível do microfone, medidor, 3 de 10". O medidor **não** é anunciado sozinho, sem você chegar até ele.    |           |
| D5  | Ligar "Testar microfone".                                                            | "Teste de microfone ligado: você está ouvindo o seu microfone."                                                      |           |
| D6  | Mutar e chegar ao botão "Testar microfone" pelo modo de navegação.                   | "indisponível", e depois "Ative o microfone para testar" (como descrição do botão ou como o texto seguinte).         |           |
| D7  | Repetir A10, A11 e A12 com o NVDA ligado.                                            | As mensagens de erro e o aviso de câmera ausente são anunciados sem precisar mover o foco.                           |           |
| D8  | Recarregar a página.                                                                 | "Pedindo acesso aos dispositivos…" é anunciado uma vez.                                                              |           |

## E. Chrome no Android (opcional)

| #   | O que fazer                             | Resultado esperado                                                                                                                      | Resultado |
| --- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| A1  | Abrir `/pre-chamada` pela primeira vez. | Um pedido de permissão; preview, seletores e medidor aparecem.                                                                          |           |
| A2  | Ligar e desligar a câmera 5 vezes.      | O vídeo some e volta, sem travar.                                                                                                       |           |
| A3  | Mutar e desmutar o microfone 5 vezes.   | O vídeo não pisca; aparece "Microfone mudo".                                                                                            |           |
| A6  | Com fone, ligar "Testar microfone".     | A voz sai natural. Se o teste parar com "O teste de microfone parou…", anote: o Android também pode ter só uma captura por dispositivo. |           |
| A14 | Tela pequena, em retrato e em paisagem. | Nada fica cortado, sem rolagem horizontal; os botões cabem e podem ser tocados.                                                         |           |

## Falhas encontradas

Cada ❌ vira um PR `fix/…` separado, com link aqui.

| Item | Navegador | O que aconteceu | PR  |
| ---- | --------- | --------------- | --- |
