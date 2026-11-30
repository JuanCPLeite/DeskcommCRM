/**
 * GET /api/v1/fluxos/contas — as contas do Instagram e os números de WhatsApp conectados, para o gatilho escolher em qual
 * deles vale.
 *
 * Existe porque a rota de Conexões exige `admin` e o fluxo é de `manager`. Devolve só o id da conta e o nome, nunca token
 * nem situação do webhook.
 */
import { randomUUID } from "node:crypto";
import type { NextResponse } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { contasDoFluxoDaOrg } from "@/lib/fluxos/contas";
import { traduzir } from "@/lib/i18n/dicionario";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

export async function GET(): Promise<NextResponse> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const r = await contasDoFluxoDaOrg(createAdminClient(), authz.org.orgId);
  if (!r.ok) {
    logger.warn("[fluxos] não deu para listar as contas", { organization_id: authz.org.orgId, codigo: r.codigo });
    return fail("internal_error", t("Não foi possível carregar as contas conectadas."), 500, { requestId, headers });
  }
  return ok({ contas: r.contas }, { requestId, headers });
}
