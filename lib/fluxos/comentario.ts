/**
 * O passo "Comentário no negócio" dos Fluxos: uma nota na linha do tempo do negócio aberto do contato, com o texto que
 * quem montou o fluxo escreveu (variáveis já preenchidas). Usa a MESMA porta da nota do produto (`emitLeadActivity`,
 * tipo `note`), então aparece na ficha do negócio como as outras notas, com o fluxo como origem.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { emitLeadActivity } from "@/lib/leads/activity-emitter";

export async function comentarNoNegocio(db: SupabaseClient, org: string, contactId: string, execucaoId: string, texto: string): Promise<string> {
  const nota = texto.trim().slice(0, 500);
  if (nota === "") throw new Error("o comentário ficou vazio: escreva o texto no passo");
  const { data, error } = await db
    .from("crm_leads")
    .select("id")
    .eq("organization_id", org)
    .eq("contact_id", contactId)
    .eq("status", "open")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`não deu para achar o negócio: ${error.code ?? error.message}`);
  if (!data) throw new Error("sem_negocio_aberto: o contato não tem negócio aberto para receber o comentário");
  const leadId = (data as { id: string }).id;
  const r = await emitLeadActivity(db, {
    organizationId: org,
    leadId,
    contactId,
    type: "note",
    sourceModule: "fluxo",
    sourceId: execucaoId,
    actor: { type: "webhook_source", id: execucaoId },
    reason: nota,
  });
  if (!r.ok) throw new Error(`não deu para gravar o comentário: ${r.error ?? "erro"}`);
  return `comentario:${leadId}`;
}
