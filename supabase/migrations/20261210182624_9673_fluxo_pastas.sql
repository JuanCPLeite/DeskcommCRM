-- manifest: **Pastas para organizar os Fluxos.** Tabela `fluxo_pastas` (um nível, só nome, único por organização sem ligar para caixa) e `fluxos.pasta_id` (FK com `on delete set null`: apagar a pasta devolve o fluxo para "sem pasta"). Nada muda para quem não cria pasta: todo fluxo existente fica sem pasta.

-- Idempotente e portável em psql puro. Sem dado a migrar: a coluna nova nasce nula.
create table if not exists public.fluxo_pastas (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  nome text not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint fluxo_pastas_nome_check check (btrim(nome) <> '' and char_length(nome) <= 60)
);

-- Duas pastas com o mesmo nome na mesma organização só confundem quem move fluxo: o nome é único, sem ligar para caixa.
create unique index if not exists uq_fluxo_pastas_org_nome
  on public.fluxo_pastas (organization_id, lower(btrim(nome)));

-- Apagar a pasta NÃO apaga o fluxo: ele volta para "sem pasta".
alter table public.fluxos
  add column if not exists pasta_id uuid references public.fluxo_pastas(id) on delete set null;

create index if not exists idx_fluxos_org_pasta
  on public.fluxos (organization_id, pasta_id)
  where archived_at is null;

comment on table public.fluxo_pastas is
  'Pastas para organizar os Fluxos de uma organização (um nível, só nome). O fluxo aponta para a pasta por fluxos.pasta_id; sem pasta = null.';

alter table public.fluxo_pastas enable row level security;

drop policy if exists tenant_isolation_fluxo_pastas_all on public.fluxo_pastas;
create policy tenant_isolation_fluxo_pastas_all on public.fluxo_pastas
  for all
  using (organization_id in (select public.fn_user_org_ids()))
  with check (organization_id in (select public.fn_user_org_ids()));

revoke all on public.fluxo_pastas from anon;
grant select, insert, update, delete on public.fluxo_pastas to authenticated, service_role;

drop trigger if exists trg_fluxo_pastas_updated_at on public.fluxo_pastas;
create trigger trg_fluxo_pastas_updated_at
  before update on public.fluxo_pastas
  for each row execute function public.fn_set_updated_at();

notify pgrst, 'reload schema';
