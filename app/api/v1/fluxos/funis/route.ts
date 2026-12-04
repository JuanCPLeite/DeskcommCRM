/**
 * GET /api/v1/fluxos/funis — os funis e as etapas, para o passo "Negócio" escolher onde levar o card.
 * Existe porque a rota de funis exige escopo próprio e o editor de fluxos precisa só do nome e do tipo da etapa.
 */
import { randomUUID } from "node:crypto";
import type { NextResponse } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { funisDoFluxoDaOrg } from "@/lib/fluxos/funis";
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
  const r = await funisDoFluxoDaOrg(createAdminClient(), authz.org.orgId);
  if (!r.ok) {
    logger.warn("[fluxos] não deu para listar os funis", { organization_id: authz.org.orgId, codigo: r.codigo });
    return fail("internal_error", t("Não foi possível carregar os funis."), 500, { requestId, headers });
  }
  return ok({ funis: r.funis }, { requestId, headers });
}
