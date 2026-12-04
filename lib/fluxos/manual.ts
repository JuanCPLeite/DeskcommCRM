/**
 * EXECUÇÃO MANUAL: a pessoa escolhe um contato e roda o fluxo para ele na hora. O fluxo precisa estar no ar, ter um
 * gatilho "Execução manual" e um número de WhatsApp escolhido nele (é por onde as mensagens saem). Cada clique é um
 * evento novo: rodar duas vezes para a mesma pessoa roda duas vezes, de propósito.
 */
import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import { ensureConversation } from "@/lib/automation/start-conversation";
import { depsDoDisparoWhatsapp } from "@/lib/channels/whatsapp-fluxos";

import { dispararFluxos } from "./disparar";
import { lerFluxo } from "./schema";

export type ResultadoManual =
  | { ok: true; execucao: string | undefined; fim: string | undefined }
  | { ok: false; motivo: "fluxo_nao_encontrado" | "fluxo_desligado" | "sem_gatilho_manual" | "gatilho_sem_numero_de_whatsapp" | "contato_nao_encontrado" | "contato_bloqueado" | "nao_iniciou" };

export async function executarManual(db: SupabaseClient, organizationId: string, fluxoId: string, contactId: string, agora: Date = new Date(), vars?: Record<string, unknown>): Promise<ResultadoManual> {
  const { data: linha } = await db.from("fluxos").select("id, ativo, publicado").eq("organization_id", organizationId).eq("id", fluxoId).is("archived_at", null).maybeSingle();
  const f = linha as { id: string; ativo: boolean; publicado: unknown } | null;
  if (!f) return { ok: false, motivo: "fluxo_nao_encontrado" };
  if (!f.ativo) return { ok: false, motivo: "fluxo_desligado" };
  const lido = lerFluxo(f.publicado);
  const gatilho = lido.ok ? lido.fluxo.gatilhos.find((g) => g.tipo === "manual") : undefined;
  if (!gatilho) return { ok: false, motivo: "sem_gatilho_manual" };
  if (!gatilho.conta) return { ok: false, motivo: "gatilho_sem_numero_de_whatsapp" };

  const { data: contato } = await db.from("contacts").select("id, is_blocked").eq("organization_id", organizationId).eq("id", contactId).is("is_merged_into", null).maybeSingle();
  const c = contato as { id: string; is_blocked: boolean | null } | null;
  if (!c) return { ok: false, motivo: "contato_nao_encontrado" };
  if (c.is_blocked) return { ok: false, motivo: "contato_bloqueado" };

  const conversationId = await ensureConversation(db, organizationId, contactId, gatilho.conta);
  const r = await dispararFluxos(depsDoDisparoWhatsapp(db, organizationId, conversationId), {
    organizationId,
    contaId: gatilho.conta,
    participanteId: contactId,
    tipo: "manual",
    fluxoId,
    texto: null,
    midiaId: null,
    produto: null,
    aoVivo: false,
    comentarioId: null,
    mid: randomUUID(),
    payload: null,
    enviadoEm: agora,
    vars,
  });
  if (r.acao !== "iniciada") return { ok: false, motivo: "nao_iniciou" };
  return { ok: true, execucao: r.execucao, fim: r.fim };
}
