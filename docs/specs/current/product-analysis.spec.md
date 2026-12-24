# Análise crítica do produto (2026-12-23)

Do master [Integrações musicais](../../masters/music-integrations.md). Registro de uma análise pedida pelo usuário, no tom de um investidor exigente. **Não decide nada**: as decisões estão no fim. É um retrato de 2026-12-23, feito lendo código e documentação, sem rodar o app e sem pesquisa de mercado. O que se refere a termos de terceiros vem de memória e precisa ser confirmado antes de virar decisão.

## Veredito

Ótimo app para um grupo pequeno; como negócio, hoje não pode cobrar. A engenharia está acima do que o negócio pede; o problema é a base.

## O que impede um negócio

1. **Fonte do áudio.** A faixa completa vem de um player do YouTube escondido, com reserva numa busca não oficial (`youtubei`, `api/_youtubeSearch.ts`). Pelo que se conhece das políticas, as duas coisas violam os termos do YouTube, e as APIs da Deezer e do iTunes restringem uso comercial (a confirmar com um advogado).
2. **Segundo plano no iPhone.** No app instalado, a música do YouTube para ao trocar de app ou bloquear a tela ([matriz](compatibility-matrix.spec.md)).
3. **Teto de uso.** Cerca de 100 buscas novas de vídeo por dia no projeto inteiro, até 30 por pessoa.
4. **Hospedagem.** O plano Hobby da Vercel não permite uso comercial e tem limite de 12 funções (11 em uso).

## Lacunas

- **Produto:** compartilhar; recursos sociais; seguir artista, lançamentos e push; "não quero ouvir isto"; offline; resumo do ano para publicar.
- **Negócio:** analytics de produto; privacidade, termos e exclusão de conta (não encontrados no código; exposição à LGPD); página pública, lista de espera ou indicação.
- **Vitrine:** `lang="en"` num app em português; a descrição do HTML cita "Piped API", já removida; zoom bloqueado.
- **Código:** `AudioContext.tsx` com 1.595 linhas; 5,6 MB em `src/assets/images` sem referência; cerca de 30 testes de aparelho sem resultado no roteiro.

## Apostas, caso um dia vire negócio

1. Podcasts e rádio ao vivo como produto (áudio nativo, sem cota do YouTube; direitos a checar).
2. Nicho com catálogo próprio ou licenciado.
3. Coletâneas históricas, só com parceria (marcas, capas e áudio têm dono).
4. Assinatura do app como está: não.

## Decisões do usuário (2026-12-23)

- O app é **hobby**, não negócio.
- **Compartilhar música: não.**
- Frente escolhida: [playlists colaborativas](collaborative-playlists.spec.md).
- "Não quero ouvir isto" fica fora desta rodada.

## Achado depois da análise

A caixa de avisos estava quebrada na `main`: ver o [conserto](notifications-fix.spec.md).
