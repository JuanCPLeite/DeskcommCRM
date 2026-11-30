/**
 * GET  /api/v1/fluxos/:id/webhook — a URL do fluxo, se está ouvindo e as últimas entregas (corpo e mapeamento inclusos).
 * POST /api/v1/fluxos/:id/webhook — { acao: "gerar" | "ouvir" | "parar" }.
 *   gerar: cria (ou troca) o token e o segredo; o segredo aparece UMA vez, na resposta, e depois só existe cifrado.
 *   ouvir: liga o "Ouvir agora" por alguns minutos (as chamadas só são registradas, nada executa).
 *   parar: desliga o "Ouvir agora".
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { gerarCredenciais, MINUTOS_OUVINDO } from "@/lib/fluxos/webhook/entrega";
import { lerFluxoDaOrg } from "@/lib/fluxos/store";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { encryptWebhookSecret } from "@/lib/webhooks/secrets";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };
type Ctx = { params: Promise<{ id: string }> };
const idSchema = z.string().uuid();
const corpoSchema = z.strictObject({ acao: z.enum(["gerar", "ouvir", "parar"]) });

function urlDoWebhook(req: NextRequest, token: string): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "") || req.nextUrl.origin;
  return `${base}/api/v1/webhooks/fluxo/${token}`;
}

export async function GET(req: NextRequest, { params }: Ctx): Promise<NextResponse> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
  const db = createAdminClient();
  const { data: f } = await db.from("fluxos").select("id, webhook_token, webhook_ouvindo_ate").eq("organization_id", authz.org.orgId).eq("id", id.data).is("archived_at", null).maybeSingle();
  const fluxo = f as { id: string; webhook_token: string | null; webhook_ouvindo_ate: string | null } | null;
  if (!fluxo) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
  const { data: entregas } = await db
    .from("fluxo_webhook_entregas")
    .select("id, estado, motivo, tamanho_bytes, corpo, mapeamento, contact_id, execucao_id, created_at")
    .eq("organization_id", authz.org.orgId)
    .eq("fluxo_id", id.data)
    .order("created_at", { ascending: false })
    .limit(50);
  const ouvindo = fluxo.webhook_ouvindo_ate !== null && new Date(fluxo.webhook_ouvindo_ate).getTime() > Date.now();
  return ok(
    { url: fluxo.webhook_token ? urlDoWebhook(req, fluxo.webhook_token) : null, ouvindo, ouvindo_ate: ouvindo ? fluxo.webhook_ouvindo_ate : null, entregas: entregas ?? [] },
    { requestId, headers },
  );
}

export async function POST(req: NextRequest, { params }: Ctx): Promise<NextResponse> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
  const corpo = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) return fail("validation_failed", t("Ação inválida."), 400, { requestId, headers });
  const db = createAdminClient();
  try {
    if (!(await lerFluxoDaOrg(db, authz.org.orgId, id.data))) return fail("not_found", t("Fluxo não encontrado."), 404, { requestId, headers });
    const alvo = db.from("fluxos").update.bind(db.from("fluxos"));
    if (corpo.data.acao === "gerar") {
      const { token, segredo } = gerarCredenciais();
      const cifrado = await encryptWebhookSecret(db, segredo);
      if (!cifrado) return fail("validation_failed", t("Não foi possível proteger o segredo: a chave de criptografia do servidor não está configurada."), 422, { requestId, headers });
      const { error } = await alvo({ webhook_token: token, webhook_segredo_cifrado: cifrado, webhook_ouvindo_ate: null }).eq("organization_id", authz.org.orgId).eq("id", id.data);
      if (error) throw error;
      void audit({ action: "fluxo.webhook_gerado", actorUserId: authz.user.id, organizationId: authz.org.orgId, resourceType: "fluxo", resourceId: id.data, requestId });
      return ok({ url: urlDoWebhook(req, token), segredo }, { requestId, headers });
    }
    const ate = corpo.data.acao === "ouvir" ? new Date(Date.now() + MINUTOS_OUVINDO * 60_000).toISOString() : null;
    const { error } = await alvo({ webhook_ouvindo_ate: ate }).eq("organization_id", authz.org.orgId).eq("id", id.data).not("webhook_token", "is", null);
    if (error) throw error;
    void audit({ action: corpo.data.acao === "ouvir" ? "fluxo.webhook_ouvindo" : "fluxo.webhook_parou", actorUserId: authz.user.id, organizationId: authz.org.orgId, resourceType: "fluxo", resourceId: id.data, requestId });
    return ok({ ouvindo: ate !== null, ouvindo_ate: ate }, { requestId, headers });
  } catch (err) {
    logger.warn("[fluxos.webhook] não deu para atualizar", { organization_id: authz.org.orgId, erro: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", t("Não foi possível salvar o fluxo."), 500, { requestId, headers });
  }
}
