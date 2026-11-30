/**
 * POST /api/v1/fluxos/:id/publicar — valida o grafo inteiro e publica o rascunho (sobe a versão).
 * Grafo com problema devolve 422 com a lista, em frases para a tela mostrar; nada é publicado.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { problemasDeCanal } from "@/lib/fluxos/canais";
import { contasDoFluxoDaOrg } from "@/lib/fluxos/contas";
import { lerFluxo } from "@/lib/fluxos/schema";
import { lerFluxoDaOrg, publicar } from "@/lib/fluxos/store";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
  try {
    const db = createAdminClient();
    // O canal do gatilho decide o que os passos podem fazer: passo que falharia sempre não vai ao ar.
    const atual = await lerFluxoDaOrg(db, authz.org.orgId, id.data);
    const rascunho = atual ? lerFluxo(atual.rascunho) : null;
    if (rascunho?.ok) {
      const contas = await contasDoFluxoDaOrg(db, authz.org.orgId);
      const doCanal = contas.ok ? problemasDeCanal(rascunho.fluxo, contas.contas) : [];
      if (doCanal.length > 0) return fail("validation_failed", t("O fluxo tem problemas."), 422, { requestId, headers, details: { problemas: doCanal } });
    }
    const r = await publicar(db, authz.org.orgId, id.data);
    if (!r.ok) {
      const naoAchou = r.problemas.length === 1 && r.problemas[0] === "fluxo não encontrado";
      return naoAchou
        ? fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers })
        : fail("validation_failed", t("O fluxo tem problemas."), 422, { requestId, headers, details: { problemas: r.problemas } });
    }
    void audit({ action: "fluxo.published", actorUserId: authz.user.id, organizationId: authz.org.orgId, resourceType: "fluxo", resourceId: id.data, requestId, metadata: { versao: r.versao } });
    return ok({ id: id.data, versao: r.versao }, { requestId, headers });
  } catch (err) {
    logger.warn("[fluxos] não deu para publicar", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível salvar o fluxo."), 500, { requestId, headers });
  }
}
