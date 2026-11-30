/**
 * O gatilho "Etiqueta adicionada": quando um contato ganha etiqueta (a equipe, uma regra de automação, uma importação),
 * o fluxo cujo gatilho espera aquela etiqueta começa para ele, pelo WhatsApp pronto para envio da organização (o gatilho é livre: não tem "em qual conta").
 *
 * A etiqueta que o PRÓPRIO fluxo coloca não volta como evento (a porta de etiquetar do fluxo grava direto, sem emitir
 * `contact.tag_added`), então um fluxo não dispara a si mesmo nem a outro em laço.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { lerFluxo } from "./schema";
import { gatilhoQueCasa, type EventoDoFluxo } from "./casar";

/** Algum fluxo ativo espera alguma das etiquetas que entraram? O gatilho é livre: não olha conta nenhuma. Puro. */
export function algumFluxoEsperaEtiqueta(fluxos: { publicado: unknown }[], etiquetas: string[]): boolean {
  for (const f of fluxos) {
    const lido = lerFluxo(f.publicado);
    if (!lido.ok) continue;
    for (const g of lido.fluxo.gatilhos) {
      if (g.tipo !== "etiqueta_adicionada") continue;
      if (gatilhoQueCasa({ gatilhos: [g] }, { tipo: "etiqueta_adicionada", texto: "", midiaId: null, produto: null, aoVivo: false, etiquetas })) return true;
    }
  }
  return false;
}

/** Algum fluxo ativo tem um gatilho que casa com este evento? Gatilho livre: não olha conta nenhuma. Puro. */
export function algumFluxoEspera(fluxos: { publicado: unknown }[], evento: EventoDoFluxo): boolean {
  for (const f of fluxos) {
    const lido = lerFluxo(f.publicado);
    if (!lido.ok) continue;
    for (const g of lido.fluxo.gatilhos) {
      if (g.tipo === evento.tipo && gatilhoQueCasa({ gatilhos: [g] }, evento)) return true;
    }
  }
  return false;
}

/** Os fluxos ativos da organização (só o que o gatilho precisa). */
export async function fluxosAtivosDaOrg(db: SupabaseClient, org: string): Promise<{ publicado: unknown }[]> {
  const { data, error } = await db.from("fluxos").select("publicado").eq("organization_id", org).eq("ativo", true).is("archived_at", null);
  if (error) throw new Error(`não deu para listar os fluxos ativos: ${error.code ?? error.message}`);
  return (data ?? []) as { publicado: unknown }[];
}
