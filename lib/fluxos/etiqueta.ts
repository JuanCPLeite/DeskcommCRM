/**
 * O gatilho "Etiqueta adicionada": quando um contato ganha etiqueta (a equipe, uma regra de automação, uma importação),
 * o fluxo cujo gatilho espera aquela etiqueta começa para ele, pelo WhatsApp do número escolhido no gatilho.
 *
 * A etiqueta que o PRÓPRIO fluxo coloca não volta como evento (a porta de etiquetar do fluxo grava direto, sem emitir
 * `contact.tag_added`), então um fluxo não dispara a si mesmo nem a outro em laço.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { lerFluxo } from "./schema";
import { gatilhoQueCasa } from "./casar";

/** Os números de WhatsApp cujo gatilho espera alguma das etiquetas que entraram. Puro. */
export function contasQueEsperamEtiqueta(fluxos: { publicado: unknown }[], etiquetas: string[]): string[] {
  const contas = new Set<string>();
  for (const f of fluxos) {
    const lido = lerFluxo(f.publicado);
    if (!lido.ok) continue;
    for (const g of lido.fluxo.gatilhos) {
      if (g.tipo !== "etiqueta_adicionada" || !g.conta) continue;
      if (gatilhoQueCasa({ gatilhos: [g] }, { tipo: "etiqueta_adicionada", texto: "", midiaId: null, produto: null, aoVivo: false, etiquetas })) contas.add(g.conta);
    }
  }
  return [...contas];
}

/** Os fluxos ativos da organização (só o que o gatilho precisa). */
export async function fluxosAtivosDaOrg(db: SupabaseClient, org: string): Promise<{ publicado: unknown }[]> {
  const { data, error } = await db.from("fluxos").select("publicado").eq("organization_id", org).eq("ativo", true).is("archived_at", null);
  if (error) throw new Error(`não deu para listar os fluxos ativos: ${error.code ?? error.message}`);
  return (data ?? []) as { publicado: unknown }[];
}
