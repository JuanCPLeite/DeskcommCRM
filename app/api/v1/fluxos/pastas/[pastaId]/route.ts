/**
 * PATCH  /api/v1/fluxos/pastas/:pastaId — renomeia a pasta: { nome }.
 * DELETE /api/v1/fluxos/pastas/:pastaId — apaga a pasta; os fluxos dela voltam para "sem pasta" (nenhum fluxo é apagado).
 *
 * Papel `manager`, como o resto de Fluxos.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { apagarPasta, renomearPasta } from "@/lib/fluxos/store";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

const corpoSchema = z.strictObject({ nome: z.string().trim().min(1).max(60) });
type Ctx = { params: Promise<{ pastaId: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx): Promise<NextResponse> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const pastaIdLido = z.string().uuid().safeParse((await params).pastaId);
  if (!pastaIdLido.success) return fail("not_found", t("Pasta não encontrada."), 404, { requestId, headers });
  const pastaId = pastaIdLido.data;
  const corpo = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) return fail("validation_failed", t("Dê um nome à pasta (até 60 caracteres)."), 400, { requestId, headers });
  try {
    const r = await renomearPasta(createAdminClient(), authz.org.orgId, pastaId, corpo.data.nome);
    if (r === "nao_encontrada") return fail("not_found", t("Pasta não encontrada."), 404, { requestId, headers });
    if (r === "duplicada") return fail("pasta_duplicada", t("Já existe uma pasta com esse nome."), 409, { requestId, headers });
    void audit({ action: "fluxo.pasta_renamed", actorUserId: authz.user.id, organizationId: authz.org.orgId, resourceType: "fluxo_pasta", resourceId: pastaId, requestId, metadata: { nome: corpo.data.nome } });
    return ok({ id: pastaId }, { requestId, headers });
  } catch (err) {
    logger.warn("[fluxos] não deu para renomear a pasta", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível salvar a pasta."), 500, { requestId, headers });
  }
}

export async function DELETE(_req: NextRequest, { params }: Ctx): Promise<NextResponse> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const pastaIdLido = z.string().uuid().safeParse((await params).pastaId);
  if (!pastaIdLido.success) return fail("not_found", t("Pasta não encontrada."), 404, { requestId, headers });
  const pastaId = pastaIdLido.data;
  try {
    const apagou = await apagarPasta(createAdminClient(), authz.org.orgId, pastaId);
    if (!apagou) return fail("not_found", t("Pasta não encontrada."), 404, { requestId, headers });
    void audit({ action: "fluxo.pasta_deleted", actorUserId: authz.user.id, organizationId: authz.org.orgId, resourceType: "fluxo_pasta", resourceId: pastaId, requestId });
    return ok({ id: pastaId }, { requestId, headers });
  } catch (err) {
    logger.warn("[fluxos] não deu para apagar a pasta", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível apagar a pasta."), 500, { requestId, headers });
  }
}
