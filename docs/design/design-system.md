# Design system — Teleconsulta

Fonte visual: telas geradas no Google Stitch e revisadas (contraste, teclado, reflow 320 px, axe). As telas de referência estão em `docs/design/stitch/`. **Elas são referência visual, não código para copiar:** usam Tailwind 3 por CDN, Google Fonts e Material Symbols, e nada disso entra no projeto.

## Princípios

- Calmo, clínico e acolhedor. Muito espaço em branco, bordas sutis em vez de sombras pesadas.
- Mostrar o produto em vez de falar dele. Sem fotos de pessoas, sem degradês, sem brilho.
- Ritmo variado entre seções (faixas de fundo, divisórias, blocos coloridos). Cartões com borda só onde agrupam conteúdo de verdade (ex.: "Como funciona"), não como padrão para tudo.

## Cores (Tailwind 4 `@theme` + variáveis do shadcn/ui)

Todos os pares de texto foram medidos e passam WCAG AA.

| Papel (shadcn/ui)          | Valor     | Uso                                                         |
| -------------------------- | --------- | ----------------------------------------------------------- |
| `--background`             | `#F8FAF9` | Fundo da página                                             |
| `--foreground`             | `#1E293B` | Texto principal (13,96:1 sobre o fundo)                     |
| `--card`                   | `#FFFFFF` | Superfícies (cartões, campos)                               |
| `--card-foreground`        | `#1E293B` |                                                             |
| `--primary`                | `#0F766E` | Ações principais, estado ativo (5,47:1 sobre branco)        |
| `--primary-foreground`     | `#FFFFFF` |                                                             |
| `--primary-hover`          | `#00504A` | Hover do botão principal                                    |
| `--secondary` / `--accent` | `#E8F3F0` | Fundos suaves em teal, selos                                |
| `--secondary-foreground`   | `#003733` |                                                             |
| `--muted`                  | `#D9E5E2` |                                                             |
| `--muted-foreground`       | `#3E4947` | Texto secundário (9,34:1 sobre branco)                      |
| `--destructive`            | `#B91C1C` | Recusar, Encerrar chamada (6,47:1 sobre branco)             |
| `--destructive-foreground` | `#FFFFFF` |                                                             |
| `--border`                 | `#BDC9C6` | **Só** cartões e divisórias (1,7:1: decorativo)             |
| `--input`                  | `#889391` | **Borda de todo controle interativo** (3,17:1, WCAG 1.4.11) |
| `--ring`                   | `#0F766E` | Anel de foco: 2 px, offset 2 px                             |

Extras do projeto:

| Token                     | Valor     | Uso                                               |
| ------------------------- | --------- | ------------------------------------------------- |
| `--hero-surface`          | `#F5F6F2` | Faixa da abertura da home (off-white mais quente) |
| `--call-background`       | `#0B1215` | Fundo da tela de chamada                          |
| `--call-surface`          | `#162026` | Barra de controles da chamada                     |
| `--call-border`           | `#2B3A42` |                                                   |
| `--video-surface`         | `#111C2D` | Área de vídeo sem imagem                          |
| `--warning-container`     | `#FEF3C7` | Faixa "Conexão perdida, tentando reconectar…"     |
| `--warning-foreground`    | `#78350F` | Texto da faixa de aviso (8,15:1)                  |
| `--destructive-container` | `#FFEDEA` |                                                   |

## Tipografia

- **Uma família só: Atkinson Hyperlegible Next**, servida pelo próprio site (nada de Google Fonts por CDN: o IP do visitante iria ao Google, e num app de saúde isso pesa na LGPD). Ela foi criada para leitura por pessoas com baixa visão.
- Monoespaçada (rótulos técnicos, link da consulta, cronômetro): a pilha do sistema (`ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`), sem fonte extra.
- Números do cronômetro e da duração com `font-variant-numeric: tabular-nums`.

