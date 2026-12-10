/**
 * GET  /api/v1/fluxos/pastas — as pastas de Fluxos da organização (id e nome), em ordem alfabética.
 * POST /api/v1/fluxos/pastas — cria uma pasta: { nome }. Nome repetido na organização (sem ligar para caixa) é 409.
 *
 * Papel `manager`, como o resto de Fluxos.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { criarPasta, listarPastas } from "@/lib/fluxos/store";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

const corpoSchema = z.strictObject({ nome: z.string().trim().min(1).max(60) });

export async function GET(): Promise<NextResponse> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  try {
    return ok({ pastas: await listarPastas(createAdminClient(), authz.org.orgId) }, { requestId, headers });
  } catch (err) {
    logger.warn("[fluxos] não deu para listar pastas", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível carregar as pastas."), 500, { requestId, headers });
  }
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const corpo = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) return fail("validation_failed", t("Dê um nome à pasta (até 60 caracteres)."), 400, { requestId, headers });
  try {
    const r = await criarPasta(createAdminClient(), authz.org.orgId, authz.user.id, corpo.data.nome);
    if (r === "duplicada") return fail("pasta_duplicada", t("Já existe uma pasta com esse nome."), 409, { requestId, headers });
    void audit({ action: "fluxo.pasta_created", actorUserId: authz.user.id, organizationId: authz.org.orgId, resourceType: "fluxo_pasta", resourceId: r.id, requestId, metadata: { nome: corpo.data.nome } });
    return ok({ id: r.id }, { requestId, headers, status: 201 });
  } catch (err) {
    logger.warn("[fluxos] não deu para criar a pasta", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível salvar a pasta."), 500, { requestId, headers });
  }
}
