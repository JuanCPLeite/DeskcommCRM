/**
 * POST /api/v1/fluxos/:id/ativar — liga ou desliga o fluxo: { ativo: boolean }.
 * Ligar exige um fluxo PUBLICADO (409 `sem_publicado` se não houver). Desligar não apaga as execuções que já
 * estão esperando: quando a pessoa responder, a execução é cancelada com o motivo `fluxo_desativado`.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { definirAtivo } from "@/lib/fluxos/store";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };
const corpoSchema = z.strictObject({ ativo: z.boolean() });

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
  if (!corpo.success) return fail("validation_failed", t("Confira os dados do fluxo."), 400, { requestId, headers });
  try {
    const r = await definirAtivo(createAdminClient(), authz.org.orgId, id.data, corpo.data.ativo);
    if (r === "nao_encontrado") return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
    if (r === "sem_publicado") return fail("sem_publicado", t("Publique o fluxo antes de ativá-lo."), 409, { requestId, headers });
    void audit({
      action: corpo.data.ativo ? "fluxo.activated" : "fluxo.deactivated",
      actorUserId: authz.user.id,
      organizationId: authz.org.orgId,
      resourceType: "fluxo",
      resourceId: id.data,
      requestId,
    });
    return ok({ id: id.data, ativo: corpo.data.ativo }, { requestId, headers });
  } catch (err) {
    logger.warn("[fluxos] não deu para mudar o estado", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível salvar o fluxo."), 500, { requestId, headers });
  }
}
