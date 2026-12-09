# TURN da Cloudflare (Realtime TURN)

O servidor de sinalização gera credenciais TURN de 2 h para cada chamada ([ADR 0011](../adr/0011-credenciais-turn.md)). Para isso, ele precisa de uma chave TURN da Cloudflare em duas variáveis do Railway. Os valores são segredos: nunca vão para o repositório, para o front ou para um log.

## 1. Criar a chave TURN

1. Entre no painel da Cloudflare e abra **Realtime → TURN Server** (`https://dash.cloudflare.com/?to=/:account/realtime/turn`).
2. Crie uma chave TURN (por exemplo, `teleconsulta-producao`).
3. Guarde o **Key ID** e o **API token**. O token só aparece nessa tela; se perder, crie outra chave.
4. Confirme que nenhum passo pediu cartão de crédito. Se pedir, pare: o projeto não usa serviços que pedem cartão.

Franquia: 1.000 GB por mês gratuitos (compartilhados com o SFU), US$ 0,05 por GB acima disso.

## 2. Guardar no Railway

No painel do Railway, serviço `signaling` → **Variables**, crie:

| Variável                    | Valor       |
| --------------------------- | ----------- |
| `CLOUDFLARE_TURN_KEY_ID`    | o Key ID    |
| `CLOUDFLARE_TURN_API_TOKEN` | o API token |

O `.railway/railway.ts` marca as duas com `preserve()`: o `railway config apply` mantém o valor do painel e o `plan` não o mostra.

## 3. Aplicar antes do merge

Com as variáveis criadas e a branch do PR que trouxe o TURN (ou outra que mude o `railway.ts`) na máquina, na raiz:

```bash
railway config plan
railway config apply
```

Rode o `plan`/`apply` desta branch **antes do merge**: o deploy da `main` é automático, e em produção o servidor se recusa a subir sem as duas variáveis (`CLOUDFLARE_TURN_KEY_ID and CLOUDFLARE_TURN_API_TOKEN are required in production.`).

O `plan` deve mostrar só as duas variáveis, como preservadas.

Cuidados nesse intervalo (variáveis já criadas, PR ainda não mergeado):

- Criar variáveis no painel pode fazer o Railway reimplantar a versão atual da `main`. É inofensivo: ela ainda ignora as duas variáveis.
- Não rode `railway config apply` a partir da `main`: o `railway.ts` dela ainda não tem as duas variáveis, e o `apply` proporia removê-las. Se o `plan` mostrar remoção de `CLOUDFLARE_TURN_*`, não aplique.

## Conferir

Depois do deploy, numa chamada real, abra `chrome://webrtc-internals`: a lista `iceServers` traz `turn.cloudflare.com`. Com `?ice=relay` na URL (a partir do PR 5 da Etapa 3), a chamada só conecta se o TURN funcionar.

Se a Cloudflare falhar, o servidor responde só com STUN e registra `turn-credentials-failed` com o motivo (`timeout`, `network`, `http-status`, `invalid-response` ou `no-turn-urls`). `http-status` costuma ser chave apagada ou token errado.

## Trocar a chave

Crie a chave nova, troque os dois valores no Railway (o serviço reinicia) e apague a antiga na Cloudflare. As credenciais já entregues continuam válidas até o fim das 2 h.
