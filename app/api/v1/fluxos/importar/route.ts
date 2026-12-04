/**
 * POST /api/v1/fluxos/importar — cria um fluxo em rascunho a partir de um JSON exportado: { fluxo }.
 * Arquivo inválido devolve 422 com os problemas e o CAMINHO de cada um; nada é criado.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { lerFluxo } from "@/lib/fluxos/schema";
import { criarFluxo } from "@/lib/fluxos/store";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };
const corpoSchema = z.strictObject({ fluxo: z.unknown() });

export async function POST(req: NextRequest): Promise<NextResponse> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const corpo = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) return fail("validation_failed", t("Esse arquivo não é um fluxo válido."), 400, { requestId, headers });
  const lido = lerFluxo(corpo.data.fluxo);
  if (!lido.ok) return fail("validation_failed", t("Esse arquivo não é um fluxo válido."), 422, { requestId, headers, details: { problemas: lido.problemas } });
  try {
    // A conta do gatilho é da instalação de origem: importado, o gatilho vale para qualquer conta da organização.
    const fluxo = { ...lido.fluxo, gatilhos: lido.fluxo.gatilhos.map((g) => ({ ...g, conta: null })) };
    const { id } = await criarFluxo(createAdminClient(), authz.org.orgId, authz.user.id, fluxo.nome, fluxo);
    void audit({ action: "fluxo.imported", actorUserId: authz.user.id, organizationId: authz.org.orgId, resourceType: "fluxo", resourceId: id, requestId, metadata: { nos: fluxo.nos.length } });
    return ok({ id }, { requestId, headers, status: 201 });
  } catch (err) {
    logger.warn("[fluxos] não deu para importar", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível salvar o fluxo."), 500, { requestId, headers });
  }
}
