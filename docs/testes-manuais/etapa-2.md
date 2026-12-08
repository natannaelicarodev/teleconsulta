# Testes da Etapa 2: sinalização e sala de espera

Este checklist junta os testes automáticos que cobrem cada cenário e os testes manuais que eles não alcançam: duas abas reais, o servidor do Railway dormindo, Wi-Fi caindo de verdade e o NVDA.

**Onde testar à mão:** o preview do PR ou https://teleconsulta-8cv.pages.dev (o preview e a produção usam o mesmo servidor do Railway).

**Resultado:** ✅ ok · ❌ falhou (com nota) · ⏭ não testado (com motivo)

**Camadas automáticas (em todo PR):**

- **Unidade e componente (Vitest):** `libs/web/call-machine` (cliente de sinalização e máquina da sala de espera), `apps/signaling` (servidor real em porta 0 com `socket.io-client`) e `apps/web` (telas com cliente de sinalização falso, relógio falso para "Acordando o servidor").
- **Leitor virtual:** `apps/web/src/routes/lobby.screen-reader.spec.tsx`, anúncios do médico e do paciente (ADR 0008).
- **E2E (Playwright):** `apps/web-e2e/src/lobby.spec.ts` no Chromium e `lobby-firefox.spec.ts` no Firefox, médico e paciente em dois contextos contra o servidor de sinalização local; axe em cada tela nova; reflow a 320 px em `reflow.spec.ts`.

## A. Testes manuais

| #   | O que fazer                                                                                                                                | Resultado esperado                                                                                                                                                                                                                | Resultado |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| A1  | Chrome, duas abas reais: "Entrar como médico" numa; "Abrir como paciente em nova aba"; digitar um nome e "Entrar na sala de espera"        | O médico vê o nome e "Admitir"/"Recusar"; "Admitir" leva os dois a "Conectando…"                                                                                                                                                  | ⏭         |
| A2  | Repetir A1, mas "Recusar"                                                                                                                  | O paciente vê "Entrada recusada", com o foco no título; o médico volta a "Nenhum paciente na sala de espera ainda."                                                                                                               | ⏭         |
| A3  | Com o paciente na sala de espera, fechar a aba do paciente                                                                                 | O médico vê "Nenhum paciente na sala de espera ainda."                                                                                                                                                                            | ⏭         |
| A4  | Produção com o Railway dormindo (depois de uns 10 minutos sem uso): abrir a home e "Entrar como médico"                                    | Depois de 2 s aparece "Acordando o servidor, isso pode levar alguns segundos…" e a página do médico abre sozinha quando o servidor responde                                                                                       | ⏭         |
| A5  | Com o paciente na sala de espera, F5 na aba do médico                                                                                      | O nome do paciente reaparece e "Admitir" funciona                                                                                                                                                                                 | ⏭         |
| A6  | Com o paciente na sala de espera, desligar o Wi-Fi do computador do paciente por uns 10 s, trocar de aba e voltar, e ligar o Wi-Fi de novo | Aparece "Conexão perdida, tentando reconectar…"; ao voltar, "Aguardando o médico admitir você", sem o aviso de consulta cheia nem "Não foi possível falar com o servidor"                                                         | ⏭         |
| A7  | Fechar a aba do paciente e reabrir o link em menos de 1 minuto, numa aba nova                                                              | Aparece "Esta consulta já tem um paciente conectado. Se era você, tente de novo em cerca de 1 minuto." e o botão "Tentar de novo"; depois de 1 minuto, "Tentar de novo" entra na sala de espera                                   | ⏭         |
| A8  | Abrir `/medico/<id>` numa aba nova (sem a chave)                                                                                           | "Consulta indisponível nesta aba", sem conectar                                                                                                                                                                                   | ⏭         |
| A9  | Teclado apenas (Tab, Enter, Espaço) em A1 e A2                                                                                             | Todos os controles alcançáveis e com rótulo; foco visível; depois de "Entrar na sala de espera", "Admitir", "Recusar" e de um "consulta cheia", o próximo Tab segue de onde a tela mudou (o foco não volta para o topo da página) | ⏭         |

## B. NVDA real

Os roteiros automáticos do NVDA (`screen-reader.yml`) cobrem só a pré-chamada. Os anúncios da sala de espera vêm de uma ação da outra pessoa, e o Guidepup só grava a fala durante um comando dele mesmo (mais 1 s), então um roteiro automático não pegaria esses avisos de forma confiável. Eles ficam cobertos pelo leitor virtual em todo PR e por este teste manual, com o NVDA numa máquina que não seja a de desenvolvimento (CLAUDE.md):

| #   | O que fazer                    | Anúncio esperado                                                               | Resultado |
| --- | ------------------------------ | ------------------------------------------------------------------------------ | --------- |
| B1  | Médico com a página aberta, A1 | "Paciente {nome} entrou na sala de espera", depois "Paciente admitido"         | ⏭         |
| B2  | Paciente, A1                   | "Você está na sala de espera", depois "O médico admitiu você"                  | ⏭         |
| B3  | Paciente, A2                   | "O médico recusou a entrada" e a leitura começa pelo título "Entrada recusada" | ⏭         |
| B4  | Paciente ou médico, A6         | "Conexão perdida, tentando reconectar"                                         | ⏭         |

## C. Cobertura automática por cenário

| Cenário                                  | Onde                                                                                                      |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Fluxo completo (link → espera → admitir) | E2E Chromium e Firefox; `ConsultationPage.spec.tsx`; `DoctorPage.spec.tsx`; `lobby-gateway.spec.ts`       |
| Recusar                                  | E2E Chromium (com axe); componente; servidor                                                              |
| Consulta inexistente                     | E2E Chromium (com axe); componente                                                                        |
| Paciente sai durante a espera            | E2E Chromium; leitor virtual; servidor                                                                    |
| Conexão perdida e volta sem `room-full`  | E2E Chromium (10 execuções seguidas no PR 4); componente; reconexão do cliente em `signaling-client.spec` |
| F5 do médico                             | E2E Chromium; servidor                                                                                    |
| "Acordando o servidor"                   | E2E Chromium (`/health` atrasado); componente e hook com relógio falso                                    |
| Reserva de 60 s (`room-full`)            | `consultation-store.spec.ts` com relógio falso; componente                                                |
| Anúncios `aria-live`                     | Leitor virtual; E2E confere o texto da região                                                             |
| Reflow a 320 px                          | E2E Chromium e Firefox                                                                                    |
