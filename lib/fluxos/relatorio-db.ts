/**
 * O que o relatório precisa do banco além das execuções: o nome de quem passou e a ficha completa de uma
 * pessoa. Só o servidor chama isto, com o admin client, e por isso TODA consulta leva `organization_id`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { PessoaDoRelatorio } from "./relatorio";
import type { LinhaDeFluxo } from "./store";

/** Os ids de gatilho do fluxo, do rascunho e do publicado: a execução guarda o id do gatilho da versão em que nasceu. */
export function gatilhoIdsDaLinha(linha: Pick<LinhaDeFluxo, "rascunho" | "publicado">): string[] {
  const ids = new Set<string>();
  for (const fonte of [linha.rascunho, linha.publicado]) {
    const gatilhos = (fonte as { gatilhos?: { id?: unknown }[] } | null)?.gatilhos;
    if (Array.isArray(gatilhos)) for (const g of gatilhos) if (typeof g.id === "string") ids.add(g.id);
  }
  return [...ids];
}

export interface PessoaComNome extends PessoaDoRelatorio {
  nome: string | null;
  usuario: string | null;
}

const LOTE = 200;
/** Com busca por nome é preciso o nome de todos; este teto impede a busca de virar varredura da base inteira. */
const TETO_DA_BUSCA = 5000;

async function nomesDe(db: SupabaseClient, org: string, ids: string[]): Promise<Map<string, { nome: string | null; usuario: string | null }>> {
  const mapa = new Map<string, { nome: string | null; usuario: string | null }>();
  for (let i = 0; i < ids.length; i += LOTE) {
    const { data, error } = await db
      .from("contacts")
      .select("id, name, display_name")
      .eq("organization_id", org)
      .in("id", ids.slice(i, i + LOTE));
    if (error) throw new Error(`Não foi possível ler os contatos: ${error.code ?? error.message}`);
    for (const c of (data ?? []) as { id: string; name?: string | null; display_name?: string | null }[]) {
      mapa.set(c.id, { nome: c.name ?? null, usuario: c.display_name ? c.display_name.replace(/^@/, "") : null });
    }
  }
  return mapa;
}

/**
 * Põe o nome nas pessoas. Sem busca, só as `limite` primeiras precisam de nome. Com busca, o nome de todas
 * (até o teto) decide quem fica.
 */
export async function comNomes(
  db: SupabaseClient,
  org: string,
  pessoas: PessoaDoRelatorio[],
  opcoes: { busca: string | null; limite: number },
): Promise<{ pessoas: PessoaComNome[]; total: number }> {
  const termo = opcoes.busca?.trim().toLowerCase() || null;
  const candidatas = termo ? pessoas.slice(0, TETO_DA_BUSCA) : pessoas.slice(0, opcoes.limite);
  const nomes = await nomesDe(
    db,
    org,
    candidatas.map((p) => p.contactId),
  );
  let lista: PessoaComNome[] = candidatas.map((p) => ({ ...p, nome: nomes.get(p.contactId)?.nome ?? null, usuario: nomes.get(p.contactId)?.usuario ?? null }));
  if (termo) lista = lista.filter((p) => `${p.nome ?? ""} ${p.usuario ?? ""}`.toLowerCase().includes(termo));
  return { pessoas: lista.slice(0, opcoes.limite), total: termo ? lista.length : pessoas.length };
}

/**
 * Os campos do contato que a ficha mostra: tudo o que a tela do contato mostra, MENOS o CPF cifrado (que a
 * tela do contato só abre por ação própria e auditada).
 */
const CAMPOS_DA_FICHA =
  "id, name, display_name, address_book_name, email, phone_number, birthdate, contact_type, is_blocked, ai_opt_out, zip_code, street, number, complement, district, city, state, consent, tags, source, source_metadata, custom_fields, created_at, updated_at, last_activity_at, first_service_at";

export async function fichaDoContato(db: SupabaseClient, org: string, contactId: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await db.from("contacts").select(CAMPOS_DA_FICHA).eq("organization_id", org).eq("id", contactId).maybeSingle();
  if (error) throw new Error(`Não foi possível ler o contato: ${error.code ?? error.message}`);
  return (data as Record<string, unknown> | null) ?? null;
}
