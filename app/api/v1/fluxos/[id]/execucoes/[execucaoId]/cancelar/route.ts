/**
 * POST /api/v1/fluxos/:id/execucoes/:execucaoId/cancelar — encerra uma execução que está esperando (ou rodando), sem mandar
 * mais nada. Execução que já terminou não muda.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { cancelarExecucao } from "@/lib/fluxos/store";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string; execucaoId: string }> }): Promise<NextResponse> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const ids = z.object({ id: z.string().uuid(), execucaoId: z.string().uuid() }).safeParse(await params);
  if (!ids.success) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
  try {
    const cancelou = await cancelarExecucao(createAdminClient(), authz.org.orgId, ids.data.id, ids.data.execucaoId);
    if (!cancelou) return fail("not_found", t("Só dá para cancelar uma execução que ainda está em andamento."), 404, { requestId, headers });
    void audit({ action: "fluxo.execucao_cancelada", actorUserId: authz.user.id, organizationId: authz.org.orgId, resourceType: "fluxo_execucao", resourceId: ids.data.execucaoId, requestId });
    return ok({ id: ids.data.execucaoId }, { requestId, headers });
  } catch (err) {
    logger.warn("[fluxos] não deu para cancelar", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível cancelar a execução."), 500, { requestId, headers });
  }
}
