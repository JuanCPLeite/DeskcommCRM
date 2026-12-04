/**
 * GET /api/v1/fluxos/:id/contadores — o contador de cada gatilho e de cada node (e o total, em "*"): quantas
 * pessoas entraram, passaram, estão paradas ali agora e falharam. Lê TODAS as execuções do fluxo (até o teto);
 * `truncado` avisa quando o número é "pelo menos".
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { gatilhoIdsDaLinha } from "@/lib/fluxos/relatorio-db";
import { contadoresDoFluxo, lerFluxoDaOrg } from "@/lib/fluxos/store";
import { traduzir } from "@/lib/i18n/dicionario";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
  try {
    const db = createAdminClient();
    const fluxo = await lerFluxoDaOrg(db, authz.org.orgId, id.data);
    if (!fluxo) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
    return ok(await contadoresDoFluxo(db, authz.org.orgId, id.data, gatilhoIdsDaLinha(fluxo)), { requestId, headers });
  } catch (err) {
    logger.warn("[fluxos] não deu para contar", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível carregar as execuções."), 500, { requestId, headers });
  }
}
