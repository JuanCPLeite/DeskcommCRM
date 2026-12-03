# Fluxos: variáveis do contato, resposta rápida, acompanhamento e envio automático

Data: 2026-12-03 · Branch: `feat/meta-social-nativo` · Status: **aguardando aprovação do dono**

## Intenção

O dono monta fluxos no estilo ManyChat e tropeça em quatro coisas que o ManyChat resolve e o nosso
construtor ainda não:

1. Não dá usar variável no link do botão (`{{link_pagina}}?utm_source={{utm_source}}…`).
2. Não há de onde escolher variáveis e etiquetas: cada campo de texto exige digitar `{{...}}` de memória.
3. Botão sem clique deixa a conversa parada para sempre; não há "aguardar 1 h e, se não engajou, fazer X".
4. O fluxo exige duplicar blocos: um para comentário (resposta privada), outro para DM, outro para post,
   outro para Reels.

## Objetivos

- Variável criada ou usada num fluxo é **campo do contato**: grava no contato e fica lá até alguém ou um
  fluxo atualizar. Um passo do fluxo é só "grave este valor (texto ou outra variável) neste campo".
- Uma tela de **Campos** e uma de **Etiquetas**, onde se cria, edita e exclui.
- Um botão "inserir variável" em todo campo de texto do fluxo, listando: do sistema, campos do contato,
  variáveis temporárias do fluxo e respostas de "Chamar uma URL".
- **Resposta rápida** (chips soltos depois do texto, fora do template de botões) com acompanhamento.
- O botão (de template ou de resposta rápida) tem a saída **no próprio botão**.
- Post e Reels viram uma origem só; o tipo de envio (privado ao comentário ou DM) é decidido sozinho.

## Não objetivos

- Não mexer em WhatsApp além do que já existe (botões viram linhas de texto; resposta rápida também).
- Não migrar campos de **negócio** (escopo `negocio`): só os de escopo `contato`.
- Não criar etiqueta por tabela nova: o vocabulário de etiquetas atual fica.
- Sem Facebook, sem execução agendada, sem IA granular: continuam na fila de antes.

## Anti-objetivos (seria fracasso mesmo que "funcionasse")

- Quebrar fluxo já salvo ou publicado (valores `comentario_post`/`comentario_reel` e `envio` antigos
  continuam válidos).
- Quebrar o clone que atualiza pelo `update.sh` (migration idempotente + apêndice no baseline).
- Dois lugares dizendo qual é a definição de um campo.

## Abordagens consideradas (campos)

- **A. Tabela global de definições da organização** (escolhida pelo dono). Campo deixa de ser "de funil".
- B. Reusar as definições dos funis e só unir numa tela. Rejeitada: o campo continuaria preso a funil.

Como A fica barata: toda leitura das definições de campo do contato passa por **uma função**,
`defsDeContatoDaOrg` (`lib/leads/padrao-do-campo.ts`), e o PATCH julga pela mesma. A migration cria a
tabela e copia as definições de escopo `contato` que hoje vivem em `pipeline.settings.fields`; a função
passa a ler a tabela e, enquanto sobrar definição legada de funil que a tabela não tem, une as duas
(a tabela vence). O PATCH, o MCP e a importação seguem pela mesma função, sem mudar de interface.
**Correção (03/12, ao escrever o plano):** a ficha do contato, o `NewContactDialog` e o editor de campos
do funil liam a definição direto de `pipeline.settings.fields`; passam a ler a rota única
(`useCamposDoContato`) e o editor do funil deixa de criar campo de escopo `contato`.

## Desenho

