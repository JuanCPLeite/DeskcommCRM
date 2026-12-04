/**
 * GET /api/v1/fluxos/:id/execucoes — as últimas execuções do fluxo: quem passou, onde parou e por que falhou.
 * Devolve só ids (contato, nó, execução) e o motivo; o nome da pessoa a tela busca pelo contato.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { lerFluxoDaOrg, listarExecucoes } from "@/lib/fluxos/store";
import { traduzir } from "@/lib/i18n/dicionario";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
  try {
    const db = createAdminClient();
    if (!(await lerFluxoDaOrg(db, authz.org.orgId, id.data))) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
    const lista = await listarExecucoes(db, authz.org.orgId, id.data, 50);
    return ok(
      {
        execucoes: lista.map((e) => ({
          id: e.id,
          estado: e.estado,
          no_atual: e.noAtual,
          motivo: e.motivo,
          contact_id: e.contactId,
          contato_nome: e.contatoNome,
          historico: e.historico,
          iniciada_em: e.createdAt,
          atualizada_em: e.updatedAt,
        })),
      },
      { requestId, headers },
    );
  } catch (err) {
    logger.warn("[fluxos] não deu para listar as execuções", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível carregar as execuções."), 500, { requestId, headers });
  }
}
