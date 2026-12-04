/**
 * GET /api/v1/fluxos/:id/pessoas/:contactId — a ficha de quem passou pelo fluxo: todos os campos do contato e
 * cada passagem dele por ESTE fluxo (por onde foi, onde parou, por que falhou, as variáveis que o fluxo usou).
 * Só leitura, papel `manager`, e sempre dentro da organização: nem o contato nem as execuções de outra
 * organização aparecem, mesmo com o id certo.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { variaveisVisiveis } from "@/lib/fluxos/relatorio";
import { fichaDoContato } from "@/lib/fluxos/relatorio-db";
import { lerFluxoDaOrg, listarExecucoesDoContato } from "@/lib/fluxos/store";
import { traduzir } from "@/lib/i18n/dicionario";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string; contactId: string }> }): Promise<NextResponse> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const p = await params;
  const id = z.string().uuid().safeParse(p.id);
  const contactId = z.string().uuid().safeParse(p.contactId);
  if (!id.success || !contactId.success) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
  try {
    const db = createAdminClient();
    if (!(await lerFluxoDaOrg(db, authz.org.orgId, id.data))) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
    const contato = await fichaDoContato(db, authz.org.orgId, contactId.data);
    if (!contato) return fail("not_found", t("Contato não encontrado."), 404, { requestId, headers });
    const execucoes = await listarExecucoesDoContato(db, authz.org.orgId, id.data, contactId.data, 30);
    return ok(
      {
        contato,
        execucoes: execucoes.map((e) => ({
          id: e.id,
          estado: e.estado,
          no_atual: e.noAtual,
          motivo: e.motivo,
          historico: e.historico,
          variaveis: variaveisVisiveis(e.contexto),
          iniciada_em: e.criadaEm,
          atualizada_em: e.atualizadaEm,
        })),
      },
      { requestId, headers },
    );
  } catch (err) {
    logger.warn("[fluxos] não deu para montar a ficha", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível carregar as execuções."), 500, { requestId, headers });
  }
}
