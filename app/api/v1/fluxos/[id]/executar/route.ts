/**
 * POST /api/v1/fluxos/:id/executar — { contact_id }: roda o fluxo (gatilho "Execução manual") para um contato, agora.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { executarManual } from "@/lib/fluxos/manual";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };
const corpoSchema = z.strictObject({ contact_id: z.string().uuid() });

/** O texto vai por `t("…")` literal, um por motivo: o auditor de tradução só enxerga chave escrita no código. */
const frases = (t: (texto: string) => string): Record<string, [number, string]> => ({
  fluxo_nao_encontrado: [404, t("Fluxo não encontrado.")],
  fluxo_desligado: [409, t("O fluxo precisa estar no ar para ser executado.")],
  sem_gatilho_manual: [409, t("Este fluxo não tem um gatilho de execução manual (publique depois de adicioná-lo).")],
  gatilho_sem_numero_de_whatsapp: [422, t("Escolha o número de WhatsApp do gatilho em “Em qual conta”.")],
  contato_nao_encontrado: [404, t("Contato não encontrado.")],
  contato_bloqueado: [422, t("Este contato pediu para não receber mensagens.")],
  nao_iniciou: [409, t("O fluxo não iniciou para este contato.")],
});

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
  if (!corpo.success) return fail("validation_failed", t("Escolha um contato."), 400, { requestId, headers });
  try {
    const r = await executarManual(createAdminClient(), authz.org.orgId, id.data, corpo.data.contact_id);
    if (!r.ok) {
      const [status, frase] = frases(t)[r.motivo] ?? [409, t("Não foi possível executar.")];
      return fail(status === 404 ? "not_found" : "validation_failed", frase, status, { requestId, headers });
    }
    void audit({ action: "fluxo.executado_manual", actorUserId: authz.user.id, organizationId: authz.org.orgId, resourceType: "fluxo", resourceId: id.data, requestId, metadata: { contact_id: corpo.data.contact_id } });
    return ok({ execucao: r.execucao ?? null, fim: r.fim ?? null }, { requestId, headers });
  } catch (err) {
    logger.warn("[fluxos] a execução manual falhou", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível executar o fluxo."), 500, { requestId, headers });
  }
}
