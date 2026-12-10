/**
 * GET /api/v1/pipelines/etapas — os funis da organização com as etapas de cada um (só nome e ordem), para o
 * filtro "Negócio na etapa" do Inbox. Qualquer papel lê: a rota de funis (`manager`) e a de etapas
 * (`manager`) não servem ao atendente, que é quem mais usa o Inbox. Leitura apenas; RLS da organização vale e o
 * filtro por `organization_id` está escrito mesmo assim.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { ok, fail } from "@/lib/api/wrappers";
import { resolveAuthDual } from "@/lib/api/auth-dual";
import { IDIOMA_PADRAO } from "@/lib/i18n/idiomas";
import { traduzir } from "@/lib/i18n/dicionario";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const authz = await resolveAuthDual(req, {
    requestId,
    resource: "pipelines",
    role: "viewer",
    scope: "config:read",
    tokenRole: "admin",
  });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.idioma ?? IDIOMA_PADRAO);

  const [funis, etapas] = await Promise.all([
    authz.supabase
      .from("crm_pipelines")
      .select("id, name, position")
      .eq("organization_id", authz.organizationId)
      .eq("is_archived", false)
      .order("position", { ascending: true }),
    authz.supabase
      .from("crm_stages")
      .select("id, pipeline_id, name, position")
      .eq("organization_id", authz.organizationId)
      .eq("is_archived", false)
      .order("position", { ascending: true }),
  ]);
  if (funis.error || etapas.error) return fail("internal_error", t("Falha ao listar funis."), 500, { requestId });

  const porFunil = new Map<string, { id: string; name: string }[]>();
  for (const e of etapas.data ?? []) {
    const lista = porFunil.get(e.pipeline_id) ?? [];
    lista.push({ id: e.id, name: e.name });
    porFunil.set(e.pipeline_id, lista);
  }
  const data = (funis.data ?? []).map((f) => ({ id: f.id, name: f.name, stages: porFunil.get(f.id) ?? [] }));
  return ok(data, { requestId });
}
