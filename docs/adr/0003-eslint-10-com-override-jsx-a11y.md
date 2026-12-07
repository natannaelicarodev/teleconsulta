# 3. ESLint 10 com override para jsx-a11y e eslint-plugin-react

- Status: aceito
- Data: 2026-12-07

## Contexto

O ESLint 9 está em fim de vida desde 06/08/2026, e o workspace usa o ESLint 10. Mas `eslint-plugin-jsx-a11y` (6.10.2) e `eslint-plugin-react` (7.37.5), ambos na versão mais recente, ainda declaram peer `eslint ^9`. Por isso o Nx 24 desliga os dois quando detecta ESLint 10 e deixa só o `eslint-plugin-react-hooks` (7.1.1), que já suporta o 10. Sem nenhum ajuste, o `npm ci` falha com `ERESOLVE`.

Acessibilidade é requisito do projeto. Não dá para ficar sem jsx-a11y.

## Decisão

- Manter o ESLint 10.
- Liberar o peer só desses dois plugins, sem `--legacy-peer-deps` e sem override global:
  ```json
  "overrides": {
    "eslint-plugin-jsx-a11y": { "eslint": "$eslint" },
    "eslint-plugin-react": { "eslint": "$eslint" }
  }
  ```
- Ligar à mão em `apps/web/eslint.config.mjs`: `jsx-a11y` recommended, `react` recommended + `jsx-runtime`, e `react-hooks/rules-of-hooks` e `react-hooks/exhaustive-deps` como `error`.
- Colocar `settings.react.version` explícito. Com `'detect'`, o eslint-plugin-react chama `context.getFilename()`, que não existe mais no ESLint 10, e quebra. O teste de regressão descobriu isso.
- Teste de regressão: `apps/web/eslint-fixtures/a11y-violations.tsx` tem violações conhecidas, e o target `web:lint-rules` (`verify-rules.mjs`) falha se alguma regra esperada não disparar. O `web:lint` depende dele, então o CI roda o teste sempre que o lint do web roda.

## Consequências

- As regras de acessibilidade e de hooks valem no ESLint 10, e uma atualização que quebre um plugin aparece no CI.
- É uma combinação sem suporte oficial. No eslint-plugin-react, duas regras fora do `recommended` (`forward-ref-uses-ref` e `jsx-filename-extension`) ainda chamam APIs removidas. Não as ative.
- Gatilho de revisão: remover cada override quando o plugin correspondente declarar suporte ao ESLint 10. Depois volte a usar a config do Nx, se ela passar a incluir esses plugins.
