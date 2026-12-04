/**
 * GET    /api/v1/fluxos/:id — o fluxo (rascunho e o que está publicado).
 * PATCH  /api/v1/fluxos/:id — grava o RASCUNHO que o canvas editou: { fluxo } (o JSON do formato).
 * DELETE /api/v1/fluxos/:id — arquiva (desliga e some da lista; o histórico de quem passou fica).
 *
 * O rascunho precisa ter a FORMA certa (`lerFluxo`), mas pode estar pela metade: ligação solta e nó que
 * ninguém alcança só são cobrados na publicação.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { lerFluxo } from "@/lib/fluxos/schema";
import { arquivar, lerFluxoDaOrg, salvarRascunho } from "@/lib/fluxos/store";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };
type Ctx = { params: Promise<{ id: string }> };
const idSchema = z.string().uuid();

const corpoSchema = z.strictObject({ fluxo: z.unknown() });

export async function GET(_req: NextRequest, { params }: Ctx): Promise<NextResponse> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
  try {
    const f = await lerFluxoDaOrg(createAdminClient(), authz.org.orgId, id.data);
    if (!f) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
    return ok(
      { id: f.id, nome: f.nome, ativo: f.ativo, versao: f.versao, rascunho: f.rascunho, publicado: f.publicado, publicado_em: f.publicadoEm },
      { requestId, headers },
    );
  } catch (err) {
    logger.warn("[fluxos] não deu para ler", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível carregar os fluxos."), 500, { requestId, headers });
  }
}

export async function PATCH(req: NextRequest, { params }: Ctx): Promise<NextResponse> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
  const corpo = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) return fail("validation_failed", t("Confira os dados do fluxo."), 400, { requestId, headers });
  const lido = lerFluxo(corpo.data.fluxo);
  if (!lido.ok) return fail("validation_failed", t("O fluxo tem problemas."), 422, { requestId, headers, details: { problemas: lido.problemas } });
  try {
    const gravou = await salvarRascunho(createAdminClient(), authz.org.orgId, id.data, lido.fluxo, lido.fluxo.nome);
    if (!gravou) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
    void audit({ action: "fluxo.updated", actorUserId: authz.user.id, organizationId: authz.org.orgId, resourceType: "fluxo", resourceId: id.data, requestId, metadata: { nos: lido.fluxo.nos.length } });
    return ok({ id: id.data }, { requestId, headers });
  } catch (err) {
    logger.warn("[fluxos] não deu para salvar", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível salvar o fluxo."), 500, { requestId, headers });
  }
}

export async function DELETE(_req: NextRequest, { params }: Ctx): Promise<NextResponse> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
  try {
    const db = createAdminClient();
    if (!(await lerFluxoDaOrg(db, authz.org.orgId, id.data))) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
    await arquivar(db, authz.org.orgId, id.data);
    void audit({ action: "fluxo.archived", actorUserId: authz.user.id, organizationId: authz.org.orgId, resourceType: "fluxo", resourceId: id.data, requestId });
    return ok({ id: id.data }, { requestId, headers });
  } catch (err) {
    logger.warn("[fluxos] não deu para arquivar", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível salvar o fluxo."), 500, { requestId, headers });
  }
}
