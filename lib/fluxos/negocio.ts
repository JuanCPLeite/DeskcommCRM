/**
 * O passo "Negócio" dos Fluxos: leva o negócio do contato para uma etapa (e, se a etapa é de ganho ou de perda, o
 * fecha). Usa os MESMOS handlers do resto do produto (`/api/v1/leads`), então eventos, histórico e regras de
 * fechamento (motivo da perda, campos obrigatórios) valem como se a equipe tivesse movido o card.
 *
 * Quem procura o negócio: o aberto do contato no funil escolhido; se não há, o aberto em OUTRO funil é transferido
 * (não se deixa o cliente com dois cards); se não há nenhum, nasce um.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { createLeadHandler, moveLeadHandler } from "@/app/api/v1/leads/_handler";
import { ApiError } from "@/lib/api/types";
import type { HandlerCtx } from "@/lib/api/handlers/types";
import { nomeDoContato } from "@/lib/contacts/rotulo-do-contato";
import { COLUNAS_DA_ORIGEM, transfereParaOFunil } from "@/lib/leads/transfere-para-o-funil";
import type { OrigemParaClonar } from "@/lib/leads/clonar-para-funil";
import { negocioAbertoDoContato } from "@/lib/leads/negocio-aberto-do-contato";

export interface PedidoDeNegocio {
  pipelineId: string;
  stageId: string;
  /** Só quando a etapa fecha como perdido. */
  motivoDaPerda?: string;
}

export interface DepsDoNegocio {
  mover: typeof moveLeadHandler;
  criar: typeof createLeadHandler;
}

/** Recusa de negócio (`ApiError`) vira o CÓDIGO; o resto vira o texto, e o passo falha com ele. */
function motivoDaRecusa(err: unknown): string {
  if (err instanceof ApiError) return err.code;
  return err instanceof Error ? err.message : String(err);
}

export async function levarNegocioDoContato(
  db: SupabaseClient,
  org: string,
  contactId: string,
  execucaoId: string,
  pedido: PedidoDeNegocio,
  deps: DepsDoNegocio = { mover: moveLeadHandler, criar: createLeadHandler },
): Promise<string> {
  const ctx: HandlerCtx = { organization_id: org, actor: { type: "webhook_source", id: execucaoId }, requestId: `fluxo:${execucaoId}` };
  // A etapa tem de ser deste funil e desta organização: o fluxo guarda ids, e um funil apagado ou trocado não pode virar escrita cruzada.
  const { data: etapa } = await db
    .from("crm_stages")
    .select("id")
    .eq("organization_id", org)
    .eq("pipeline_id", pedido.pipelineId)
    .eq("id", pedido.stageId)
    .eq("is_archived", false)
    .maybeSingle();
  if (!etapa) throw new Error("etapa_nao_encontrada: escolha de novo o funil e a etapa neste passo");
  const motivo = pedido.motivoDaPerda?.trim();
  try {
    const existente = await negocioAbertoDoContato(db, org, contactId, pedido.pipelineId);
    if (existente) {
      await deps.mover(db, ctx, existente.id, { to_stage_id: pedido.stageId, ...(motivo ? { lost_reason: motivo } : {}) });
      return `movido:${existente.id}`;
    }
    const { data: outro } = await db
      .from("crm_leads")
      .select(COLUNAS_DA_ORIGEM)
      .eq("organization_id", org)
      .eq("contact_id", contactId)
      .eq("status", "open")
      .neq("pipeline_id", pedido.pipelineId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (outro) {
      const t = await transfereParaOFunil(db, org, ctx, outro as unknown as OrigemParaClonar, pedido.pipelineId, pedido.stageId, "Levado para outro funil por um fluxo");
      if (!t.ok) throw new Error(t.error);
      return `transferido:${String((t.clone as { id?: unknown }).id ?? "")}`;
    }
    const { data: contato } = await db.from("contacts").select("id, name, display_name, phone_number").eq("organization_id", org).eq("id", contactId).maybeSingle();
    const c = contato as { id: string; name?: string | null; display_name?: string | null; phone_number?: string | null } | null;
    if (!c) throw new Error("o contato não existe mais");
    const criado = await deps.criar(db, ctx, {
      pipeline_id: pedido.pipelineId,
      stage_id: pedido.stageId,
      title: nomeDoContato(c) ?? c.phone_number ?? "Lead do fluxo",
      contact_id: c.id,
      source: "automation",
    } as Parameters<typeof createLeadHandler>[2]);
    return `criado:${String(criado.id)}`;
  } catch (err) {
    throw new Error(motivoDaRecusa(err));
  }
}
