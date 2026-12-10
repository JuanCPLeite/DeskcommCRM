/**
 * POST /api/v1/fluxos/:id/duplicar — cria uma cópia do fluxo: { nome }. A cópia nasce em rascunho e desligada.
 *
 * Papel `manager`, como o resto de Fluxos. A cópia leva o rascunho do original; nada dela roda até ser publicada.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { duplicarFluxo } from "@/lib/fluxos/store";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };
const corpoSchema = z.strictObject({ nome: z.string().trim().min(1).max(80) });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
  const corpo = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) return fail("validation_failed", t("Dê um nome ao fluxo (até 80 caracteres)."), 400, { requestId, headers });
  try {
    const copia = await duplicarFluxo(createAdminClient(), authz.org.orgId, authz.user.id, id.data, corpo.data.nome);
    if (!copia) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
    void audit({ action: "fluxo.duplicated", actorUserId: authz.user.id, organizationId: authz.org.orgId, resourceType: "fluxo", resourceId: copia.id, requestId, metadata: { origem: id.data, nome: corpo.data.nome } });
    return ok({ id: copia.id }, { requestId, headers, status: 201 });
  } catch (err) {
    logger.warn("[fluxos] não deu para duplicar", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível salvar o fluxo."), 500, { requestId, headers });
  }
}
