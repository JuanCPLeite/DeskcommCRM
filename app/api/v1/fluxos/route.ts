/**
 * GET  /api/v1/fluxos — a lista de fluxos da organização (nome, estado, versão, última edição).
 * POST /api/v1/fluxos — cria um fluxo em rascunho: { nome }.
 *
 * Papel `manager`: fluxo responde a clientes em nome da empresa. O rascunho nasce com um gatilho de
 * comentário sem palavras e nenhum passo; o canvas o completa.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { criarFluxo, listarFluxos } from "@/lib/fluxos/store";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

const corpoSchema = z.strictObject({ nome: z.string().trim().min(1).max(80) });

export async function GET(): Promise<NextResponse> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  try {
    const fluxos = await listarFluxos(createAdminClient(), authz.org.orgId);
    return ok(
      {
        fluxos: fluxos.map((f) => ({
          id: f.id,
          nome: f.nome,
          ativo: f.ativo,
          versao: f.versao,
          publicado: f.publicado !== null,
          publicado_em: f.publicadoEm,
          atualizado_em: f.updatedAt,
        })),
      },
      { requestId, headers },
    );
  } catch (err) {
    logger.warn("[fluxos] não deu para listar", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível carregar os fluxos."), 500, { requestId, headers });
  }
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const parsed = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("validation_failed", t("Confira os dados do fluxo."), 400, { requestId, headers });

  const nome = parsed.data.nome;
  const rascunho = {
    versao: 1,
    nome,
    gatilhos: [{ id: "g1", tipo: "comentario", palavras: [], modo: "qualquer" }],
    nos: [],
    ligacoes: [],
  };
  try {
    const { id } = await criarFluxo(createAdminClient(), authz.org.orgId, authz.user.id, nome, rascunho);
    void audit({ action: "fluxo.created", actorUserId: authz.user.id, organizationId: authz.org.orgId, resourceType: "fluxo", resourceId: id, requestId, metadata: { nome } });
    return ok({ id }, { requestId, headers, status: 201 });
  } catch (err) {
    logger.warn("[fluxos] não deu para criar", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível salvar o fluxo."), 500, { requestId, headers });
  }
}
