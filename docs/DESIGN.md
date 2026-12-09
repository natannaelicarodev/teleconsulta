# DESIGN.md — Teleconsulta

> Design brief vivo do projeto. Seções 1–2: verdade do produto e intenção. Seções 3–12: o sistema visual.
> Ordem de leitura: tokens no código (`apps/web/src/styles.css`) → este arquivo → padrões da skill antiwebslop.
> Referência visual navegável de todas as telas e estados: [`docs/design/referencia.html`](design/referencia.html). Imagem de compartilhamento: [`docs/design/og-teleconsulta.png`](design/og-teleconsulta.png).
> Formato compatível com a skill [antiwebslop](https://github.com/cesaroeduardo/antiwebslop): o bloco `design-tokens` é lido pelo `slop-lint`.

## 1. Verdade do produto

- **Usuários:**
  - **Quem avalia o portfólio** (recrutador, pessoa técnica): desktop, duas abas abertas, quer entender o produto em segundos e testar sozinho.
  - **O médico simulado:** desktop, numa sala silenciosa, com câmera e microfone.
  - **O paciente simulado:** quase sempre no celular, abrindo um link recebido. Pode estar ansioso e com pouca familiaridade técnica.
- **Propósito:** uma teleconsulta 1:1 real, com sala de espera, entre médico e paciente, com WebRTC nativo e acessível de ponta a ponta.
- **Restrições:**
  - texto da interface em português do Brasil;
  - WCAG 2.2 AA, teclado, leitor de tela (NVDA) e reflow em 320 px;
  - dados fictícios, nada gravado;
  - custo zero;
  - stack shadcn/ui + Radix + Tailwind 4;
  - fontes servidas pelo próprio site (LGPD: nada de Google Fonts por CDN);
  - nenhuma foto de pessoa.
- **Sucesso significa:**
  - **Início:** a pessoa entende o que é e cria uma consulta em até 10 s.
  - **Sala do médico:** o médico vê que o paciente chegou sem procurar e admite com um clique.
  - **Paciente:** entra na sala de espera em menos de 30 s, sabendo o que vai acontecer.
- **Conteúdo real disponível:** o próprio app (componentes reais), o diagrama da arquitetura (`docs/plano-fase-1.md`), os textos já existentes em `features/*/messages`.

## 2. Leitura de design e tipos de superfície

Leitura: um app de teleconsulta para médico e paciente, com linguagem clínica, calma e direta, feito em React + Tailwind 4 + shadcn/ui.

| Superfície                           | Tipo                            | V   | M   | D   |
| ------------------------------------ | ------------------------------- | --- | --- | --- |
| Início                               | persuade (vitrine de portfólio) | 6   | 3   | 4   |
| Sala do médico                       | operate                         | 3   | 2   | 5   |
| Entrada e sala de espera do paciente | operate (fluxo curto)           | 2   | 2   | 3   |
| Câmera e microfone                   | operate                         | 3   | 2   | 5   |
| Chamada                              | operate, imersiva               | 3   | 2   | 3   |
| Fim e estados de erro                | read curto                      | 2   | 1   | 2   |

(V = variação de composição, M = movimento, D = densidade; escala de 1 a 10, ver as `dials` da skill antiwebslop.)

## 3. Direção visual e proibições do projeto

**Conceito: a placa da porta do consultório.** Na clínica, a placa na porta diz se a sala está livre, se há alguém esperando ou se a consulta está acontecendo. Aqui, essa placa é o único elemento forte da tela: uma superfície grande, com o estado em tipografia grande, cuja **cor é o estado**:

- **Livre:** superfície neutra.
- **Paciente esperando:** teal sólido.
- **Problema de conexão:** âmbar.

Ela aparece na sala do médico, na sala de espera do paciente e, como exemplo do produto, na abertura do Início. Todo o resto da tela fica quieto.

- Mostrar o produto e o que acontece de verdade: o componente real, o diagrama real da arquitetura. Nada de maquete feita de `div`s fingindo ser tela.
- Uma única cor de destaque (teal), com uma tarefa só: a ação principal e o estado atual.
- Hierarquia por tamanho, peso e espaço; borda só onde agrupa, sombra só no que flutua.
- Texto que diz o que acontece ("Admitir Lyara", "Criar uma consulta de demonstração"), nunca "Começar" ou "Saiba mais".

**Proibições do projeto** (além do catálogo antiwebslop):

- foto ou ilustração de pessoas (só a inicial do nome no lugar do vídeo);
- linha de números grandes com legenda pequena (ex.: "0 / P2P / AA / R$ 0");
- rótulo em caixa alta acima de títulos (eyebrow);
- listras ou padrões de fundo decorativos;
- texto unido por ponto médio ("A · B · C");
- travessão em texto de interface;
- animação em loop que não represente trabalho real acontecendo (o indicador "ligando o servidor" é trabalho real; um ponto pulsando na sala de espera não é).

**Exceções legítimas, com motivo:**

- **Teal em app de saúde:** é a cor de jaleco e de centro cirúrgico, a identidade adotada desde a Etapa 1. É usada só como destaque, nunca como cor de fundo da página.

## 4. Tokens de cor

```design-tokens
fonts: Atkinson Hyperlegible Next, Atkinson Hyperlegible Mono
colors: #F3F6F5, #FFFFFF, #12211F, #40514D, #D4DDDA, #6F7F7B, #0F766E, #0A524C, #DCEDEA, #D8F0EB, #FBEFD9, #753B05, #B42318, #FDECEA, #0E1715, #18241F, #2A3A35, #EEF4F2, #C3D6D1, #263631
radii: 0, 8px, 14px, 16px, 9999px
```

Contraste medido em duas réguas:

- **WCAG 2 (norma):** todos os pares de texto passam AA; os valores estão na coluna.
- **APCA (segunda checagem):** calculado com o algoritmo do Pocket Design (APCA 0.0.98G), reimplementado localmente. Meta: Lc ≥ 75 para texto de 16 px normal e Lc ≥ 60 para texto em negrito ou a partir de 24 px. Dois pares passavam no WCAG 2 e falhavam aqui; os dois foram corrigidos (ver o registro de decisões).

| Token (shadcn/ui → projeto)          | Valor                 | Tarefa                                                                                     | Contraste                                               |
| ------------------------------------ | --------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| `--background`                       | `#F3F6F5`             | fundo da página (neutro levemente esverdeado, não creme)                                   | —                                                       |
| `--card`, `--popover`                | `#FFFFFF`             | superfícies elevadas, campos                                                               | —                                                       |
| `--foreground`                       | `#12211F`             | texto                                                                                      | 15,3:1 no fundo                                         |
| `--muted-foreground`                 | `#40514D`             | texto secundário                                                                           | 7,7:1 no fundo                                          |
| `--border`                           | `#D4DDDA`             | linhas decorativas e divisórias (nunca em controle)                                        | 1,4:1 (decorativo)                                      |
| `--input`                            | `#6F7F7B`             | borda de todo controle interativo                                                          | 3,9:1 no fundo (≥ 3:1, WCAG 1.4.11)                     |
| `--primary`                          | `#0F766E`             | ação principal e estado atual, só como **preenchimento** (botão, placa, ponto)             | 5,5:1 no branco                                         |
| `--primary-foreground`               | `#FFFFFF`             | texto sobre teal                                                                           | 5,5:1                                                   |
| `--primary-hover`                    | `#0A524C`             | hover do primário; **todo texto teal** (links, "Captando sua voz")                         | 9,0:1 no branco, APCA Lc 90                             |
| `--accent`, `--secondary`            | `#DCEDEA`             | estado concluído e selecionado                                                             | —                                                       |
| `--accent-foreground`                | `#0A524C`             | texto sobre `--accent`                                                                     | 7,5:1                                                   |
| `--primary-muted-foreground`         | `#D8F0EB`             | só o rótulo de estado, **em negrito**, sobre teal. A linha de contexto da placa usa branco | 4,6:1, APCA Lc 69 (passa só em negrito)                 |
| `--ring`                             | `#0F766E`             | anel de foco: 3 px, afastado 3 px                                                          | —                                                       |
| `--warning` / `--warning-foreground` | `#FBEFD9` / `#753B05` | conexão perdida, reconectando                                                              | 7,7:1                                                   |
| `--destructive`                      | `#B42318`             | preenchimento só no botão "Encerrar chamada"; texto e borda dos estados desligados         | 6,6:1                                                   |
| `--destructive-muted`                | `#FDECEA`             | fundo de erro e de alternador desligado                                                    | texto `--destructive` 5,8:1                             |
| `--call-background`                  | `#0E1715`             | fundo da chamada                                                                           | —                                                       |
| `--call-surface`                     | `#18241F`             | área de vídeo, barra de controles                                                          | —                                                       |
| `--call-border`                      | `#2A3A35`             | divisórias na chamada                                                                      | —                                                       |
| `--call-foreground`                  | `#EEF4F2`             | texto na chamada                                                                           | 16,4:1                                                  |
| `--call-muted-foreground`            | `#C3D6D1`             | texto secundário na chamada                                                                | 10,6:1, APCA Lc 77                                      |
| `--avatar`                           | `#263631`             | círculo com a inicial no lugar do vídeo                                                    | —                                                       |
| `--video-overlay`                    | `#0E1715` a 82%       | etiqueta de nome sobre o vídeo ("Você", "Lyara")                                           | texto `--call-foreground` legível sobre qualquer imagem |
| `--video-control`                    | `#FFFFFF` a 94%       | alternadores sobre o vídeo da pré-chamada                                                  | texto `--foreground` 15:1                               |

Regras:

- Nenhum hex fora desta tabela no código. Cor nova entra primeiro aqui, com o motivo no registro de decisões.
- Tema escuro do sistema: fora do escopo da fase 1. A chamada já é escura por natureza e usa os tokens `--call-*`.

## 5. Tipografia

- **Família única, com versão mono:**
  - **Atkinson Hyperlegible Next** para título e texto;
  - **Atkinson Hyperlegible Mono** só para dados (o link da consulta, o cronômetro da chamada).
- **Por quê:** a família foi desenhada pelo Braille Institute para leitura por pessoas com baixa visão, e as letras parecidas (I, l, 1; O, 0) são diferenciadas. Num app de saúde que leva acessibilidade a sério, a escolha da fonte faz parte do argumento, não é enfeite. As duas versões têm a mesma origem, então o mono não destoa.
- **Alternativas avaliadas e descartadas:**
  - **Fontshare** (Satoshi, Switzer, General Sans): bonitas, mas a licença ITF FFL 2.0 proíbe redistribuir os arquivos e qualquer conversão ou subconjunto. Num repositório público, os arquivos da fonte ficariam baixáveis por qualquer pessoa, e não há pacote oficial no npm. Risco de licença sem ganho de legibilidade.
  - **Google Fonts por CDN:** envia o IP de quem acessa para o Google (LGPD). A mesma família vem do npm, sem CDN.
- **Servir pelo próprio site:** `@fontsource-variable/atkinson-hyperlegible-next` e `@fontsource-variable/atkinson-hyperlegible-mono` (OFL-1.1). São dependências novas, então precisam de aprovação.
- **Escala** (razão 1,25, base 16): 13 · 16 · 20 · 25 · 31 · título da home com `clamp(2rem, 1.3rem + 2.4vw, 3.05rem)` (32 a 49).
- **Pesos:** 400 (texto), 600 (navegação), 700 (títulos, botões, rótulos).
- **Título da home:** no máximo 3 linhas em 1440 px e 5 em 390 px; `line-height` 1,06; `letter-spacing` −0,02em. Títulos de seção: −0,01 a −0,015em.
- **Texto:** 16 px, `line-height` 1,55, medida máxima de 65 caracteres.
- **Quebra de linha:** títulos com `text-wrap: balance`; parágrafos, dicas e legendas com `text-wrap: pretty`.
- **Números:** cronômetro e duração com `font-variant-numeric: tabular-nums`. Duração dentro de frase fica na fonte de texto, não em mono.

## 6. Espaço e layout

- **Escala:** 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 · 96.
- **Largura do conteúdo:** máximo de 1200 px; margem lateral de 24 px (16 px abaixo de 480 px).
- **Composição por tela:**
  - **Início:** divisão 7/5 alinhada à esquerda; as seções variam de ritmo (abertura arejada, "Como testar" em linha, "Por dentro" sobre fundo branco com diagrama).
  - **Sala do médico:** vídeo grande à esquerda (1,4fr) e coluna de 320 px ou mais à direita, com a placa, o link e o andamento. No celular a placa vem primeiro.
  - **Paciente:** formulário 5/6 com a prévia "Assim o médico vai ver você". No celular, primeiro o título e o formulário, depois a prévia.
  - **Fim e estados:** coluna única centralizada, de propósito (V2).
- **Proximidade antes de caixa:** itens relacionados de 8 a 16 px, grupos de 32 a 48 px, seções de 64 a 96 px.

## 7. Componentes

- **Raio por papel:**
  - controles: 8 px;
  - superfícies (placa, avisos): 14 px;
  - vídeo: 16 px;
  - pílula (9999 px) só em botões sobre o vídeo, interruptores e o ponto de status;
  - raio interno = raio externo − padding.
- **Elevação:** nenhuma sombra no fluxo da página. Só menus, diálogos e toasts flutuam, com sombra baixa tingida de `--foreground`, nunca preto puro.
- **Botões:** uma linguagem só.
  - **Primário:** teal sólido, um por tela.
  - **Secundário:** contorno `--input`.
  - **Link de texto:** sublinhado sempre.
  - Altura mínima de 44 px (52 px no CTA da home).
  - Transição só de `background-color`, `border-color` e `color`, em 150 ms. **Nunca `transition: all`**: o `button.tsx` atual tem `transition-all` e precisa mudar.
  - Na placa "esperando", o primário vira branco com texto teal e o secundário vira contorno claro.
- **Placa de estado** (`ConsultationStatusPlate`): estado (texto com ponto), título grande, uma linha de contexto e as ações. `aria-live="polite"` na região. Troca de cor em 250 ms; com `prefers-reduced-motion`, instantâneo.
- **Andamento:** lista ordenada real (Consulta criada → Link pronto → Paciente na sala → Chamada). Só aqui há números, porque é uma sequência de verdade.
- **Alternadores de mídia:** botão com ícone e texto, `aria-pressed`.
  - Desligado = fundo `--destructive-muted`, texto e borda `--destructive`, ícone riscado. **Vermelho sólido é só para "Encerrar chamada"**: estado desligado não pode parecer a ação de desligar. No celular, os dois ficariam como círculos vermelhos iguais lado a lado.
  - Na chamada em telas abaixo de 480 px, só o ícone fica visível, e o rótulo continua acessível. "Encerrar chamada" fica mais largo (80 px) e afastado dos alternadores.
  - Seu microfone desligado também aparece no seu vídeo pequeno, com um selo e texto para leitor de tela.
- **Campo do link:** fonte mono, somente leitura. O botão "Copiar" é primário quando a sala está livre (é a ação da vez) e secundário quando há paciente esperando (a ação da vez é "Admitir").
  - Ao copiar, o botão vira "Copiado" com ✓ por 2 s **e** uma região `role="status"` anuncia "Link copiado." Trocar só o ícone (o padrão do `useCopyToClipboard` do coss ui) não é anunciado pelo leitor de tela.
- **Aviso de chegada do paciente:** interruptor "Tocar um aviso quando o paciente chegar", ligado por padrão, abaixo do link. Quando o paciente chega, o título da aba vira "(1) Lyara está esperando", para o médico perceber de outra janela.
- **Câmera antes da permissão (paciente):** antes de o navegador pedir a permissão, a tela explica o que vai acontecer ("O navegador vai perguntar... Escolha Permitir.") e o vídeo mostra onde a imagem vai aparecer. Só depois do clique em "Ligar câmera e microfone" o pedido aparece.
- **Permissão negada:** bloco âmbar com `role="alert"`, que diz a consequência ("Sem o microfone, o médico não consegue ouvir você.") e os passos para liberar em lista numerada, com "Tentar de novo". Nunca só "Erro de permissão".
- **Verificação de câmera e microfone:** três estados no topo: "Verificando..." com indicador de carregamento; "Tudo pronto"; ou o que falta ("Falta o microfone"), com a linha do problema marcada em âmbar e uma dica do que fazer. A prontidão aparece aos poucos, conforme cada item é confirmado.
- **Medidor do microfone:** 20 segmentos, `role="meter"` com valor. O nível é lido uma vez por quadro (`requestAnimationFrame` + `AnalyserNode`) e escrito no DOM por `ref`, sem `setState` a cada quadro (padrão do componente Voice Session do TUFFUI).
- **Ícones:** `lucide-react` (já no projeto), traço de 1,75, 20 px, sempre com texto ao lado ou `aria-label`. Ícone só em controle e status, nunca em título ou lista de recursos. Estado de aviso tem ícone próprio (✓ ok, triângulo aviso, cadeado bloqueado), como pede o padrão do gov.br: o estado nunca depende só da cor.
  - **Phosphor** (9 mil ícones, 6 pesos) e **Feather** foram comparados. Feather está sem versão nova desde 2024 e o Lucide é o fork mantido dele; Phosphor seria uma dependência nova sem ícone que falte no Lucide (`mic-off`, `video-off`, `phone-off`, `screen-share`, `lock` existem nos dois).
- **Kit:** shadcn/ui + Radix nas telas de uso. Card, Badge e Dialog só quando o conteúdo é mesmo um objeto separado.
  - **coss ui** (o antigo Origin UI, hoje do time do Cal.com) é feito sobre Base UI, não sobre Radix: não instalar. Serve como referência de API para `Meter` (rótulo + valor) e `Empty` (título, descrição, uma ação).
  - **TUFFUI** é um kit para produtos de agente de IA: usar o visual dele faria o app parecer um chat de IA. Só o padrão de leitura do nível de áudio foi aproveitado.

### Especificação dos componentes (formato getdesign.md)

```yaml
components:
  status-plate:
    radius: '{rounded.container}' # 14px
    padding: '{spacing.8}' # 32px; 24px abaixo de 480px
    tones:
      free:
        {
          background: '{colors.surface}',
          border: '{colors.line}',
          text: '{colors.ink}',
        }
      waiting:
        {
          background: '{colors.primary}',
          text: '#FFFFFF',
          state-label: '{colors.primary-muted}',
        }
      problem: { background: '{colors.warning}', text: '{colors.warning-ink}' }
    title: { size: '{type.xl}', weight: 700, tracking: -0.015em }
    live-region: polite
    tone-transition: 250ms, instantânea com prefers-reduced-motion
  button:
    radius: '{rounded.control}' # 8px
    min-height: 44px # 52px no CTA da home
    primary:
      {
        background: '{colors.primary}',
        text: '#FFFFFF',
        hover: '{colors.primary-hover}',
        per-screen: 1,
      }
    secondary:
      {
        background: '{colors.surface}',
        border: '{colors.input}',
        text: '{colors.ink}',
      }
    danger:
      {
        background: '{colors.destructive}',
        text: '#FFFFFF',
        use: 'Encerrar chamada',
      }
    transition: background-color, border-color, color 150ms
  media-toggle:
    radius: '{rounded.pill}'
    aria: aria-pressed
    on: { background: '{colors.video-control}', text: '{colors.ink}' }
    off:
      {
        background: '{colors.destructive-muted}',
        text: '{colors.destructive}',
        border: '{colors.destructive}',
      }
  link-field:
    font: '{fonts.mono}'
    copy-feedback: { label: Copiado, duration: 2s, announce: 'Link copiado.' }
  mic-meter:
    segments: 20
    role: meter
    lit: '{colors.primary}'
    unlit: '{colors.line}'
  video-tile:
    radius: '{rounded.media}' # 16px
    background: '{colors.call-surface}'
    name-tag:
      { background: '{colors.video-overlay}', text: '{colors.call-ink}' }
    no-video: inicial do nome em círculo "{colors.avatar}"
```

### Inventário de estados

Método do Kit de Design ("Como fazer um inventário de interface que ajude a decidir"): percorrer cada fluxo, provocar cada estado e registrar o que a pessoa vê e se consegue seguir. Cada diferença recebe um destino: **compartilhar** (vira componente), **preservar** (exceção com motivo) ou **corrigir**.

| Onde e em que estado               | O que a pessoa vê                                           | Consegue seguir?                   | Destino                                                 |
| ---------------------------------- | ----------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------- |
| Sala do médico, sala livre         | Placa neutra "Ninguém na sala de espera", "Copiar" primário | Sim: envia o link                  | Compartilhar (`status-plate`)                           |
| Sala do médico, paciente esperando | Placa teal "Lyara está esperando", "Admitir Lyara"          | Sim: admite ou recusa              | Compartilhar                                            |
| Sala do médico, sem servidor       | Placa âmbar e aviso no topo; "Admitir" volta com a conexão  | Sim: espera, sem perder o paciente | Compartilhar                                            |
| Paciente, sala de espera           | Placa teal "O médico já sabe que você chegou"               | Sim: espera                        | Compartilhar                                            |
| Paciente, entrada recusada         | Placa neutra e "Voltar para o início"                       | Sim                                | Compartilhar                                            |
| Paciente, antes da permissão       | Explicação e "Ligar câmera e microfone"                     | Sim                                | Corrigir no app atual (hoje o pedido aparece sem aviso) |
| Paciente, permissão negada         | Bloco âmbar com passos                                      | Sim, com "Tentar de novo"          | Corrigir no app atual                                   |
| Câmera e microfone, microfone mudo | Aviso âmbar no topo e na linha do microfone                 | Sim: troca o microfone             | Corrigir no app atual                                   |
| Chamada, reconectando              | Aviso âmbar sobre o vídeo, `role="status"`                  | Sim: espera                        | Preservar (fica sobre o vídeo, não no topo da página)   |
| Qualquer tela, servidor dormindo   | Botão ocupado, "Ligando o servidor..." e o tempo decorrido  | Sim                                | Compartilhar                                            |

## 8. Movimento

- Movimento explica mudança de estado: a placa troca de cor, o alternador liga e desliga. Nada entra na tela com animação de "aparecer".
- De 150 a 250 ms, `cubic-bezier(.22, 1, .36, 1)`, só `opacity`, `transform` e cor.
- O único loop permitido é o indicador "Ligando o servidor", que representa trabalho real. Com `prefers-reduced-motion`, ele fica parado e o texto avisa.
  - É o círculo girando comum (lei de Jakob: todo mundo reconhece). Os 120 indicadores do aMicro foram vistos; os "orgânicos" (respiração, batimento, onda) chamam atenção demais ou lembram clichê médico.
  - Abaixo do texto, o tempo decorrido ("15 s"), fora da região anunciada. Depois de 60 s, o texto anunciado muda para "Está demorando mais que o normal." com "Tentar de novo". **Nunca barra de progresso falsa**: o Laws of UX cita progresso artificial como técnica, mas num app de saúde a interface não finge.
- **Sem biblioteca de animação.** GSAP (licença própria, não MIT) e Motion seriam dependências para o que CSS já faz: troca de cor, opacidade e deslocamento curto. As seções do Motion In Design (paredes de fotos, rolagem capturada) são de vitrine de portfólio visual, o contrário de uma tela clínica.
- **Som de chegada do paciente:**
  - Opção recomendada: dois tons curtos gerados no navegador (Web Audio, `OscillatorNode`), cerca de 300 ms, volume baixo. Nenhum arquivo, nenhuma licença.
  - Alternativa: um som do Pixabay ("Short Soft Muted Notification Sound"). A licença permite usar sem crédito, mas proíbe distribuir o arquivo sem alteração; um MP3 num repositório público fica baixável por qualquer pessoa. Se for essa, o arquivo precisa ser editado (corte e fade) antes do commit.
  - Toca só uma vez por chegada, só com o interruptor ligado, e nunca substitui o aviso visual nem o anúncio `aria-live`.

## 9. Imagem e conteúdo

- **Imagem:**
  - sem foto, nem de banco nem gerada. O Imageory é uma galeria de imagens feitas por IA (o contrário do que o projeto quer parecer); as fotos de médico do Pixabay são o clichê que o catálogo antiwebslop condena;
  - no lugar do vídeo, a inicial do nome;
  - ilustração só em traço fino (1,5 px, `--muted-foreground`) com um ponto teal, nos estados finais e no diagrama "Por dentro";
  - ilustração decorativa com `aria-hidden="true"`; o diagrama tem `role="img"`, `<title>` e `<desc>`.
  - **Otimizar SVG com cuidado:** o SVGO com a configuração padrão (a mesma do SVGOMG) apaga os `id` do `<title>` e do `<desc>`, e o `aria-labelledby` do diagrama para de funcionar. Testado no diagrama: 2.240 → 1.596 bytes, mas sem os `id`. Usar `npx svgo@4.1.0 --config svgo.config.mjs` com `removeTitle`, `removeDesc`, `cleanupIds` e `removeViewBox` desligados (1.620 bytes, acessível). No SVGOMG, desligar "Clean up IDs", "Remove <title>", "Remove <desc>" e "Remove viewBox".
- **Imagem de compartilhamento:** `og-teleconsulta.png`, 1200×630, na fonte do site, com a placa "Lyara está esperando" (o elemento de assinatura). Vai em `apps/web/public/og.png` com `og:image`, `og:title`, `og:description` e `twitter:card=summary_large_image`.
- **Shaders** (OpenShaders): fora. Fundo animado por shader é o anti-padrão #4 do catálogo e pesa na GPU de quem já está com a câmera ligada; o site nem foi lançado (abre em janeiro de 2027).
- **Voz:** português direto, verbos no imperativo, frases curtas, primeira letra maiúscula só no início.
  - Erros dizem o que aconteceu e o que fazer: "Esta consulta não existe mais. Peça um novo link ao médico."
  - Estado vazio convida a agir: "Envie o link abaixo. Quando o paciente entrar, o nome dele aparece aqui."
- **Microcopy de clique** (uma linha sob a ação principal, que responde "o que acontece, quanto tempo, que compromisso"):
  - Início: "Sem cadastro. Você entra como médico e abre o link do paciente em outra aba ou no celular."
  - Paciente: "Você espera numa sala. A chamada começa quando o médico admitir você."
- **Dados fictícios:** sempre sinalizados no rodapé e no campo do nome.

## 10. Fazer / Não fazer

| Fazer                                                    | Não fazer                                 |
| -------------------------------------------------------- | ----------------------------------------- |
| Uma placa de estado forte por tela, o resto quieto       | Cartão com borda em volta de tudo         |
| "Admitir Lyara", "Copiar", "Entrar na sala de espera"    | "Começar", "Saiba mais", "Enviar"         |
| Diagrama real da arquitetura                             | Linha de números grandes ("0 · P2P · AA") |
| Número só em sequência real (andamento, "Como testar")   | 01 / 02 / 03 decorativo                   |
| Borda `--input` (3,9:1) em todo controle                 | Borda clara (1,4:1) em botão ou campo     |
| `transition` de propriedades nomeadas                    | `transition: all`                         |
| Mono só no link e no cronômetro                          | Mono em rótulos ou frases                 |
| Componente real como exemplo no Início                   | Maquete de tela feita de `div`            |
| Desligado = vermelho claro; "Encerrar" = vermelho sólido | Dois botões vermelhos iguais lado a lado  |
| Explicar antes de pedir a câmera                         | Pedido de permissão sem aviso             |
| Tempo decorrido real ao ligar o servidor                 | Barra de progresso inventada              |

### Checklist antes do merge de cada tela

Junta o checklist de acessibilidade do Nordhealth Design System, o padrão de mensagens do gov.br e as regras do CLAUDE.md:

- [ ] axe sem violações (E2E) e leitor virtual passando (`nx test web`).
- [ ] Um `h1` por tela, títulos em ordem, landmarks (`header`, `main`, `nav`), `lang="pt-BR"`, `title` único por rota.
- [ ] Tudo pelo teclado, sem armadilha de foco; `tabindex` só 0 ou -1; nenhum `autofocus`.
- [ ] Texto a 200% e zoom de 400% (reflow a 320 px) sem perda de conteúdo.
- [ ] Alto contraste do Windows (`forced-colors`): placa, alternadores e medidor continuam legíveis.
- [ ] `line-height` do texto ≥ 1,5.
- [ ] Rótulos de botão únicos na tela ("Admitir Lyara", não dois "Admitir").
- [ ] Aviso no topo da seção, em frase com ponto final, sem mover o foco ao carregar a página.
- [ ] Estado vazio: o título diz por que está vazio, a descrição diz como sair dele e há uma ação só.
- [ ] Estado nunca só pela cor: texto ou ícone junto.
- [ ] Nenhum hex fora da tabela de tokens.

## 11. Registro de decisões

- **2026-12-08 · Abandonar o visual gerado no Stitch.**
  - **Fonte:** auditoria com o catálogo antiwebslop.
  - **Falhas encontradas:** maquete de tela feita de `div` (#42), linha de números (#26), rótulos repetidos acima dos valores (#24), moldura listrada (#54), texto com ponto médio, mono em rótulos.
  - **Escopo:** todas as telas da fase 1.
- **2026-12-08 · Conceito "placa da porta" como elemento de assinatura.**
  - **Motivo:** o estado da sala é a informação que mais importa para os dois lados, e a cor dele carrega significado real.
- **2026-12-08 · Família Atkinson Hyperlegible (Next + Mono), servida pelo próprio site.**
  - **Motivo:** foi feita para legibilidade; evita o Google Fonts por CDN (LGPD).
  - **Depende de aprovação:** dois pacotes `@fontsource-variable`.
- **2026-12-08 · Borda de controle `#6F7F7B`.**
  - **Motivo:** WCAG 1.4.11 pede 3:1 para o contorno de controles; o neutro do shadcn dava 1,2:1.

- **2026-12-09 · Texto teal sempre em `#0A524C`; `#0F766E` só como preenchimento.**
  - **Fonte:** APCA do Pocket Design. O link em `#0F766E` sobre o fundo dava Lc 71, abaixo da meta de 75 para texto de 16 px.
- **2026-12-09 · Linha de contexto da placa "esperando" em branco.**
  - **Fonte:** APCA. `#D8F0EB` sobre teal dá Lc 69: serve para o rótulo em negrito, não para texto normal.
- **2026-12-09 · `--call-muted-foreground` de `#A9BBB6` para `#C3D6D1`.**
  - **Fonte:** APCA. Lc 61 subiu para 77 sobre as superfícies da chamada, mantendo a diferença para o texto principal (Lc 99).
- **2026-12-09 · Desligado em vermelho claro; vermelho sólido só em "Encerrar chamada".**
  - **Fonte:** revisão das telas a 390 px: microfone desligado e "Encerrar" viravam dois círculos vermelhos iguais.
- **2026-12-09 · Atkinson mantida; Fontshare descartada.**
  - **Fonte:** licença ITF FFL 2.0 (proíbe redistribuir e converter os arquivos; o repositório é público).
- **2026-12-09 · Estados de permissão, verificação e som de chegada.**
  - **Fonte:** 60fps (prévia antes de pedir permissão, prontidão revelada), inventário do Kit de Design, padrão de mensagens do gov.br.

## 12. Referências

- **Navegável:** [`docs/design/referencia.html`](design/referencia.html) (todas as telas e estados, com seletor).
- **Auditoria:**
  - [antiwebslop](https://antiwebslop.cesaroeduardo.com/): catálogo, craft, dials, QA visual;
  - [Vercel web-interface-guidelines](https://github.com/vercel-labs/web-interface-guidelines).
- **Produto e microcopy:** [Revenue-Centric Design](https://github.com/heliocosta-dev/revenue-centric-design):
  - "Never ship a blank dashboard" (estados vazios com uma ação);
  - "Click triggers" (linha sob o CTA);
  - "Peak-end rule" (fim de chamada claro);
  - progress effect (andamento).
- **Leis de UX:** [Laws of UX](https://lawsofux.com/):
  - Jakob (chamada no padrão que as pessoas já conhecem);
  - Fitts (ações grandes e perto do contexto);
  - Hick (uma ação principal);
  - Von Restorff (a placa);
  - Doherty ("ligando o servidor" com resposta imediata).
- **Taxonomia de tokens:** design systems brasileiros, especialmente [Freud DS (Zenklub)](https://zeroheight.com/2f57d070e/p/628e1e-documentacao-ds): marca, feedback, neutros, tipografia, raio e borda separados.
- **Galerias consultadas:** CollectUI (fluxos de dashboard, cadastro e configurações).

### Como cada recurso da lista foi usado

| Recurso                            | Uso                                                      | Resultado                                                                                             |
| ---------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Anti Web Slop                      | Auditoria, dials, contrato deste arquivo                 | Base do sistema                                                                                       |
| Revenue Centric Design             | Estado vazio, linha sob o CTA, fim de chamada            | Seções 7 e 9                                                                                          |
| Pocket Design MCP                  | Conversão OKLCH e APCA reimplementadas localmente        | 3 correções de cor                                                                                    |
| /grill-me                          | Perguntas de decisão ao dono do projeto                  | Rodada no fim da entrega                                                                              |
| /caveman                           | Lido; é um modo de escrita curta para o agente           | Sem efeito no visual                                                                                  |
| 60fps                              | Prévia antes da permissão, prontidão revelada            | Estados do paciente e da verificação                                                                  |
| Inspora, UI Land, Portfolios.here  | Sem telas de saúde abertas; UI Land quase todo com login | Tipos de tela permission e empty-state                                                                |
| getdesign.md                       | Formato YAML de componentes                              | Especificação na seção 7                                                                              |
| components.design                  | Domínio fora do ar                                       | Não usado                                                                                             |
| Design Systems Brasileiros, gov.br | Taxonomia de tokens; ícone por estado em mensagens       | Seções 4 e 7                                                                                          |
| Design Systems Directory           | Nordhealth (saúde)                                       | Checklist e regras de aviso e vazio                                                                   |
| shadcn/ui                          | Kit em uso                                               | Mantido                                                                                               |
| Origin UI (coss ui)                | Meter, Empty, useCopyToClipboard                         | Referência de API; anúncio da cópia acrescentado                                                      |
| aMicro Loaders                     | 120 indicadores avaliados                                | Círculo comum mantido                                                                                 |
| TUFFUI                             | Voice Session                                            | Leitura do nível de áudio por quadro                                                                  |
| Phosphor, Feather                  | Comparados com Lucide                                    | Lucide mantido                                                                                        |
| Google Fonts, Fontshare            | Licenças lidas                                           | Atkinson via npm                                                                                      |
| Motion In Design, GSAP, D3 Motion  | Avaliados                                                | Sem biblioteca; D3 Motion serve para gravar um vídeo curto de demonstração para o README, fora do app |
| Imageory, Pixabay (fotos)          | Avaliados                                                | Nenhuma foto                                                                                          |
| Pixabay Sound Effects              | Sons e licença lidos                                     | Alternativa ao som gerado                                                                             |
| SVGOMG                             | Teste com o diagrama                                     | Configuração segura do SVGO                                                                           |
| OpenShaders                        | Ainda não lançado; shader é anti-padrão #4               | Não usado                                                                                             |
| Kit de Design                      | Inventário de interface                                  | Tabela de estados na seção 7                                                                          |
| Laws of UX                         | Doherty, Goal-gradient, Jakob, Fitts, Hick, Von Restorff | Seções 7 e 8                                                                                          |
| Livros.design                      | Curadoria de leitura (tipografia, acessibilidade)        | Sem efeito direto nas telas                                                                           |