### 1. Variáveis e campos
- **Tabela** `contact_field_definitions` (organização, `key`, `label`, `type`, `padrao`, `mensagem_padrao`,
  `obrigatorio_em`, `options`, ordem), RLS por `fn_user_org_ids()`, único por `(organization_id, key)`.
  Mesmos atributos que `CustomFieldDef` tem hoje, para a régua do padrão (#2730) seguir igual.
- **API** `/api/v1/contact-fields` (GET/POST/PATCH/DELETE), `requireRole("manager")` para escrever,
  auditoria, `requireSupportWrite`. Excluir definição **não apaga os valores** nos contatos (preserva
  dado; a chave só deixa de aparecer).
- **Tela** `/app/settings/campos` na navegação (`lib/navigation/catalogo.ts`), ao lado de Etiquetas.
- **Etiquetas:** a tela `/app/settings/tags` ganha "Criar etiqueta" (hoje só renomeia, junta e exclui).
- **Resolver** `{{campo.chave}}` em `valorDaVariavel`: lê o valor do contato carregado no início da
  execução (já vem de `ContextoDoFluxo`; ganha `campos`). Chave sem valor vira vazio.
- **Escrever:** `definir_campo` (e `acoes → definir_campo`) já grava no contato; o valor aceita variável,
  inclusive `{{campo.outra}}` (copiar de um campo para outro). Depois de gravar, atualiza `ctx.campos`,
  para o passo seguinte já enxergar o valor novo.
- **Criar dentro do fluxo:** o seletor de campo oferece "Criar «x»", que cria a **definição** (não só
  um valor solto) pela mesma API. Resolve "criei no fluxo e ela precisa aparecer em todo lugar".
- **`var.nome`** continua existindo como variável **temporária** (rótulo "só neste fluxo"), para quem
  quer cálculo intermediário sem sujar o contato.
- **Botão "inserir variável"** (`SeletorDeVariavel`): em todo `textarea`/`input` de texto do `PainelDoNo`;
  insere `{{...}}` na posição do cursor; grupos: Do sistema · Campos do contato · Só neste fluxo ·
  Respostas de URL. Etiquetas **não** entram como valor (não são texto); entram nas condições
  ("tem etiqueta") e no passo de etiqueta, como hoje.
- **URL do botão** aceita variável: o schema troca "`https://` literal" por "começa com `https://` ou
  `{{`"; o executor preenche com `preencher` e **revalida** que o resultado é `https://` válido antes de
  enviar (valor com `javascript:` ou sem esquema não sai: o botão é descartado e o passo registra o
  aviso na ficha). Valores entram codificados quando estão na parte de consulta (`?x={{...}}`).

### 2. Botão como saída direta
Cada botão `postback` e cada resposta rápida tem a **saída no próprio botão** na tela: `Handle` na raiz do
node, com `top` calculado pela posição do botão (nunca aninhado no conteúdo: foi o que congelou o Chrome).
O motor já tem a porta `botao:<id>`; muda só a tela. A conferência é em **aba nova do Chrome**.
Botão sem ligação ganha aviso na validação ("este botão não leva a lugar nenhum"), como o `n2` do fluxo
de exemplo do dono.

### 3. Resposta rápida e acompanhamento
- Novo campo `respostas_rapidas` no conteúdo da mensagem (até 13, título ≤ 20, id curto), **exclusivo
  com `botoes`** no mesmo conteúdo (a Meta não mistura template de botões com `quick_replies`).
  Cada uma tem a porta `rapida:<id>`.
- No Instagram: enviadas como `quick_replies` da Send API; somem quando a pessoa clica ou escreve.
  No WhatsApp: viram linhas de texto, como os botões de hoje.
- **Acompanhamento** na mensagem (vale para botões e respostas rápidas): `acompanhamento: { aguardar_segundos,
  passo }` — se a pessoa não clicou nem respondeu no prazo, o fluxo sai pela porta `sem_engajamento`, que
  se liga a qualquer passo (mensagem, ações, condição, randomizador, iniciar outro fluxo…). Isso substitui
  o "esperar_clique sem prazo" (`ate: null`): passa a ter prazo, e o cron `fluxos-acordar` já acorda.
- **Repetição:** `repetir: { vezes (1–3), mensagens[] }` — se a pessoa escreve texto que não é um clique,
  reenvia a mensagem de repetição (variações sorteadas) até N vezes; depois segue por `sem_engajamento`.
  Nada disso religa por pessoa que já saiu do fluxo; o limite de 24 h da Meta continua mandando (passou a
  janela, o acompanhamento não envia: sai por `sem_engajamento` com o aviso "fora da janela").

### 4. Post e Reels viram uma origem; envio automático
- `ORIGENS`: `comentario_post` e `comentario_reel` → **`comentario_publicacao`** ("Post / Reels"). A
  distinção Reels × Post que o Instagram faz não muda nada no uso. Compatibilidade: o schema aceita os
  dois valores antigos na leitura e os **normaliza** para o novo (fluxos salvos, condições, gatilhos).
  `origemDoEvento` passa a devolver o novo valor; o catálogo de canais e a tela mostram um item só.
- **Envio automático:** `envio` ganha o valor **`automatico`**, que passa a ser o padrão de passo novo.
  Regra do executor: se a origem é comentário **e** a resposta privada daquele comentário ainda não foi
  usada, a mensagem sai como **resposta privada**; em qualquer outro caso sai como **DM na janela**. O
  gatilho comentário + DM + Story compartilha **um único bloco** de mensagem: acabou a condição só para
  escolher o tipo de envio. Valores antigos (`dentro_da_janela`, `resposta_privada`) continuam respeitados
  como "forçado". A tela mostra "Automático (resposta privada ao comentário ou DM)".
- A Meta aceita **uma** resposta privada por comentário; a segunda mensagem do mesmo fluxo vai como DM,
  e só entrega se a pessoa já respondeu/clicou (o clique no botão abre a janela de 24 h). O preview e a
  validação avisam isso na primeira mensagem com origem de comentário.

## Ordem de entrega (cada item entrega sozinho e passa a suíte antes do próximo)

1. **Variáveis:** tabela + migration/apêndice + API + `{{campo.chave}}` + passo gravando + URL do botão
   com variável + botão "inserir variável".
2. **Telas** de Campos e de Etiquetas (criar/editar/excluir).
3. **Botão como saída direta** (tela) + aviso de botão sem ligação.
4. **Resposta rápida + acompanhamento + repetição.**
5. **Origem Post/Reels unida + envio automático.**

(Os itens 2 e 3 podem trocar de lugar; o 1 vem primeiro porque o 4 usa variável nas mensagens.)

## Doutrina e DoD que pesam aqui

- Migration versionada com `-- manifest:` + apêndice idempotente e auto-curativo no `baseline.sql`; RLS;
  teste de isolamento entre duas organizações; número pelo `pnpm checar:colisao-de-migration`.
- Rota nova: Zod, rate limit, `X-Request-Id` via `ok()/fail()`, audit log, `requireSupportWrite`.
- Tela nova com porta em `NAV_CATALOG`; traduções pt/en/es; sem `console.log`.
- Destino (DoD 18): **núcleo** — campo de contato e etiqueta existem sem nenhuma extensão ativa.
- Fragmento em `.changes/` (`capacidade_nova`). Prova pela tela (aba nova do Chrome), com evidência.
- Fica para o construtor: nomes de arquivo, formato do `SeletorDeVariavel`, a lista exata de quais
  campos de texto recebem o botão, e se a exclusão de definição pede confirmação em duas etapas.

## Riscos medidos

- A branch está atrasada em relação ao `upstream/main` (a memória registra 1062 commits); a migration
  desta entrega precisa de número livre medido, não do `ls`.
- A régua de padrão do campo (#2730) e a `obrigatorio_em` (#1536) precisam seguir valendo: a tabela
  carrega os mesmos atributos e os testes existentes dessas réguas rodam sem mudança.
- `crm_lead_activities` não muda, e a gravação de campo continua passando pelo PATCH/handler
  que já audita e dispara `campo_alterado`. **A ficha do contato, o `NewContactDialog` e o editor de campos
  do funil MUDAM** (passam a ler a rota única `/api/v1/contact-fields`; o editor do funil deixa de criar
  campo de escopo `contato`): a frase anterior, "a ficha não muda", estava errada.
