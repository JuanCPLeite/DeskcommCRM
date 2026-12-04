/** Os funis da organização com as etapas, para o passo "Negócio" escolher onde levar o card. Só leitura. */
import type { SupabaseClient } from "@supabase/supabase-js";

export interface EtapaDoFunil {
  id: string;
  nome: string;
  /** `ganho` e `perdido` fecham o negócio; `aberta` só o move. */
  tipo: "aberta" | "ganho" | "perdido";
}
export interface FunilDoFluxo {
  id: string;
  nome: string;
  etapas: EtapaDoFunil[];
}

export async function funisDoFluxoDaOrg(db: SupabaseClient, org: string): Promise<{ ok: true; funis: FunilDoFluxo[] } | { ok: false; codigo: string }> {
  const { data: funis, error } = await db.from("crm_pipelines").select("id, name").eq("organization_id", org).eq("is_archived", false).order("position", { ascending: true });
  if (error) return { ok: false, codigo: error.code ?? "pipelines" };
  const { data: etapas, error: erroEtapas } = await db
    .from("crm_stages")
    .select("id, name, pipeline_id, is_won, is_lost")
    .eq("organization_id", org)
    .eq("is_archived", false)
    .order("position", { ascending: true });
  if (erroEtapas) return { ok: false, codigo: erroEtapas.code ?? "stages" };
  const porFunil = new Map<string, EtapaDoFunil[]>();
  for (const e of (etapas ?? []) as { id: string; name: string; pipeline_id: string; is_won: boolean; is_lost: boolean }[]) {
    const lista = porFunil.get(e.pipeline_id) ?? [];
    lista.push({ id: e.id, nome: e.name, tipo: e.is_won ? "ganho" : e.is_lost ? "perdido" : "aberta" });
    porFunil.set(e.pipeline_id, lista);
  }
  return { ok: true, funis: ((funis ?? []) as { id: string; name: string }[]).map((f) => ({ id: f.id, nome: f.name, etapas: porFunil.get(f.id) ?? [] })) };
}
