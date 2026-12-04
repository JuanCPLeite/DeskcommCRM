# Fluxos: variáveis do contato (campos globais, telas e seletor) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O campo do contato passa a ser uma definição global da organização (tabela própria, telas de Campos e Etiquetas), `{{campo.chave}}` resolve nos fluxos, o botão de link aceita variável e todo campo de texto do fluxo ganha o botão "inserir variável".

**Architecture:** Uma tabela `contact_field_definitions` vira a fonte das definições de escopo `contato`. Todas as leituras passam por `defsDeContatoDaOrg` / `defsDoPadraoDaOrg` (`lib/leads/padrao-do-campo.ts`), que leem a tabela e unem o que ainda sobrar nos funis (a tabela vence por chave). O valor continua em `contacts.custom_fields`. O motor carrega os campos do contato no contexto e os atualiza a cada gravação.

**Tech Stack:** Next.js 16 / React 19, Supabase (Postgres + RLS), Zod, Vitest, @tanstack/react-query.

**Spec:** `docs/superpowers/specs/2026-12-03-fluxos-variaveis-e-resposta-rapida-design.md` (itens 1 e 2 da ordem de entrega). Botão como saída, resposta rápida/acompanhamento e Post-Reels/envio automático ganham planos próprios depois deste.

## Global Constraints

- Migration: arquivo `supabase/migrations/<timestamp>_<NNNN>_<slug>.sql`, `-- manifest:` no cabeçalho, idempotente, sem `BEGIN`/`COMMIT`, **mais** apêndice idempotente e auto-curativo no `supabase/baseline.sql`. `NNNN` = o que `pnpm checar:colisao-de-migration` medir (a última conhecida é 9602; o comando passa de 2 min no Windows: rode em background com `timeout` de 600000).
- Função nova em `public`: `revoke execute ... from public, anon` e grant só a quem precisa.
- Tabela com `organization_id uuid not null references organizations(id) on delete cascade` e RLS `tenant_isolation_<tabela>_all` via `fn_user_org_ids()`; teste de isolamento entre dois tenants.
- Rota nova: Zod, `requireRole`, `requireSupportWrite(` antes do efeito, `mfaEmDivida()`, `audit(...)`, `ok()/fail()` de `lib/api/wrappers.ts`, JSON snake_case. Nunca `getSession()`; nunca service role sem filtrar `organization_id`.
- Chave de campo: `chaveDeCampoDoFunilSchema` (`/^[a-z][a-z0-9_]*$/i`, 1–40) de `lib/schemas/settings.ts`. A definição inteira valida por `customFieldSchema`, com `escopo: "contato"` forçado.
- Excluir definição **não apaga valores** em `contacts.custom_fields`.
- Todo texto de tela em pt-BR com acentuação, com tradução en/es em `lib/i18n/dicionario.ts` (chave duplicada só com erro de typecheck). Tela nova entra em `NAV_CATALOG` (`lib/navigation/catalogo.ts`). Sem `console.log`.
- Windows: arquivos do repo têm CRLF misto; scripts de edição com a ferramenta Write + `node`; `pnpm typecheck` com `NODE_OPTIONS=--max-old-space-size=8192`. `pnpm test:unit` leva >30 min: rode só os arquivos tocados (`pnpm vitest run <arquivo>`) e a suíte inteira uma vez no fim, com `> arquivo.log 2>&1; echo exit=$?`.
- Cada commit termina com a linha `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. `git push` é do @devops: este plano não empurra.

## Review Focus

1. **Chave removida ainda usada num texto** (`{{campo.cpf}}` depois de excluir `cpf`, ou contato sem valor) → vira vazio, nunca `undefined` nem erro (Task 7).
2. **Mesma chave na tabela e num funil legado** → a tabela vence e a definição legada não aparece duplicada (Task 2).
3. **Valor de campo com aspas, `&`, quebra de linha ou `javascript:` num botão de link** → o link enviado é `https://` válido com a consulta codificada, ou o botão é descartado com aviso na ficha; nunca sai link quebrado (Task 8).
4. **Duas organizações com a mesma chave `cpf`** → cada uma só vê, edita e resolve a sua (Tasks 1, 3).
5. **Execução que acorda depois de o campo mudar** → `{{campo.x}}` usa o valor **atual** do contato, não o do início (Task 7).

