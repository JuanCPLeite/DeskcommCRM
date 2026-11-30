-- manifest: Gatilho Webhook dos Fluxos: cada fluxo ganha uma URL própria (token) com segredo cifrado para assinar a chamada e um modo "ouvir agora"; `fluxo_webhook_entregas` registra cada chamada recebida (aceita, ouvida, duplicada ou recusada) com o corpo e o resultado do mapeamento, para a tela inspecionar e reproduzir.

-- ─── Por quê ───────────────────────────────────────────────────────────────
-- Um sistema de fora (checkout, formulário, n8n) precisa poder iniciar um fluxo para um contato. A chamada
-- chega com um JSON em formato livre: guardamos o que chegou e o que o mapeamento entendeu, porque quem
-- configura precisa VER o corpo real para apontar os campos, e quem opera precisa saber por que uma entrega
-- foi recusada.
--
-- ─── O que muda ────────────────────────────────────────────────────────────
-- 1. `fluxos.webhook_token` (único, é o caminho da URL), `webhook_segredo_cifrado` (HMAC da chamada) e
--    `webhook_ouvindo_ate` (enquanto no futuro, as chamadas só são registradas, sem executar).
-- 2. `fluxo_webhook_entregas`: uma linha por chamada. RLS por organização; o receptor (service role) filtra a
--    organização resolvida pelo token, nunca pelo corpo.

alter table public.fluxos add column if not exists webhook_token text;
alter table public.fluxos add column if not exists webhook_segredo_cifrado bytea;
alter table public.fluxos add column if not exists webhook_ouvindo_ate timestamptz;

create unique index if not exists uq_fluxos_webhook_token
  on public.fluxos (webhook_token)
  where webhook_token is not null;

create table if not exists public.fluxo_webhook_entregas (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  fluxo_id uuid not null references public.fluxos(id) on delete cascade,
  estado text not null,
  motivo text,
  -- Chave de idempotência enviada por quem chamou (Idempotency-Key); a mesma chave não executa duas vezes.
  chave text,
  -- Hash do corpo bruto: o mesmo corpo repetido em poucos minutos é duplicata.
  corpo_hash text,
  tamanho_bytes integer not null default 0,
  corpo jsonb,
  mapeamento jsonb,
  contact_id uuid references public.contacts(id) on delete set null,
  execucao_id uuid references public.fluxo_execucoes(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint fluxo_webhook_entregas_estado_check
    check (estado in ('executada', 'ouvida', 'duplicada', 'recusada'))
);

create unique index if not exists uq_fluxo_webhook_entregas_chave
  on public.fluxo_webhook_entregas (organization_id, fluxo_id, chave)
  where chave is not null and estado = 'executada';

create index if not exists idx_fluxo_webhook_entregas_fluxo
  on public.fluxo_webhook_entregas (organization_id, fluxo_id, created_at desc);

alter table public.fluxo_webhook_entregas enable row level security;

drop policy if exists tenant_isolation_fluxo_webhook_entregas_all on public.fluxo_webhook_entregas;
create policy tenant_isolation_fluxo_webhook_entregas_all on public.fluxo_webhook_entregas
  for all
  using (organization_id in (select public.fn_user_org_ids()))
  with check (organization_id in (select public.fn_user_org_ids()));

-- O segredo cifrado só é lido pelas rotas do servidor (service role), e nenhuma rota o devolve: a tela vê o segredo uma vez, ao gerar.

notify pgrst, 'reload schema';
