-- manifest: **Os eventos `contact.created` e `contact.updated` viram gatilho dos Fluxos ("Contato criado" e "Campo alterado").** Os dois já eram emitidos (criação pela ficha, pelo negócio, pelo webhook e pela API; edição pelo PATCH do contato) mas estavam na lista de REGISTRO da `fn_event_log_e_registro`: a linha nascia `done`, o dreno nunca a lia e nenhum fluxo podia reagir. Com o handler `fluxos.contato` assinando os dois, ganham consumidor; esta migration é o conserto do outro lado, o mesmo da 9383 com `lead.updated`: redefinição ADITIVA que tira os dois tipos da lista (0239/0417/9212/9383 intocadas), com a definição do baseline espelhada. Sem backfill: as linhas antigas nasceram `done` e continuam assim — voltá-las a `pending` faria o motor reprocessar contato de semanas atrás.

-- ---- contact.created e contact.updated viram gatilho (migration 9602) ----
--
-- O DEFEITO: o fluxo "quando o contato for criado" e "quando o campo X mudar" era
-- impossível: os dois eventos existiam, mas nasciam `done` (registro) e ninguém os lia.
--
-- O CONSERTO (o mesmo da 9383): `create or replace` da lista SEM os dois tipos. A definição
-- vigente é a ÚLTIMA escrita em ordem de aplicação. `tests/unit/evento-de-fato-nao-fica-pendente.test.ts`
-- cobra o par (tipo com consumidor NÃO pode estar na lista) e a igualdade com o baseline.
--
-- CUSTO: toda criação e toda edição de contato passa a acordar o handler dos Fluxos, que lê as
-- organizações com fluxo ativo desses gatilhos e sai cedo quando não há nenhum. Importação em
-- lote e sincronização da agenda do celular são ignoradas pelo handler (mensagem em massa não
-- nasce de importar uma planilha).
create or replace function public.fn_event_log_e_registro(p_event_type text)
returns boolean
language sql
immutable
set search_path to 'public', 'pg_temp'
as $$
  select p_event_type = any (array[
    -- IA e agente
    'ai.responded',
    'ai_agent.created',
    'ai_agent.published',
    'ai_agent.run_completed',
    'ai_agent.run_failed',
    'ai_agent.run_started',
    -- agente (harness) — o motor registra quando não há negócio para pendurar
    'agent.activity_unrouted',
    -- canal e conversa
    'channel_session.status_changed',
    'conversation.claimed',
    'conversation.closed',
    'conversation.transferred',
    'whatsapp.chat_id_not_recognized',
    'whatsapp.conversation_mark_failed',
    -- contato, lead, organização e plataforma
    -- ('lead.reopened' saiu na 0534, 'lead.updated' na 9383 e 'contact.created'/'contact.updated' na 9602: ganharam consumidor)
    'contact.anonymized',
    'contact.deleted',
    'crm.activity_write_failed',
    'incident.resolved',
    'lead.bulk_assigned',
    'lead.bulk_deleted',
    'lead.bulk_tagged',
    'lead.risk_backlog_seeded',
    'org.updated',
    'tenant.onboarded',
    'tenant.reactivated',
    'tenant.suspended',
    'user.profile_updated',
    -- mensagem ('message.failed' saiu aqui na 0417: ele ganhou consumidor)
    'message.outbound',
    'message.sending',
    'message.sent',
    -- LGPD
    'lgpd.export_delivered',
    'lgpd.export_generated',
    'lgpd.redact_applied',
    'lgpd.redact_failed'
  ]::text[]);
$$;

revoke all on function public.fn_event_log_e_registro(text) from public, anon;
grant execute on function public.fn_event_log_e_registro(text) to authenticated, service_role;
