# 8. Leitor de tela testado em duas camadas

- Status: aceito
- Data: 2026-12-07

## Contexto

O axe encontra problemas estáticos de acessibilidade (contraste, rótulos ausentes, papéis inválidos), mas não diz o que um leitor de tela **fala**: se o nome de um botão de alternância fica fixo e só o estado muda, se um aviso é anunciado sem mover o foco, se o medidor de volume fica se anunciando sozinho. Essas são as perguntas da seção D do [checklist manual da Etapa 1](../testes-manuais/etapa-1.md). Testar com o NVDA à mão a cada PR não se sustenta, e rodar o NVDA na máquina de desenvolvimento está fora de questão.

## Decisão

Duas camadas, com papéis diferentes:

1. **Camada rápida, que bloqueia o merge.** O `@guidepup/virtual-screen-reader` percorre a árvore de acessibilidade no jsdom e registra o que um leitor de tela diria, inclusive os anúncios de regiões live. O teste `PreCallPage.screen-reader.spec.tsx` renderiza a pré-chamada inteira com mídia falsa, via `MediaEnvironmentProvider`, e cobre do D1 ao D8. Roda no `nx test web`, em todo PR.
2. **Camada real, que não bloqueia.** O NVDA de verdade, no Chrome, num runner Windows do GitHub Actions (`.github/workflows/screen-reader.yml`), comandado pelo `@guidepup/playwright`. O NVDA é instalado pela `guidepup/setup-action`, fixada por SHA. O app é construído e servido no próprio job, para testar o commit exato sem depender de deploy nem de segredos. O registro completo das frases faladas (`spokenPhraseLog`) vai para o resumo do job e para um artefato.

Formas de rodar a camada real:

- adicionar a etiqueta `nvda` a um PR, o que roda o workflow da própria branch do PR, antes do merge;
- Actions → "Screen reader (NVDA)" → Run workflow, em qualquer branch;
- automaticamente, toda segunda-feira, na `main`.

Ela fica fora dos checks obrigatórios: é lenta (instala o NVDA e abre um navegador com janela) e pode oscilar com o tempo de resposta da sessão de desktop do runner.

## Consequências

- Uma regressão do que o leitor de tela fala trava o PR em segundos, sem Windows.
- O leitor virtual não é o NVDA. As frases têm o formato dele ("button, Câmera, pressed") e há limitações conhecidas: no `<select>` controlado pelo React, ele lê o `value` (o id) e não o texto da opção. A camada real existe para confirmar o comportamento num leitor de verdade.
- O NVDA do runner fala em inglês: os papéis e estados saem em inglês ("toggle button, pressed") e os nomes saem em português, porque vêm do app. Por isso as asserções comparam trechos, e não frases inteiras.
- A primeira versão da camada rápida já encontrou um problema real: o painel de erro com `role="alert"` era inserido junto com o texto e não era anunciado. A região de alerta agora fica sempre montada (`MediaErrorList`).
- Itens que dependem de hardware ou de outro aplicativo, como câmera em uso por outro programa, não são simuláveis no Chromium. Ficam com a camada rápida e com o teste manual.
