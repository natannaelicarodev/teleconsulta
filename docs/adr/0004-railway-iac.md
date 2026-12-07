# 4. Infraestrutura do Railway como código (IaC)

- Status: aceito
- Data: 2026-12-07

## Contexto

O Railway descontinuou o Config as Code (`railway.json`). Serviços novos não podem usar esse arquivo, e os serviços antigos deixam de lê-lo em 2027-01-01. O substituto é o Infrastructure as Code (IaC): um arquivo TypeScript (`.railway/railway.ts`) que a CLI do Railway avalia com `railway config plan` e aplica com `railway config apply`. O Railway não lê esse arquivo durante o deploy.

## Decisão

- Definir o serviço `signaling` em `.railway/railway.ts`, com o pacote `railway` (SDK oficial) como devDependency de versão exata.
- No arquivo: origem GitHub, branch `main`, Wait for CI (`checkSuites`), comando de build, watch paths, comando de start, healthcheck e `NX_DAEMON=false`.
- Aplicar à mão, da máquina do mantenedor. Por enquanto não há job de CI nem `RAILWAY_TOKEN` no GitHub.
- `.railway/` é um projeto Nx (`infra-railway`), então o `railway.ts` passa por lint, typecheck e format:check como o resto do código.
- Não criar `railway.json`.

## Consequências

- A configuração do servidor fica versionada e revisável em PR. `railway config plan` sem diferenças mostra que o painel está sincronizado.
- O `apply` manual pode ser esquecido. Mudanças em `.railway/railway.ts` exigem rodar `plan` e `apply` depois do merge.
- O domínio público e a permissão do GitHub App continuam no painel.
- Gatilho de revisão: na Etapa 5, automatizar `railway config plan` em todo PR e `railway config apply` no merge para a `main`.
