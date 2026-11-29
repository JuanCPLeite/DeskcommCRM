/**
 * Grava na timeline algo que aconteceu com o CONTATO — a etiqueta que entrou, o fluxo que respondeu —, que
 * a tabela só aceita pendurado num NEGÓCIO (`crm_lead_activities.lead_id` é NOT NULL). Quem chama sabe o
 * contato; este módulo descobre o negócio, com a mesma régua do motor do agente (`emitAgentActivityForContact`),
 * mas para quem fala com o Supabase e não com o `pg.Pool`.
 *
 * ONDE A LINHA CAI, em ordem:
 *  1. o negócio ABERTO da pessoa, pela regra de `resolveActiveLeadForContact` (o principal vence);
 *  2. se há mais de um aberto (a regra recusa adivinhar), o de atividade mais recente: a linha é história do
 *     CONTATO, e a timeline do contato soma todos os negócios dele, então nenhuma se perde;
 *  3. se não há aberto, o negócio mais recente, ganho ou perdido;
 *  4. se a pessoa não tem negócio nenhum, NÃO há onde escrever: vira `agent.activity_unrouted` no
 *     `event_log` (barulho auditável) e o `api_audit_log` da rota continua sendo o rastro.
 *
 * NUNCA lança: a timeline descreve uma operação que já aconteceu e não pode derrubá-la.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { buildLeadActivityRow } from "@/lib/leads/activity-emitter";
import type { ActivityType } from "@/lib/leads/activity-vocabulary";
import { resolveActiveLeadForContact, type LeadCandidate } from "@/lib/leads/active-lead";
import { logger } from "@/lib/logger";

export interface AtividadeDoContato {
  organizationId: string;
  contactId: string;
  type: ActivityType;
  /** O porquê, legível por quem lê a ficha. Sem PII e sem o texto de mensagem nenhuma. */
  reason: string;
  sourceModule: string;
  sourceId?: string | null;
  /** Uma pessoa (assina com o nome dela) ou uma automação (regra ou fluxo: "Automação"). */
  ator: { tipo: "pessoa"; userId: string } | { tipo: "automacao" };
  payload?: Record<string, unknown>;
}

export type DestinoDaAtividade = { leadId: string; via: "aberto" | "aberto_mais_recente" | "ultimo_negocio" } | { leadId: null };

function maisRecente(rows: LeadCandidate[]): LeadCandidate | undefined {
  const marca = (r: LeadCandidate) => r.last_activity_at ?? r.created_at;
  return [...rows].sort((a, b) => (marca(a) < marca(b) ? 1 : -1))[0];
}

/** Pura: dado os negócios do contato, em qual a linha cai. Separada para o teste provar os quatro casos. */
export function negocioParaAtividade(rows: LeadCandidate[]): DestinoDaAtividade {
  if (rows.length === 0) return { leadId: null };
  const r = resolveActiveLeadForContact(rows);
  if (r.routed) return { leadId: r.leadId, via: "aberto" };
  const abertos = rows.filter((x) => x.status === "open");
  const alvo = abertos.length > 0 ? maisRecente(abertos) : maisRecente(rows);
  if (!alvo) return { leadId: null };
  return { leadId: alvo.id, via: abertos.length > 0 ? "aberto_mais_recente" : "ultimo_negocio" };
}

export async function registrarAtividadeDoContato(db: SupabaseClient, a: AtividadeDoContato): Promise<{ gravada: boolean }> {
  try {
    const { data, error } = await db
      .from("crm_leads")
      .select("id, organization_id, pipeline_id, status, last_activity_at, created_at")
      .eq("organization_id", a.organizationId)
      .eq("contact_id", a.contactId);
    if (error) throw new Error(error.code ?? error.message);

    const destino = negocioParaAtividade(((data ?? []) as LeadCandidate[]).map((r) => ({ ...r, via: "principal" as const })));
    if (destino.leadId === null) {
      await db.rpc("emit_event", {
        p_event_type: "agent.activity_unrouted",
        p_entity_kind: "contact",
        p_entity_id: a.contactId,
        p_payload: { reason: "no_lead", activity_type: a.type },
        p_metadata: { source_module: a.sourceModule, source_id: a.sourceId ?? null },
        p_organization_id: a.organizationId,
      });
      return { gravada: false };
    }

    const linha = buildLeadActivityRow({
      organizationId: a.organizationId,
      leadId: destino.leadId,
      contactId: a.contactId,
      type: a.type,
      sourceModule: a.sourceModule,
      sourceId: a.sourceId ?? null,
      actor: a.ator.tipo === "pessoa" ? { type: "user", id: a.ator.userId } : { type: "webhook_source", id: a.sourceModule },
      reason: a.reason,
      payload: a.payload ?? {},
    });
    // Regra e fluxo são "Automação" na tela; o emissor só conhece pessoa, agente e sistema.
    const { error: erroDeEscrita } = await db
      .from("crm_lead_activities")
      .insert(a.ator.tipo === "automacao" ? { ...linha, actor_kind: "rule" } : linha);
    if (erroDeEscrita) throw new Error(erroDeEscrita.code ?? erroDeEscrita.message);
    return { gravada: true };
  } catch (err) {
    logger.error("[timeline.contato] não gravou a atividade", { tipo: a.type, erro: err instanceof Error ? err.message : String(err) });
    return { gravada: false };
  }
}
