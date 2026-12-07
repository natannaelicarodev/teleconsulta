# 5. Deploy do Pages com `npx wrangler`, sem a wrangler-action

- Status: aceito
- Data: 2026-12-07

## Contexto

O deploy do front usava `cloudflare/wrangler-action@v4`. O log mostrava "Your working directory is a git repo and has uncommitted changes". Reproduzi num clone limpo: `npm ci` e `nx build web` deixam a árvore limpa. Quem suja é a action: como o wrangler não está nas dependências, ela roda `npm i wrangler@<versão>` na raiz do repositório. Isso põe o `wrangler` em `package.json` e altera o `package-lock.json` (+1354/−229 linhas). O deploy saía de uma árvore diferente do commit testado.

Alternativas:

- **Wrangler como devDependency:** a action deixaria de instalar, mas todo `npm ci` passaria a baixar cerca de 140 MB a mais (`workerd`, `miniflare`), inclusive no build do Railway, que não usa o wrangler.
- **Action num diretório separado:** mais configuração e mais frágil.

## Decisão

- Rodar `npx --yes wrangler@4.171.1 pages deploy` direto no job `deploy-web`, com a versão fixada no workflow. O npx instala no cache do npm, fora do repositório.
- Passar `--branch`, `--commit-hash` (em PR, o head do PR) e `--commit-message`. Os valores vêm por variáveis de ambiente, nunca interpolados no script.
- Falhar o job se `git status --porcelain` não estiver vazio, antes e depois do deploy.
- Ler a saída estruturada do wrangler (`WRANGLER_OUTPUT_FILE_DIRECTORY`, fora do repositório) e escrever a URL do deploy no summary do job.

## Consequências

- O deploy sai exatamente do commit testado, e o `npm ci` continua enxuto em todo lugar.
- Perdemos o GitHub Deployment que a action criava com `gitHubToken`. A compensação é o link no summary do job. O workflow ficou só com `contents: read`, porque `deployments: write` não é mais necessário.
- A versão do wrangler fica no `ci.yml` (`WRANGLER_VERSION`), fora do lockfile. Atualize à mão; confira com `npm view wrangler version`.
