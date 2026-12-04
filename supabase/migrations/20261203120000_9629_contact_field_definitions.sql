-- manifest: **Definição de campo do contato vira tabela global por organização (`contact_field_definitions`).** Antes vivia em `crm_pipelines.settings.fields` (escopo contato), repetida por funil; os Fluxos precisam de uma lista só para as variáveis do contato. Backfill único na criação da tabela (funil mais antigo vence chave repetida); RLS: leitura por membro, escrita por manager+.

-- ---- contact_field_definitions: definição de campo do contato, global por organização (migration 9629) ----
--
-- Hoje a definição de um campo do contato vive em `crm_pipelines.settings.fields` (`escopo: "contato"`),
-- repetida por funil. Os Fluxos precisam de UMA lista por organização (variáveis do contato).
-- A `definicao` guarda o `CustomFieldDef` inteiro: o schema central é o Zod `customFieldSchema`, então
-- nenhum atributo vira coluna (doutrina DIRC / anti-pattern 6 evitado pelo schema central).
--
-- O BACKFILL roda UMA vez, na criação da tabela: a tabela passa a ser a fonte da verdade, e rodar de novo
-- (o apêndice do baseline reaplica a cada update) ressuscitaria campo que o usuário apagou.
-- Chave repetida entre funis: o funil mais antigo vence. Item sem `key` ou `label` de texto é pulado.
do $m$
declare
  v_nova boolean := to_regclass('public.contact_field_definitions') is null;
begin
  create table if not exists public.contact_field_definitions (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations(id) on delete cascade,
    key text not null,
    position integer not null default 0,
    definicao jsonb not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint contact_field_definitions_org_key_uq unique (organization_id, key),
    constraint contact_field_definitions_definicao_check
      check (definicao->>'key' = key and coalesce(definicao->>'escopo', 'contato') = 'contato')
  );

  if v_nova then
    insert into public.contact_field_definitions (organization_id, key, position, definicao)
    select organization_id, key, (row_number() over (partition by organization_id order by ord) - 1)::int, definicao
    from (
      select distinct on (f.organization_id, f.key) f.organization_id, f.key, f.definicao, f.ord
      from (
        select p.organization_id,
               e.elem->>'key' as key,
               e.elem as definicao,
               row_number() over (partition by p.organization_id order by p.created_at, p.id, e.n) as ord
        from public.crm_pipelines p
        cross join lateral jsonb_array_elements(
          case when jsonb_typeof(p.settings->'fields') = 'array' then p.settings->'fields' else '[]'::jsonb end
        ) with ordinality as e(elem, n)
        where jsonb_typeof(e.elem) = 'object'
          and e.elem->>'escopo' = 'contato'
          and jsonb_typeof(e.elem->'key') = 'string'
          and jsonb_typeof(e.elem->'label') = 'string'
          and e.elem->>'key' <> ''
      ) f
      order by f.organization_id, f.key, f.ord
    ) d
    on conflict (organization_id, key) do nothing;
  end if;
end
$m$;

create index if not exists idx_contact_field_definitions_org_position
  on public.contact_field_definitions (organization_id, position);

comment on table public.contact_field_definitions is
  'Definição (CustomFieldDef inteiro em `definicao`) dos campos personalizados do contato, uma lista global por organização. Substitui crm_pipelines.settings.fields com escopo contato.';

alter table public.contact_field_definitions enable row level security;

drop policy if exists tenant_isolation_contact_field_definitions_select on public.contact_field_definitions;
create policy tenant_isolation_contact_field_definitions_select on public.contact_field_definitions
  for select
  using (organization_id in (select public.fn_user_org_ids()));

drop policy if exists tenant_isolation_contact_field_definitions_write on public.contact_field_definitions;
create policy tenant_isolation_contact_field_definitions_write on public.contact_field_definitions
  for all
  using (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_role_at_least(organization_id, 'manager')
  )
  with check (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_role_at_least(organization_id, 'manager')
  );

revoke all on public.contact_field_definitions from anon;
grant select, insert, update, delete on public.contact_field_definitions to authenticated, service_role;

drop trigger if exists trg_contact_field_definitions_updated_at on public.contact_field_definitions;
create trigger trg_contact_field_definitions_updated_at
  before update on public.contact_field_definitions
  for each row execute function public.fn_set_updated_at();

notify pgrst, 'reload schema';
