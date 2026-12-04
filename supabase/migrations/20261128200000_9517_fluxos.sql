-- manifest: Fluxos em grafo (Instagram primeiro): `fluxos` guarda o rascunho e o publicado de cada fluxo, e `fluxo_execucoes` guarda cada passagem de uma pessoa por um fluxo, com o ponto onde parou e quando acordar; a unicidade (organização, fluxo, chave do evento) impede a segunda execução do mesmo comentário.

-- ─── Por quê ───────────────────────────────────────────────────────────────
-- O comentário, a DM e a resposta a um Story no Instagram passam a poder disparar um
-- fluxo montado num canvas (docs/specs/fluxos.md). O fluxo é um grafo guardado como
-- JSON; a execução precisa DORMIR (esperando um tempo, uma resposta ou o clique de um
-- botão) e acordar com o evento certo, então ela é uma linha com estado, e não uma
-- chamada em memória.
--
-- ─── O que muda ────────────────────────────────────────────────────────────
-- 1. `fluxos`: nome, ativo, rascunho (o que o canvas edita) e publicado (o que o motor
--    roda), com a versão que sobe a cada publicação.
-- 2. `fluxo_execucoes`: a passagem de um contato por um fluxo. `evento_chave`
--    (`comment:<id>`, `mid:<id>`) é única por fluxo: a Meta reentrega o webhook, e a
--    segunda entrega NÃO pode mandar a segunda DM (o INSERT perde com 23505).
-- 3. RLS por organização nas duas; o executor (service role) filtra a organização.

create table if not exists public.fluxos (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  nome text not null,
  ativo boolean not null default false,
  rascunho jsonb not null default '{}'::jsonb,
  publicado jsonb,
  versao integer not null default 0,
  publicado_em timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint fluxos_nome_check check (btrim(nome) <> ''),
  -- Ativo sem publicado não existe: o motor não tem o que rodar.
  constraint fluxos_ativo_exige_publicado check (not ativo or publicado is not null)
);

create index if not exists idx_fluxos_org_ativos
  on public.fluxos (organization_id)
  where ativo and archived_at is null;

create table if not exists public.fluxo_execucoes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  -- Apagar o fluxo não apaga o histórico de quem passou por ele: o fluxo é arquivado, não excluído.
  fluxo_id uuid not null references public.fluxos(id) on delete restrict,
  fluxo_versao integer not null,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  social_account_id text not null,
  evento_chave text not null,
  estado text not null default 'rodando',
  no_atual text,
  contexto jsonb not null default '{}'::jsonb,
  historico jsonb not null default '[]'::jsonb,
  espera_por text,
  acordar_em timestamptz,
  motivo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint fluxo_execucoes_estado_check
    check (estado in ('rodando', 'esperando', 'concluida', 'falhou', 'cancelada')),
  constraint fluxo_execucoes_espera_check
    check (espera_por is null or espera_por in ('tempo', 'resposta', 'clique')),
  constraint fluxo_execucoes_chave_check check (btrim(evento_chave) <> '')
);

create unique index if not exists uq_fluxo_execucoes_evento
  on public.fluxo_execucoes (organization_id, fluxo_id, evento_chave);

-- O cron que acorda as esperas varre só o que está esperando.
create index if not exists idx_fluxo_execucoes_acordar
  on public.fluxo_execucoes (acordar_em)
  where estado = 'esperando' and acordar_em is not null;

-- O clique do botão e a resposta em texto procuram a execução parada daquele contato naquela conta.
create index if not exists idx_fluxo_execucoes_contato_esperando
  on public.fluxo_execucoes (organization_id, contact_id, social_account_id)
  where estado = 'esperando';

create index if not exists idx_fluxo_execucoes_fluxo
  on public.fluxo_execucoes (organization_id, fluxo_id, created_at desc);

alter table public.fluxos enable row level security;
alter table public.fluxo_execucoes enable row level security;

drop policy if exists tenant_isolation_fluxos_all on public.fluxos;
create policy tenant_isolation_fluxos_all on public.fluxos
  for all
  using (organization_id in (select public.fn_user_org_ids()))
  with check (organization_id in (select public.fn_user_org_ids()));

drop policy if exists tenant_isolation_fluxo_execucoes_all on public.fluxo_execucoes;
create policy tenant_isolation_fluxo_execucoes_all on public.fluxo_execucoes
  for all
  using (organization_id in (select public.fn_user_org_ids()))
  with check (organization_id in (select public.fn_user_org_ids()));
