/**
 * A tabela `contact_field_definitions`: a fonte das definições de campo do CONTATO.
 *
 * Cada linha guarda uma `CustomFieldDef` inteira em `definicao` (jsonb) — o mesmo
 * formato do `pipeline.settings.fields`, para que as réguas existentes leiam
 * as duas fontes sem tradução. Toda consulta filtra `organization_id` na mão: o
 * chamador usa o admin client, que ignora a RLS.
 *
 * A leitura é defensiva: a linha com `definicao` malformada é PULADA, nunca
 * derruba a lista (o jsonb é livre e já recebeu lixo de outras fontes).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { customFieldSchema, type CustomFieldDef } from "@/lib/schemas/settings";

const TABELA = "contact_field_definitions";

/**
 * `padrao` e `mensagem_padrao` em branco NUNCA são gravados: um `padrao` vazio
 * FECHA o campo (`padrao_invalido`, lib/leads/padrao-do-campo.ts) e uma mensagem
 * vazia é só ruído. Em branco quer dizer "sem" — a chave sai da definição.
 */
function semBrancos<T extends Record<string, unknown>>(def: T): T {
  const out: Record<string, unknown> = { ...def };
  for (const k of ["padrao", "mensagem_padrao"]) {
    const v = out[k];
    if (v === null || (typeof v === "string" && v.trim() === "")) delete out[k];
  }
  return out as T;
}

function lerDefinicao(bruto: unknown): CustomFieldDef | null {
  const r = customFieldSchema.safeParse(bruto);
  return r.success ? r.data : null;
}

/** As definições da organização, ordenadas por `position`; linha inválida é pulada. */
export async function listarDefinicoes(
  db: SupabaseClient,
  org: string,
): Promise<CustomFieldDef[]> {
  const { data, error } = await db
    .from(TABELA)
    .select("definicao, position")
    .eq("organization_id", org)
    .order("position", { ascending: true });
  if (error) throw new Error(`Failed to list contact field definitions: ${error.message}`);
  const out: CustomFieldDef[] = [];
  for (const linha of (data ?? []) as Array<{ definicao?: unknown }>) {
    const def = lerDefinicao(linha?.definicao);
    if (def) out.push(def);
  }
  return out;
}

/** Cria a definição (escopo `contato` forçado, `position` = próximo inteiro). */
export async function criarDefinicao(
  db: SupabaseClient,
  org: string,
  def: CustomFieldDef,
): Promise<{ ok: true; def: CustomFieldDef } | { ok: false; motivo: "chave_repetida" }> {
  const definicao = customFieldSchema.parse(semBrancos({ ...def, escopo: "contato" }));

  const { data: ultima, error: erroPosicao } = await db
    .from(TABELA)
    .select("position")
    .eq("organization_id", org)
    .order("position", { ascending: false })
    .limit(1);
  if (erroPosicao) throw new Error(`Failed to read position: ${erroPosicao.message}`);
  const maior = (ultima as Array<{ position?: number }> | null)?.[0]?.position;
  const position = typeof maior === "number" ? maior + 1 : 0;

  const { error } = await db
    .from(TABELA)
    .insert({ organization_id: org, key: definicao.key, position, definicao });
  if (error) {
    if (error.code === "23505") return { ok: false, motivo: "chave_repetida" };
    throw new Error(`Failed to create contact field definition: ${error.message}`);
  }
  return { ok: true, def: definicao };
}

/** As chaves que um PATCH pode pedir para REMOVER da definição (`null` no corpo). */
export type ChaveRemovivel = "padrao" | "mensagem_padrao" | "options";

/**
 * Atualiza a definição. A `key` não muda (é a identidade e a chave em
 * `contacts.custom_fields`). `remover` tira a chave da definição: o merge
 * `{...base, ...parcial}` sozinho nunca apaga nada, e JSON não carrega `undefined`.
 */
export async function atualizarDefinicao(
  db: SupabaseClient,
  org: string,
  key: string,
  parcial: Partial<CustomFieldDef>,
  remover: readonly ChaveRemovivel[] = [],
): Promise<CustomFieldDef | null> {
  const { data: atual, error: erroLeitura } = await db
    .from(TABELA)
    .select("definicao")
    .eq("organization_id", org)
    .eq("key", key)
    .maybeSingle();
  if (erroLeitura) throw new Error(`Failed to read contact field definition: ${erroLeitura.message}`);
  if (!atual) return null;

  const base = lerDefinicao((atual as { definicao?: unknown }).definicao);
  // Linha com `definicao` corrompida: não há o que mesclar, e lançar ZodError aqui seria 500.
  if (!base) return null;
  const mesclada: Record<string, unknown> = semBrancos({ ...base, ...parcial, key, escopo: "contato" });
  for (const k of remover) delete mesclada[k];
  const definicao = customFieldSchema.parse(mesclada);
  const { error } = await db
    .from(TABELA)
    .update({ definicao, updated_at: new Date().toISOString() })
    .eq("organization_id", org)
    .eq("key", key);
  if (error) throw new Error(`Failed to update contact field definition: ${error.message}`);
  return definicao;
}

/** Remove a definição. Não toca `contacts.custom_fields`: os valores gravados ficam. */
export async function excluirDefinicao(
  db: SupabaseClient,
  org: string,
  key: string,
): Promise<boolean> {
  const { data, error } = await db
    .from(TABELA)
    .delete()
    .eq("organization_id", org)
    .eq("key", key)
    .select("id");
  if (error) throw new Error(`Failed to delete contact field definition: ${error.message}`);
  return Array.isArray(data) && data.length > 0;
}
