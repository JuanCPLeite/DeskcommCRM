/**
 * GET /api/v1/fluxos/:id/pessoas?no=<gatilho|node|*>&aba=<entraram|sucessos|esperando|erros>&q=<busca> — quem
 * passou por um gatilho ou node, pela mesma conta dos números do canvas. Uma linha por pessoa (a passagem mais
 * recente manda), com quantas vezes ela passou.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { pessoasDoNo } from "@/lib/fluxos/relatorio";
import { comNomes, gatilhoIdsDaLinha } from "@/lib/fluxos/relatorio-db";
import { lerExecucoesDoFluxo, lerFluxoDaOrg } from "@/lib/fluxos/store";
import { traduzir } from "@/lib/i18n/dicionario";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

const consulta = z.object({
  no: z.string().trim().min(1).max(60),
  aba: z.enum(["entraram", "sucessos", "esperando", "erros"]).default("entraram"),
  q: z.string().trim().max(80).optional(),
  limite: z.coerce.number().int().min(1).max(500).default(200),
});

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
  const q = consulta.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!q.success) return fail("validation_error", t("Consulta inválida."), 422, { requestId, headers });
  try {
    const db = createAdminClient();
    const fluxo = await lerFluxoDaOrg(db, authz.org.orgId, id.data);
    if (!fluxo) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
    const { execucoes, truncado } = await lerExecucoesDoFluxo(db, authz.org.orgId, id.data);
    const todas = pessoasDoNo(execucoes, q.data.no, q.data.aba, gatilhoIdsDaLinha(fluxo));
    const r = await comNomes(db, authz.org.orgId, todas, { busca: q.data.q ?? null, limite: q.data.limite });
    return ok(
      {
        pessoas: r.pessoas.map((p) => ({
          contact_id: p.contactId,
          nome: p.nome,
          usuario: p.usuario,
          vezes: p.vezes,
          ultima_em: p.ultimaEm,
          estado: p.estadoDaUltima,
          motivo: p.motivoDaUltima,
          execucao_id: p.execucaoDaUltima,
        })),
        total: r.total,
        truncado,
      },
      { requestId, headers },
    );
  } catch (err) {
    logger.warn("[fluxos] não deu para montar o relatório", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível carregar as execuções."), 500, { requestId, headers });
  }
}