---

### Task 1: Tabela `contact_field_definitions` (migration, baseline, tipos)

**Files:**
- Create: `supabase/migrations/<timestamp>_<NNNN>_contact_field_definitions.sql`
- Modify: `supabase/baseline.sql` (apêndice no fim), `lib/database.types.ts` (regerar)
- Test: `tests/invariants/contact-field-definitions-isolamento.test.ts` (rodado por `pnpm test:db`; siga o arranque de `tests/invariants/add-tag-concorrente-nao-apaga.test.ts`)

**Interfaces:**
- Produces: tabela `public.contact_field_definitions(id uuid pk, organization_id uuid, key text, position int, definicao jsonb, created_at, updated_at)`; `unique (organization_id, key)`; `check (definicao->>'key' = key and coalesce(definicao->>'escopo','contato') = 'contato')`; índice `(organization_id, position)`.
- A `definicao` guarda o `CustomFieldDef` inteiro (decisão minha: o schema central é `customFieldSchema`, então nenhum atributo — `padrao`, `obrigatorio_em`, `options`, `mostrar_quando` — é copiado para coluna).

- [ ] **Step 1: Medir o número.** Rode `pnpm checar:colisao-de-migration` em background e anote o `NNNN` livre.
- [ ] **Step 2: Escrever o teste de isolamento (falha).** `contact-field-definitions-isolamento.test.ts`: cria dois tenants; cada um insere `cpf`; como usuário do tenant A, `select` devolve só o `cpf` de A; `insert` com `organization_id` de B é recusado; `viewer` não escreve (`fn_role_at_least(organization_id,'manager')`); `unique (organization_id,key)` recusa a segunda `cpf` do mesmo tenant com `23505`.
- [ ] **Step 3: Rodar** `pnpm test:db tests/invariants/contact-field-definitions-isolamento.test.ts`. Esperado: FALHA (tabela não existe).
- [ ] **Step 4: Escrever a migration** (tabela, RLS: `select` por `fn_user_org_ids()`, escrita por `fn_role_at_least(organization_id,'manager')`, `revoke` de privilégios de `anon`) **e o backfill**: para cada funil em `crm_pipelines` na ordem de `created_at`, cada item de `settings->'fields'` com `escopo = 'contato'` vira linha; chave repetida entre funis: a primeira vence (`on conflict (organization_id, key) do nothing`); item que não valida (sem `key`/`label`) é pulado. Depois copie o mesmo SQL como apêndice idempotente no `baseline.sql`.
- [ ] **Step 5: Aplicar e provar** num Postgres descartável (install com `ON_ERROR_STOP=1` e update repetido, para provar idempotência) e rodar o teste do Step 2. Esperado: PASSA. Regerar `lib/database.types.ts`.
- [ ] **Step 6: Commit** `feat(campos): tabela global de definições de campo do contato (migration <NNNN>)`.

---

### Task 2: Leitura única das definições

**Files:**
- Create: `lib/contact-fields/store.ts`
- Modify: `lib/leads/padrao-do-campo.ts` (`defsDeContatoDaOrg` ~338 e `defsDoPadraoDaOrg` ~318: escopo `contato`)
- Test: `lib/contact-fields/store.test.ts`, `lib/leads/defs-de-contato.test.ts`

**Interfaces:**
- Produces em `store.ts` (recebem `db: SupabaseClient`, `org: string`):
  `listarDefinicoes(db, org): Promise<CustomFieldDef[]>` (ordenada por `position`, linha inválida pulada), `criarDefinicao(db, org, def: CustomFieldDef): Promise<{ ok: true; def: CustomFieldDef } | { ok: false; motivo: "chave_repetida" }>`, `atualizarDefinicao(db, org, key, parcial): Promise<CustomFieldDef | null>`, `excluirDefinicao(db, org, key): Promise<boolean>`.
- `defsDeContatoDaOrg(supabase, org)` mantém a assinatura e passa a devolver **tabela + legado de funil** unidos por chave (tabela primeiro, vence).

