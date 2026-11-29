/**
 * GET /api/v1/fluxos/:id/exportar — o RASCUNHO do fluxo como arquivo JSON, no formato de importar.
 * Sai o desenho (gatilhos, nós, ligações e posições), nunca dado de pessoa nem identificador da conta.
 */
import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { lerFluxo } from "@/lib/fluxos/schema";
import { lerFluxoDaOrg } from "@/lib/fluxos/store";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId });
  const f = await lerFluxoDaOrg(createAdminClient(), authz.org.orgId, id.data);
  if (!f) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId });
  const lido = lerFluxo(f.rascunho);
  if (!lido.ok) return fail("validation_failed", t("O fluxo tem problemas."), 422, { requestId, details: { problemas: lido.problemas } });
  // A conta do gatilho é de ESTA instalação: no arquivo vira "qualquer conta", para o fluxo importar em outra.
  const sem = { ...lido.fluxo, gatilhos: lido.fluxo.gatilhos.map((g) => ({ ...g, conta: null })) };
  const nomeDoArquivo = `${f.nome.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "fluxo"}.json`;
  return new NextResponse(JSON.stringify(sem, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${nomeDoArquivo}"`,
      "Cache-Control": "no-store",
      "X-Request-Id": requestId,
    },
  });
}
