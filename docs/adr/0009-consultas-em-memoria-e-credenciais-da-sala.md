# 9. Consultas em memória, chave do médico e token do paciente

- Status: aceito
- Data: 2026-12-07
- Plano detalhado: [plano da Etapa 2](../plano-etapa-2.md)

## Contexto

Na Etapa 2, o servidor de sinalização passa a guardar consultas e a controlar a sala de espera. A fase 1 não tem banco de dados nem login real: o "login" é um botão de demonstração. Três problemas aparecem:

- **Onde guardar as consultas.** Um banco seria uma conta nova e mais infraestrutura, para dados que só existem durante uma consulta de demonstração.
- **Quem é o médico.** O protocolo do plano só tinha `consultationId`, `role` e `displayName` no `consultation:join`. Quem tivesse o link do paciente podia entrar como médico e se admitir sozinho.
- **Reconexão.** O Socket.IO cria um socket novo a cada reconexão e não devolve as salas, e o servidor só percebe que o socket antigo morreu depois do ping timeout (cerca de 45 s). Sem uma regra, um F5 do médico ou uma queda de rede do paciente daria "sala cheia", ou o paciente admitido perderia o lugar.

## Decisão

- **Consultas em memória**, num `Map` do processo, com relógio injetável para testes:
  - consulta que nunca recebeu ninguém expira em 15 min; consulta usada expira 2 h depois que o último participante sai;
  - limite de 500 consultas: no limite, a consulta ociosa mais antiga é descartada; só com as 500 ocupadas o `POST /consultations` responde 503.
- **Chave do médico (`doctorKey`).** O `POST /consultations` devolve 32 bytes aleatórios em base64url. O front guarda a chave no `sessionStorage`, nunca na URL, e a envia no `consultation:join` do médico. O servidor compara o SHA-256 das duas chaves com `timingSafeEqual`, então uma chave de outro tamanho não lança erro nem vaza tempo.
- **Token do paciente (`participantToken`).** O ack do primeiro `consultation:join` do paciente devolve um token, também guardado no `sessionStorage`.
- **Retorno à sala:**
  - o cliente reemite `consultation:join` a cada `connect`;
  - o médico com a chave substitui o socket antigo do papel, sem prazo;
  - o paciente com o token substitui o socket antigo e retoma `waiting` ou `admitted`;
  - substituir um socket não emite `peer:left`;
  - o ack de sucesso do join diz em que ponto a sala está: o paciente recebe o token e o `status` (`waiting` ou `admitted`); o médico recebe `patient`, que é `null` ou `{ name, status }`. Assim o médico que entra depois ou recarrega a página sabe se há paciente esperando ou já admitido;
  - se o paciente que volta estava esperando, o médico recebe `lobby:patient-waiting` de novo; se já estava admitido, recebe `lobby:patient-returned`.
- **Reserva de 60 s do paciente** (decisão do Natannael). Quando o socket do paciente cai sem substituto, o outro lado recebe `peer:left` na hora, e o lugar fica reservado ao token por 60 s. Nesse prazo, outro paciente recebe `room-full`. Passado o prazo, o lugar fica livre e o token antigo deixa de valer. Sem prazo, quem fecha a aba (e perde o `sessionStorage`) travaria a consulta.
- **Recusa pelo token.** O paciente recusado que volta com o mesmo token recebe `forbidden` enquanto a consulta existir. Quem chega sem token entra como paciente novo, e o médico pode recusar de novo: uma recusa não tranca a consulta.
- O nome exibido recusa caracteres de controle e os de formatação bidirecional (U+202A–U+202E e U+2066–U+2069), que inverteriam o texto no painel do médico e no que o leitor de tela anuncia.
- Chaves, tokens, nomes, SDP e candidatos ICE nunca vão para os logs.

## Consequências

- Nenhuma conta nem serviço novo, e o estado é simples de testar em Node.
- Um reinício do servidor apaga todas as consultas. No plano gratuito do Railway o serviço dorme quando fica ocioso; o heartbeat do Socket.IO o mantém acordado enquanto alguém está conectado, mas uma consulta criada e abandonada some. O front mostra "Consulta não encontrada ou expirada".
- O servidor precisa rodar com uma instância só. Mais de uma exigiria um armazenamento compartilhado (fora da fase 1).
- A chave do médico não é autenticação: só impede que o paciente se passe pelo médico. Fechar a aba do médico perde a chave, e a saída é criar outra consulta.
- O paciente que fecha a aba e reabre o link pode ver "sala cheia" por até 60 s. A tela explica que basta tentar de novo em cerca de 1 minuto.
- Gatilho de revisão: autenticação real ou persistência (fora da fase 1) substituem a chave e o token.

## Alteração (Etapa 3): a consulta termina no `call:end`

Antes, o `call:end` só era repassado ao outro lado, e a consulta continuava com o paciente admitido: um F5 na tela "Chamada encerrada" voltaria a "conectar" sem ninguém do outro lado. Agora:

- O `call:end` do médico **ou do paciente admitido** encerra a consulta, com ou sem o outro lado conectado. Antes da admissão nada termina: o ack é `not-admitted`.
- O servidor repassa o `call:ended` sem mudança, com o `reason` opcional (`hang-up`, `connection-lost` ou `connect-failed`; sem ele, conta como `hang-up`), e apaga a consulta e os vínculos dos sockets com ela.
- Depois disso, o join, o `GET /consultations/:id` e o `/ice-servers` daquela consulta dão `not-found` (404 nas rotas HTTP), e o front mostra "Consulta não encontrada ou expirada". Um relay de sinal dá `not-admitted`, porque o socket ficou sem vínculo.
- A reserva de 60 s do paciente não traz a consulta de volta, e fechar os sockets depois do fim não emite `peer:left`.
- O `call:end` com `reason: 'connection-lost'` também apaga a consulta. Só o lado que ficou na tela o envia, depois de esgotar a reconexão (PR 4 da Etapa 3); um F5 nunca envia `call:end` e cai na reserva de 60 s. **Conflito a rever na Etapa 4:** quem deu F5 e demorou mais que a reconexão do outro lado encontra a consulta apagada. Isso contraria o item "Retomar a chamada após F5 de qualquer lado" do backlog da Etapa 4 (`plano-fase-1.md`), e a regra precisa ser revista lá.
- Se os dois lados mandam `call:end` ao mesmo tempo, o primeiro a chegar encerra e o outro recebe `not-admitted`; o `call:ended` é emitido uma vez só.

## Alteração (Etapa 3): estado de mídia guardado na consulta

O `media:state` (`{ audio, video }`, ADR 0012) passa a ser guardado na consulta, um por papel, para quem volta saber se o microfone e a câmera do outro lado estão ligados:

- é aceito de quem tem vínculo com uma consulta de paciente admitido, mesmo com o outro lado fora; com a reserva de 60 s vencida, `not-admitted`;
- é entregue logo depois do ack a quem entra de novo com paciente admitido, inclusive ao médico que volta com o paciente fora, dentro da reserva;
- volta a vazio quando o lugar passa a outro paciente e é apagado com a consulta;
- no máximo 5 por segundo por conexão (`rate-limited`), e um estado igual ao último não é repassado;
- não vai para os logs.