| Estilo      | Tamanho / altura         | Peso |
| ----------- | ------------------------ | ---- |
| display     | 40/48 (28/34 no celular) | 700  |
| headline-lg | 28/36                    | 700  |
| headline-md | 22/28                    | 600  |
| title       | 16/24                    | 600  |
| body-lg     | 18/28                    | 400  |
| body        | 16/24                    | 400  |
| body-sm     | 14/20                    | 400  |
| label       | 14/20                    | 500  |
| label-sm    | 12/16                    | 500  |

## Forma, espaço e movimento

- Raio: 8 px padrão; 12 px em blocos grandes; pílula só em selos e no medidor de áudio.
- Espaçamento em múltiplos de 4 px (4, 8, 16, 24, 32, 48).
- Transições de 150 ms ease-out em hover, foco e alternância. Respeitar `prefers-reduced-motion`.
- Alvos de toque com pelo menos 44 px de altura.

## Ícones

`lucide-react` (já está no projeto), traço de 1,5 a 2 px, sempre acompanhado de texto visível ou `aria-label`. Nada de Material Symbols.

## Home (referência: `docs/design/stitch/inicio.html`)

1. **Cabeçalho:** "Teleconsulta"; links "Como funciona", "Tecnologia", "GitHub"; botão "Entrar como médico".
2. **Abertura** em `--hero-surface`: à esquerda o título "Teleconsulta por vídeo, do link à chamada em segundos", o texto, o botão "Iniciar consulta de demonstração", o link "Testar câmera e microfone" e a dica. À direita, a prévia da chamada dentro de uma moldura com listras diagonais em teal claro.
   - **A prévia é decorativa:** um único `role="img"` com `aria-label="Prévia da tela de chamada: paciente na sala de espera e controles de microfone, câmera e encerrar"`, e nada dentro dela focável ou lido como botão.
3. **Como funciona:** 3 blocos ("Passo 1, 2, 3" em monoespaçada; "Crie a consulta", "Envie o link", "Admita e converse") com ilustrações em traço fino e pontos em teal.
   - As ilustrações são SVG dentro do componente, com `aria-hidden="true"`.
4. **Por dentro:** 4 blocos coloridos sem borda (2×2 no celular), com rótulo monoespaçado, valor grande e legenda. Textos revisados para ficarem tecnicamente exatos:
   - `WEBRTC` · **0** · "SDKs de vídeo: WebRTC nativo"
   - `PRIVACIDADE` · **P2P** · "Nosso servidor não recebe áudio nem vídeo; a mídia vai cifrada entre os navegadores"
   - `ACESSIBILIDADE` · **AA** · "Contraste WCAG, teclado e leitor de tela"
   - `INFRAESTRUTURA` · **R$ 0** · "Infraestrutura gratuita"
   - (Com TURN, a mídia passa por um retransmissor, mas continua cifrada ponta a ponta. Por isso a legenda fala do _nosso_ servidor.)
5. **Privacidade:** "Use apenas dados fictícios. Nada é gravado."
6. **Rodapé:** "Projeto de portfólio de Natannael Icaro", "Código no GitHub" e a stack: React · TypeScript · Tailwind CSS · XState · WebRTC · Socket.IO · Fastify · Playwright.

## Outras telas (referência: `docs/design/stitch/`)

- Médico, paciente, testar câmera e microfone, aguardando, entrada recusada, consulta não encontrada, acordando o servidor, chamada (desktop e celular), chamada encerrada.
- Estados vazios e finais seguem o mesmo estilo de ilustração em traço do "Como funciona": ilustração pequena, título curto, uma linha de orientação, um botão.

## Regras de acessibilidade (obrigatórias)

- Toda tela tem um `h1`.
- Bordas de controles interativos com `--input`, nunca com `--border`.
- Botões alternáveis com `aria-pressed`; anúncios importantes por `aria-live` (CLAUDE.md).
- Nada de rolagem horizontal em 320 px; teste axe em cada tela nova.