- [ ] **Step 1: Testes (falham).** `store.test.ts` com banco falso (use o estilo de `lib/fluxos/banco-falso.test-util.ts`): criar, chave repetida → `{ ok:false, motivo:"chave_repetida" }`, listar ordenado, excluir devolve `true` e depois `false`. `defs-de-contato.test.ts`: tabela tem `cpf` (label "CPF da tabela") e funil legado tem `cpf` (label "CPF legado") e `rg` → resultado `[cpf(tabela), rg]`, sem `cpf` duplicado; org sem nada → `[]`; erro de leitura da tabela cai para o legado, nunca lança (fail-open como hoje).
- [ ] **Step 2: Rodar** `pnpm vitest run lib/contact-fields lib/leads/defs-de-contato.test.ts`. Esperado: FALHA.
- [ ] **Step 3: Implementar** o `store.ts` (valida com `customFieldSchema`, força `escopo:"contato"`, `position` = próximo inteiro) e alterar as duas funções de `padrao-do-campo.ts` para unir `listarDefinicoes` + o legado (`camposPorEscopoDosFunis`).
- [ ] **Step 4: Rodar** os testes acima **e** `pnpm vitest run lib/leads/padrao-do-campo` (a régua do padrão #2730 e `obrigatorio_em` precisam seguir verdes sem mudança). Esperado: PASSA.
- [ ] **Step 5: Commit** `feat(campos): leitura única das definições de campo do contato (tabela vence o funil legado)`.

---

### Task 3: API `/api/v1/contact-fields`

**Files:**
- Create: `app/api/v1/contact-fields/route.ts` (GET lista, POST cria), `app/api/v1/contact-fields/[key]/route.ts` (PATCH, DELETE)
- Test: `app/api/v1/contact-fields/contact-fields.test.ts`

**Interfaces:**
- Consumes: `store.ts` (Task 2).
- Produces: `GET → ok({ definicoes: CustomFieldDef[] })` (`requireRole("agent")`); `POST body: CustomFieldDef` → 201 / 409 `custom_field_key_taken` / 422; `PATCH body: Partial<CustomFieldDef>` sem poder mudar `key` → 200 / 404; `DELETE` → 200 `{ excluido: true }` / 404. Escritas: `requireRole("manager")`, `requireSupportWrite(`, `mfaEmDivida()`, `audit` com ação `contact_field.created|updated|deleted`.

- [ ] **Step 1: Testes (falham)** cobrindo: `viewer`/`agent` recebem 403 ao escrever; `manager` cria e o GET devolve; chave repetida 409; chave `1abc` 422; PATCH tentando trocar `key` 422; DELETE inexistente 404; cada escrita bem-sucedida chama `audit` uma vez; org B nunca vê campo da A.
- [ ] **Step 2: Rodar** `pnpm vitest run app/api/v1/contact-fields`. Esperado: FALHA.
- [ ] **Step 3: Implementar** as duas rotas seguindo `app/api/v1/tags/vocabulario/route.ts` (mesmos guardas, mesmo `audit`). O gate `tests/unit/suporte-cobertura-de-efeitos.test.ts` precisa passar.
- [ ] **Step 4: Rodar** os testes da rota e `pnpm vitest run tests/unit/suporte-cobertura-de-efeitos.test.ts`. Esperado: PASSA.
- [ ] **Step 5: Commit** `feat(campos): API de definições de campo do contato`.

---

### Task 4: As telas que liam o campo do funil passam a ler a fonte única

**Files:**
- Modify: `app/app/contacts/[id]/_client.tsx` (~755), `components/contacts/NewContactDialog.tsx` (~94), `app/app/settings/tenant/pipelines/_client.tsx` (editor de campo: escopo `contato`)
- Create: `hooks/contacts/useCamposDoContato.ts`
- Test: ajustar `components/contacts/NewContactDialog*.test.tsx` e `ComoCriarCamposDoContato.test.tsx`; criar `hooks/contacts/useCamposDoContato.test.ts`

**Interfaces:**
- Produces: `useCamposDoContato(): UseQueryResult<CustomFieldDef[]>` lendo `GET /api/v1/contact-fields`, `queryKey: ["contact-fields"]`, `staleTime: 30_000`.

- [ ] **Step 1: Teste (falha)** do hook (devolve a lista da rota; erro de rede → lista vazia) e do `NewContactDialog` (mostra o campo vindo do hook, não do funil).
- [ ] **Step 2: Rodar.** Esperado: FALHA.
- [ ] **Step 3: Implementar** o hook; a ficha e o diálogo trocam `camposPorEscopo(camposDoFunil(...), "contato")` pelo hook. No editor do funil, a opção "contato" some para campo **novo** e mostra o atalho "Campos do contato são criados em Configurações › Campos"; campo `contato` já existente no funil continua listado como legado (somente leitura, com o mesmo atalho).
- [ ] **Step 4: Rodar** os testes tocados, `pnpm vitest run components/contacts app/api/v1/contacts` e `pnpm typecheck`. Esperado: PASSA.
- [ ] **Step 5: Commit** `refactor(campos): ficha, novo contato e editor do funil leem a fonte única de campos do contato`.

---

### Task 5: Tela Configurações › Campos

**Files:**
- Create: `app/app/settings/campos/page.tsx`, `app/app/settings/campos/_painel.tsx`
- Modify: `lib/navigation/catalogo.ts` (item `href: "/app/settings/campos"`, mesmo grupo e `minRole` de Tags), `lib/i18n/dicionario.ts`
- Test: `app/app/settings/campos/_painel.test.tsx`; `tests/unit/navegacao-completude.test.ts` precisa seguir verde

**Interfaces:**
- Consumes: `useCamposDoContato` (Task 4) e a API da Task 3.
- Produces: `_painel.tsx` lista (rótulo, chave, tipo), cria (rótulo → chave sugerida em minúsculas/sublinhado, editável; tipo entre os 13 de `customFieldSchema`), edita rótulo/tipo/opções/padrão e exclui com confirmação que diz "os valores já gravados nos contatos ficam guardados".

- [ ] **Step 1: Teste (falha):** renderiza a lista; criar "CPF" sugere `cpf`; chave repetida mostra a mensagem do 409; excluir pede confirmação e chama `DELETE`.
- [ ] **Step 2: Rodar** `pnpm vitest run app/app/settings/campos`. Esperado: FALHA.
- [ ] **Step 3: Implementar** a tela e a porta na navegação, com en/es no dicionário.
- [ ] **Step 4: Rodar** o teste da tela e `pnpm vitest run tests/unit/navegacao-completude.test.ts`. Esperado: PASSA.
- [ ] **Step 5: Commit** `feat(campos): tela de Campos do contato em Configurações`.

---

### Task 6: Etiquetas: criar pela tela de Tags

**Files:**
- Modify: `lib/schemas/tags.ts` (`vocabularioDeTagsSchema`: nova `acao: "criar"`), `app/api/v1/tags/vocabulario/route.ts` (POST), `app/app/settings/tags/_painel.tsx`
- Test: `app/api/v1/tags/vocabulario/criar.test.ts`

**Interfaces:**
- Produces: `POST { acao: "criar", tag: string }` → cria a etiqueta no vocabulário curado, sem usá-la em nenhum contato; repetida (sem acento, sem diferença de maiúscula) → 200 idempotente.

- [ ] **Step 1: Localizar** o ponto que já escreve no vocabulário curado quando o agente usa `add_tag` (`grep -rn "vocabulario" lib/tags supabase/baseline.sql | head`); a ação `criar` reusa **essa** escrita, sem caminho novo.
- [ ] **Step 2: Teste (falha):** `manager` cria "vip" e o GET passa a listá-la com `no_vocabulario: true` e usos zerados; criar "VIP" depois não duplica; `agent` recebe 403; um `audit` por criação.
- [ ] **Step 3: Rodar.** Esperado: FALHA.
- [ ] **Step 4: Implementar** a ação e o botão "Criar etiqueta" na tela.
- [ ] **Step 5: Rodar** o teste novo e `pnpm vitest run app/api/v1/tags`. Esperado: PASSA.
- [ ] **Step 6: Commit** `feat(etiquetas): criar etiqueta pela tela de Tags`.

---

### Task 7: Motor: `{{campo.chave}}` e gravação que atualiza o contexto

**Files:**
- Modify: `lib/fluxos/variaveis.ts` (`ContextoDoFluxo`, `valorDaVariavel`, `VARIAVEIS_DISPONIVEIS`), `lib/fluxos/executor.ts` (casos `definir_campo`, `limpar_campo`, `acoes`), `lib/fluxos/disparar.ts` (`ContatoDoDisparo`, montagem do `ctx` ~303 e da retomada ~242), `lib/channels/meta-social/fluxos-ligacao.ts` e `lib/channels/whatsapp-fluxos.ts` (`lerContato`)
- Test: `lib/fluxos/campos-do-contato.test.ts`

**Interfaces:**
- `ContextoDoFluxo.campos?: Record<string, unknown>` (valores de `contacts.custom_fields`); `ContatoDoDisparo.campos: Record<string, unknown>`.
- `{{campo.cpf}}`: valor em texto; ausente/`null` → `""`; objeto/lista → JSON. `VARIAVEIS_DISPONIVEIS` ganha `{ chave: "campo.chave", descricao: "O valor de um campo do contato" }`.
- Depois de `definirCampo(campo, valor)` / `limparCampo(campo)` com sucesso, `ctx.campos` reflete o novo valor (limpar remove a chave).

- [ ] **Step 1: Testes (falham):** `preencher("CPF {{campo.cpf}}", ctx)` com `campos:{cpf:"123"}` → `"CPF 123"`; sem a chave → `"CPF"`; `acoes[definir_campo plano="ouro"]` seguido de mensagem `"{{campo.plano}}"` envia `"ouro"`; `definir_campo valor:"{{campo.nome_social}}"` copia de um campo para outro; retomada de execução usa o valor **atual** (contato mudou entre o disparo e o acordar); `{{campo.x}}` com `x` inexistente nunca imprime `undefined`.
- [ ] **Step 2: Rodar** `pnpm vitest run lib/fluxos/campos-do-contato.test.ts`. Esperado: FALHA.
- [ ] **Step 3: Implementar** os pontos acima; `lerContato` das duas ligações passa a selecionar `custom_fields` (filtrando `organization_id`).
- [ ] **Step 4: Rodar** `pnpm vitest run lib/fluxos` e `pnpm vitest run lib/channels`, e `pnpm lint:channels`. Esperado: PASSA (o `typecheck` já falhava em `lib/fluxos/blocos.test.ts`: confirme que **só** esse erro continua).
- [ ] **Step 5: Commit** `feat(fluxos): variável {{campo.chave}} do contato e gravação que atualiza o contexto`.

---

### Task 8: URL do botão aceita variável

**Files:**
- Modify: `lib/fluxos/schema.ts` (`botaoSchema`, variante `url`), `lib/fluxos/executor.ts` (caso `mensagem`, ~108), `lib/fluxos/validar.ts`
- Test: `lib/fluxos/botao-com-variavel.test.ts`

**Interfaces:**
- `botaoSchema.url`: aceita `https://...` **ou** texto que começa com `{{` (até 500). Export novo em `executor.ts` ou `variaveis.ts`: `urlDoBotao(modelo: string, ctx: ContextoDoFluxo): string | null` — preenche, codifica cada valor com `encodeURIComponent` quando cai depois de `?` ou `&`, e devolve `null` se o resultado não for `https://` válido (`new URL`, esquema `https:`).

- [ ] **Step 1: Testes (falham):** `{{campo.link}}?utm_source={{campo.utm_source}}` com `link:"https://x.com/a"` e `utm_source:"ig & fb"` → `https://x.com/a?utm_source=ig%20%26%20fb`; `link:"javascript:alert(1)"` → `null`; `link` vazio → `null`; e, no executor, botão com URL `null` é **omitido** da mensagem enviada e o passo registra o aviso (`"botão «ASSISTIR» sem link válido"`) no histórico da execução.
- [ ] **Step 2: Rodar.** Esperado: FALHA.
- [ ] **Step 3: Implementar.** A validação ao salvar não tenta resolver a variável: só exige `https://` ou `{{`.
- [ ] **Step 4: Rodar** `pnpm vitest run lib/fluxos`. Esperado: PASSA.
- [ ] **Step 5: Commit** `feat(fluxos): URL do botão aceita variável, revalidada antes de enviar`.

---

### Task 9: Botão "inserir variável" e criar campo pelo seletor

**Files:**
- Create: `components/fluxos/SeletorDeVariavel.tsx`, `components/fluxos/CampoDeTextoComVariaveis.tsx`
- Modify: `components/fluxos/PainelDoNo.tsx` (todos os `textarea`/`input` de texto: texto da mensagem, resposta ao comentário, URL do botão, `definir_campo.valor`, corpo e URL do HTTP, aviso à equipe, comentário no negócio, valor das ações), `components/fluxos/SeletorDeExistentes.tsx` (`SeletorDeCampo`: "Criar «x»" cria a **definição** pela API da Task 3), `hooks/fluxos/useOpcoesDoContato.ts` (`useCamposExistentes` passa a ler `GET /api/v1/contact-fields`)
- Test: `components/fluxos/SeletorDeVariavel.test.tsx`

**Interfaces:**
- `CampoDeTextoComVariaveis` props: `{ valor: string; onChange(v: string): void; multilinha?: boolean; ... }` — mantém o cursor e insere `{{...}}` na posição dele.
- `SeletorDeVariavel` props: `{ onEscolher(token: string): void; variaveisDoFluxo: string[] }`; grupos fixos, nesta ordem: **Do sistema** (`VARIAVEIS_DISPONIVEIS` sem `var.*`/`n3.*`), **Campos do contato** (`campo.<key>` de `useCamposExistentes`), **Só neste fluxo** (`var.<nome>` encontrados nas ações `definir_variavel` do rascunho), **Respostas de URL** (`n<id>.` dos passos HTTP). Etiquetas não aparecem.

- [ ] **Step 1: Teste (falha):** abre a lista; escolher "Campos do contato › CPF" insere `{{campo.cpf}}` no cursor; campo criado via "Criar «x»" aparece na lista sem recarregar a página; variável `var.total` aparece só se houver ação que a defina.
- [ ] **Step 2: Rodar** `pnpm vitest run components/fluxos/SeletorDeVariavel.test.tsx`. Esperado: FALHA.
- [ ] **Step 3: Implementar** os dois componentes e trocar os campos listados do `PainelDoNo`. Cuidado herdado: **não** ouvir o documento (`pointerdown` em captura congelou o Chrome); o menu fecha por cortina transparente em portal, como `EscolhaDoPasso`.
- [ ] **Step 4: Rodar** `pnpm vitest run components/fluxos` (inclui `canvas-render.test.tsx`). Esperado: PASSA.
- [ ] **Step 5: Commit** `feat(fluxos): botão inserir variável em todo campo de texto e criar campo pelo seletor`.

---

### Task 10: Fechamento e prova pela tela

**Files:**
- Create: `.changes/<n>-campos-do-contato-e-variaveis-nos-fluxos.md` (`impacto: capacidade_nova`, `secao: adicionado`; texto público, em português, que também diga: campos do contato agora têm tela própria e os que estavam nos funis foram copiados sem mudar nada), `evidence/fluxos-variaveis/` (capturas)
- Modify: `docs/specs/fluxos.md` (variáveis e campos), `docs/superpowers/specs/2026-12-03-fluxos-variaveis-e-resposta-rapida-design.md` (corrigir "os consumidores não mudam": mudam a ficha, o `NewContactDialog` e o editor do funil), `docs/current-state.md` se citar campos de funil

- [ ] **Step 1: Gates:** `pnpm typecheck` (só o erro antigo de `blocos.test.ts` permanece), `pnpm lint`, `pnpm lint:channels`, `pnpm release:conferir`, `pnpm test:db`, e a suíte completa uma vez (`pnpm test:unit > vt.log 2>&1; echo exit=$?`: o exit code manda).
- [ ] **Step 2: Prova pela tela** em ambiente fresco (baseline + `scripts/bootstrap-owner.ts`), em **aba nova do Chrome**: criar o campo `link_pagina` em Campos; no fluxo, definir o campo por Ações, inserir `{{campo.link_pagina}}` pelo botão no link do botão; rodar o fluxo contra um contato de teste e conferir na ficha o valor gravado e o link recebido. Salvar capturas em `evidence/fluxos-variaveis/`.
- [ ] **Step 3: Commit** `docs(fluxos): fragmento de release, spec corrigida e evidência das variáveis do contato`.
