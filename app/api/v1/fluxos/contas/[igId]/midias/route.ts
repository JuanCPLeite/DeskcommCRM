/**
 * GET /api/v1/fluxos/contas/:igId/midias — as publicações e Reels mais recentes de uma conta conectada, para o
 * gatilho de comentário escolher em qual deles vale (com miniatura, legenda, data e quantos comentários).
 *
 * A conta TEM de ser da organização de quem pede: o token dela é lido pela organização da sessão, nunca por um
 * id vindo do cliente, e uma conta de outra organização responde como se não existisse. Devolve só dados
 * públicos da publicação — nunca o token.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { contaDaOrganizacao, ErroDeComentario, listarMidias, type ContaDaMeta } from "@/lib/channels/meta-social/comentarios";
import { baseDaGraph, modoDaSessao } from "@/lib/channels/meta-social/instagram-login";
import { traduzir } from "@/lib/i18n/dicionario";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

export async function GET(_req: NextRequest, { params }: { params: Promise<{ igId: string }> }): Promise<NextResponse> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const igId = z.string().regex(/^[0-9]{3,30}$/).safeParse((await params).igId);
  if (!igId.success) return fail("not_found", t("Conta não encontrada."), 404, { requestId, headers });
  try {
    const dona = await contaDaOrganizacao(createAdminClient(), authz.org.orgId, igId.data);
    if (!dona) return fail("not_found", t("Conta não encontrada."), 404, { requestId, headers });
    const conta: ContaDaMeta = { token: dona.token, base: baseDaGraph(modoDaSessao(dona.metadata)), igId: igId.data };
    return ok({ midias: await listarMidias(conta, 24) }, { requestId, headers });
  } catch (err) {
    if (err instanceof ErroDeComentario) {
      logger.warn("[fluxos] a Meta não listou as publicações", { organization_id: authz.org.orgId, codigo: err.codigo });
      return fail("upstream_unavailable", t("A Meta não respondeu agora. Tente de novo em instantes."), 502, { requestId, headers });
    }
    logger.warn("[fluxos] não deu para listar as publicações", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível carregar as publicações."), 500, { requestId, headers });
  }
}
