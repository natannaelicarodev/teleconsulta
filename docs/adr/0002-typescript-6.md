# 2. TypeScript 6.0, não 7

- Status: aceito
- Data: 2026-12-07

## Contexto

A versão mais recente do TypeScript é a 7.0.2, o compilador nativo. Mas o Nx 24.1.1 pede `typescript ^5.8.0 || ^6.0.0` e o typescript-eslint 8.74.0 pede `>=4.8.4 <6.1.0`. Instalar a 7 quebraria os peer dependencies das duas ferramentas centrais do workspace.

## Decisão

Usar TypeScript **6.0.3**, a versão estável mais recente que o Nx e o typescript-eslint suportam. A versão é fixada exata no `package.json`.

## Consequências

- Peer dependencies consistentes, sem overrides.
- Ficamos sem os ganhos de velocidade do compilador nativo. Neste tamanho de projeto, isso não pesa.
- Gatilho de revisão: atualizar para o TS 7 quando o Nx e o typescript-eslint declararem suporte (`nx migrate` ajuda).
