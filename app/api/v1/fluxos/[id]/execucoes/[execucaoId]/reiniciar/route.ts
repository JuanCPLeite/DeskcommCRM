/**
 * POST /api/v1/fluxos/:id/execucoes/:execucaoId/reiniciar — tenta de novo uma execução que FALHOU, depois do ajuste
 * no fluxo: repete o passo em que ela parou (com o fluxo publicado de agora) e segue dali.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { acordarExecucao } from "@/lib/channels/meta-social/fluxos-ligacao";
import { reabrirParaRepetir } from "@/lib/fluxos/store";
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
  const p = await params;
  const ids = z.object({ id: z.string().uuid(), execucaoId: z.string().uuid() }).safeParse(p);
  if (!ids.success) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
  try {
    const db = createAdminClient();
    const exec = await reabrirParaRepetir(db, authz.org.orgId, ids.data.id, ids.data.execucaoId);
    if (!exec) return fail("not_found", t("Só dá para tentar de novo uma execução que falhou."), 404, { requestId, headers });
    const r = await acordarExecucao(db, exec, "repetir");
    void audit({ action: "fluxo.execucao_reiniciada", actorUserId: authz.user.id, organizationId: authz.org.orgId, resourceType: "fluxo_execucao", resourceId: exec.id, requestId });
    return ok({ id: exec.id, fim: r?.fim ?? null, motivo: r?.motivo ?? null }, { requestId, headers });
  } catch (err) {
    logger.warn("[fluxos] não deu para reiniciar", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível salvar o fluxo."), 500, { requestId, headers });
  }
}
