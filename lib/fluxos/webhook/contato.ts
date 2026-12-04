/**
 * Quem é o contato de uma chamada de webhook: acha pelo TELEFONE (já padronizado, com as duas grafias do nono dígito),
 * depois pelo e-mail; se não existe e há como identificar, cria. Sem telefone nem e-mail não há contato a inventar.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { createContactHandler } from "@/app/api/v1/contacts/_handler";
import { encontrarContatoPorTelefone } from "@/lib/channels/contato-por-telefone";
import { normalizePhoneBR } from "@/lib/channels/phone-variants";

export type ContatoDoWebhook =
  | { ok: true; contactId: string; criado: boolean }
  | { ok: false; motivo: "sem_identificador" | "telefone_invalido" | "nao_foi_possivel_criar" };

export async function resolverContatoDoWebhook(
  db: SupabaseClient,
  organizationId: string,
  valores: { telefone?: string; email?: string; nome?: string },
  fluxoId: string,
): Promise<ContatoDoWebhook> {
  const bruto = valores.telefone?.trim();
  const telefone = bruto ? normalizePhoneBR(bruto.startsWith("+") ? bruto : `+${bruto.replace(/\D/g, "")}`) ?? normalizePhoneBR(bruto) : null;
  const email = valores.email?.trim().toLowerCase() || null;
  if (!telefone && !email) return { ok: false, motivo: bruto ? "telefone_invalido" : "sem_identificador" };

  if (telefone) {
    const achado = await encontrarContatoPorTelefone(db, organizationId, telefone);
    if (achado) return { ok: true, contactId: achado.id, criado: false };
  }
  if (email) {
    const { data } = await db.from("contacts").select("id").eq("organization_id", organizationId).ilike("email", email).is("is_merged_into", null).limit(1).maybeSingle();
    const id = (data as { id?: string } | null)?.id;
    if (id) return { ok: true, contactId: id, criado: false };
  }
  try {
    const criado = await createContactHandler(
      db as Parameters<typeof createContactHandler>[0],
      { organization_id: organizationId, actor: { type: "webhook_source", id: fluxoId }, requestId: `fluxo-webhook:${fluxoId}` } as Parameters<typeof createContactHandler>[1],
      { name: valores.nome?.trim() || undefined, phone_number: telefone ?? undefined, email: email ?? undefined } as Parameters<typeof createContactHandler>[2],
    );
    const id = (criado as { contact?: { id?: string }; id?: string }).contact?.id ?? (criado as { id?: string }).id;
    return id ? { ok: true, contactId: id, criado: true } : { ok: false, motivo: "nao_foi_possivel_criar" };
  } catch {
    return { ok: false, motivo: "nao_foi_possivel_criar" };
  }
}
