# Piloto: faixa completa com Jamendo, com a tela bloqueada

Status: **proposta, nada implementado.** Decisão Q1 aprovada em 2026-11-30 (piloto com Jamendo; YouTube segue como estado atual). Os itens D1 a D4 abaixo dependem do usuário. Pertence ao master [Integrações musicais e reprodução](../../masters/music-integrations.md). Nasce do discovery de reprodução com a tela bloqueada (ainda só no branch `fix/capas-faixas-itunes-dados-3`, sem PR).

Rótulos de evidência: ✅ medido neste projeto; 🔎 conferido no código; 📖 fonte externa (link); 💭 hipótese.

## Para que serve

Testar se uma faixa completa de catálogo livre toca com a tela bloqueada e com o app fora de foco no iPhone, pelo mesmo `<audio>` nativo que já toca rádios e podcasts (✅ o caso A do laboratório avançou 3,1 s em 3 s no app instalado, 2026-11-02). O YouTube oculto continua sendo o caminho da faixa completa com tela acesa; o piloto não o substitui.

## O que a documentação diz (📖)

- **Chave:** toda chamada precisa de `client_id`, obtido no portal de desenvolvedor. A chave de teste publicada só serve para testar a leitura e não pode ir ao app. ([autenticação](https://developer.jamendo.com/v3.0/authentication), [termos](https://devportal.jamendo.com/api_terms_of_use))
- **Uso:** livre para fins não comerciais. Uso comercial, inclusive por receita de afiliado ou publicidade, exige cotação com licensing@jamendo.com. ([termos](https://devportal.jamendo.com/api_terms_of_use))
- **Atribuição (cl. 4.1):** creditar os criadores, creditar a Jamendo e ter um link direto para a página de cada faixa. Logos e botões não podem ser alterados, e "jamendo" não pode ser nome ou marca do app (cl. 4.2).
- **Cache e offline (cl. 3.3):** proibido apps que guardem o conteúdo para acesso offline. Cache "na medida razoavelmente necessária" é permitido. Por isso o piloto não grava faixa completa em nenhum cache.
- **Streaming em app:** não aparece expressamente nos termos. A regra para reproduzir é a licença de cada faixa. **Não confirmado.**
- **Campos da faixa:** `audio` (stream) e `audiodownload` (download); `audiodownload_allowed` indica se o download é permitido. Formato padrão: MP3 de baixa taxa (`mp31`, 96 kbps). ([tracks](https://developer.jamendo.com/v3.0/tracks))
- **Limites:** 200 entidades por resposta; `limit` padrão 10. **Limite de requisições e validade da URL de stream: não confirmados.** ([read-methods](https://developer.jamendo.com/v3.0/read-methods))
- **Mudança de regras:** a Jamendo pode alterar os termos a qualquer momento, avisando na documentação da API (cl. 8). O uso continuado conta como aceite.

## Critérios de aceite

- **AC1:** a busca tem uma seção "Jamendo (piloto)", opt-in, que devolve faixas com stream MP3. A chave fica só no servidor (`JAMENDO_CLIENT_ID`, sem prefixo `VITE_`/`DATABASE_VITE_`), declarada em `.env.example` e em `DOCUMENTED_VARS`.
- **AC2:** a rota passa pelo `guard` com política própria de custo, limita o tamanho da resposta e só põe `Cache-Control` em respostas bem-sucedidas. Não cria nova função da Vercel (hoje 10 de 12: a rota vai em `api/search`).
- **AC3:** a faixa toca pelo `<audio>` nativo, com o mesmo caminho dos podcasts (INV-POD-01), e não entra no cache de capas nem no service worker.
- **AC4:** a tela do player e a ficha da faixa mostram a atribuição: criador, Jamendo e link para a página da faixa. O nome e a marca do app não usam "Jamendo".
- **AC5:** sem `JAMENDO_CLIENT_ID`, o piloto some da busca, sem erro.
- **AC6:** se o stream falhar, a faixa cai para a mesma regra de falha da reprodução atual (mapa de falhas do master), sem travar a fila.
- **AC7:** teste de ponta a ponta com `stubApi` (nenhuma chamada real à Jamendo) e teste de contrato da rota com a resposta de exemplo.
- **AC8:** teste de aparelho (usuário): tela bloqueada no app instalado, com o resultado registrado na [matriz](compatibility-matrix.spec.md). Quem marca é o usuário.

## Invariantes propostos (ainda não existem no master)

- **INV-JAM-01:** a chave da Jamendo nunca sai do servidor.
- **INV-JAM-02:** nenhuma faixa Jamendo entra em cache offline ou em download (cl. 3.3).
- **INV-JAM-03:** toda faixa Jamendo mostra a atribuição exigida (cl. 4.1).
- **INV-JAM-04:** sem a chave, o piloto fica desligado.

## Decisões para o usuário

**D1. Chave de desenvolvedor.** Você cria a conta em https://devportal.jamendo.com e me passa o `client_id` por um canal seguro (ou configura direto na Vercel como `JAMENDO_CLIENT_ID`). Sem ela, nada a seguir.
- **Recomendo:** configurar direto na Vercel, para a chave não passar por esta conversa.

**D2. Confirmar com a Jamendo antes de abrir para outras pessoas.** Escrever para licensing@jamendo.com perguntando: (a) se o streaming em app é permitido; (b) o limite de requisições; (c) a validade da URL de stream; (d) se um app pessoal sem receita é uso não comercial.
- **Recomendo:** enviar agora. O piloto para uso pessoal pode começar, mas não deve ser divulgado antes da resposta.

**D3. Onde fica a atribuição.** Alternativas: (a) linha "Jamendo · criador" sob o título no player e na ficha da faixa, com link; (b) só numa tela "Créditos" dentro de Ajustes.
- **Recomendo (a):** é a exigência da cl. 4.1 e é o que um usuário espera ver.

**D4. Escopo do piloto.** Alternativas: (a) seção opt-in "Jamendo (piloto)" na busca, sem mexer na fila; (b) faixas Jamendo também na fila e nos carrosséis.
- **Recomendo (a):** menos risco e mede o essencial (a tela bloqueada) sem misturar as fontes.

## Próximos passos (depois das decisões)

1. Com D1 e D2 respondidas: escrever os testes dos AC1 a AC7 (RED), depois a implementação na rota `api/search`.
2. Revisão independente antes do PR (fluxo completo, porque toca `api/` e a reprodução).
3. Teste no aparelho (AC8) pelo usuário.

## Fora do escopo

Download, cache offline, Jamendo como fonte da faixa completa principal, e qualquer uso comercial.
