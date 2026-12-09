# TURN da Metered

O servidor de sinalização entrega às chamadas uma credencial TURN da Metered, compartilhada e trocada antes de vencer ([ADR 0011](../adr/0011-credenciais-turn.md)). Para isso, ele precisa do nome do app e da Secret Key da Metered em duas variáveis do Railway. A Secret Key é segredo: nunca vai para o repositório, para o front, para um log ou para uma conversa.

## 1. Conta na Metered

1. Crie a conta em `https://www.metered.ca` e escolha o plano **"Global 500 MB Plan — no card required"**. O plano de 20 GB pede cartão.
2. **Se algum passo pedir cartão, pare.** Plano B: só STUN ([ADR 0011](../adr/0011-credenciais-turn.md)).
3. Na página **TURN Server**, confira o plano ("TURN TRIAL GLOBAL 500MB") e a cota ("Quota Usage … / 0.5GB"). Acima da cota, o TURN para até o mês seguinte, sem cobrança.
4. Em **Developers** está a **Secret Key**. O nome do app é o subdomínio de `<app>.metered.live`, que aparece nas URLs de exemplo da API no painel. Não copie esses valores para nenhum lugar além do Railway.

## 2. Guardar no Railway

No painel do Railway, serviço `signaling` → **Variables**, crie:

| Variável             | Valor                                                |
| -------------------- | ---------------------------------------------------- |
| `METERED_APP_NAME`   | o nome do app (só o subdomínio, sem `.metered.live`) |
| `METERED_SECRET_KEY` | a Secret Key                                         |

O `.railway/railway.ts` marca as duas com `preserve()`: o `railway config apply` mantém o valor do painel, e o `plan` não o mostra.

## 3. Aplicar antes do merge

Com as variáveis criadas e a branch do PR que trouxe o TURN (ou outra que mude o `railway.ts`) na máquina, rode na raiz:

```bash
railway config plan
railway config apply
```

Rode o `plan` e o `apply` desta branch **antes do merge**. O deploy da `main` é automático, e em produção o servidor se recusa a subir sem as duas variáveis (`METERED_APP_NAME and METERED_SECRET_KEY are required in production.`).

O `plan` deve mostrar só as duas variáveis, como preservadas.

Cuidados nesse intervalo (variáveis já criadas, PR ainda não mergeado):

- Criar variáveis no painel pode fazer o Railway reimplantar a versão atual da `main`. É inofensivo: essa versão ignora as duas variáveis.
- Não rode `railway config apply` a partir da `main`: o `railway.ts` dela não tem as duas variáveis, e o `apply` proporia removê-las. Se o `plan` mostrar remoção de `METERED_*`, não aplique.

## Conferir

1. Depois do deploy, confira que `/health` responde e que `GET /ice-servers` sem credencial devolve 401.
2. Numa chamada real, abra `chrome://webrtc-internals`: a lista `iceServers` traz as URLs da Metered.
3. Com `?ice=relay` na URL (a partir do PR 5 da Etapa 3), a chamada só conecta se o TURN funcionar. Lembre que a credencial recém-criada leva até 2 min para funcionar: crie a consulta e espere um pouco antes de admitir o paciente.
4. Acompanhe a cota de 500 MB na página **TURN Server** da Metered.

Logs do servidor (só com o motivo):

- `turn-credentials-failed`: o pedido recebeu só STUN. O motivo é `timeout`, `network`, `http-status`, `invalid-response`, `no-turn-urls`, `creation-limit` ou `unexpected`. `http-status` costuma ser chave errada ou cota esgotada.
- `turn-credential-warming`: a credencial entregue tem menos de 2 min.
- `turn-credential-warmup-failed`, `turn-credential-refresh-failed`, `turn-credential-list-failed`, `turn-credential-delete-failed`: falhas no aquecimento, na rotação, na lista ou ao apagar.

## Trocar a chave

1. Gere uma Secret Key nova no painel da Metered.
2. Troque o valor no Railway (o serviço reinicia).

As credenciais já criadas continuam valendo até vencer (até 4 h).
