/**
 * POST /api/v1/fluxos/:id/mover — põe o fluxo numa pasta: { pasta_id: uuid } ou tira de qualquer pasta: { pasta_id: null }.
 * A pasta precisa ser desta organização (404 `pasta_nao_encontrada` senão). Mover não toca no que está publicado.
 *
 * Papel `manager`, como o resto de Fluxos.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { moverFluxo } from "@/lib/fluxos/store";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

const corpoSchema = z.strictObject({ pasta_id: z.string().uuid().nullable() });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const fluxoIdLido = z.string().uuid().safeParse((await params).id);
  if (!fluxoIdLido.success) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
  const fluxoId = fluxoIdLido.data;
  const corpo = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) return fail("validation_failed", t("Confira os dados do fluxo."), 400, { requestId, headers });
  try {
    const r = await moverFluxo(createAdminClient(), authz.org.orgId, fluxoId, corpo.data.pasta_id);
    if (r === "fluxo_nao_encontrado") return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
    if (r === "pasta_nao_encontrada") return fail("pasta_nao_encontrada", t("Pasta não encontrada."), 404, { requestId, headers });
    void audit({ action: "fluxo.moved", actorUserId: authz.user.id, organizationId: authz.org.orgId, resourceType: "fluxo", resourceId: fluxoId, requestId, metadata: { pasta_id: corpo.data.pasta_id } });
    return ok({ id: fluxoId }, { requestId, headers });
  } catch (err) {
    logger.warn("[fluxos] não deu para mover", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível salvar o fluxo."), 500, { requestId, headers });
  }
}
