/**
 * GET /api/v1/fluxos/contas — as contas do Instagram e os números de WhatsApp conectados, para o gatilho escolher em qual deles vale.
 *
 * Existe porque a rota de Conexões exige `admin` e o fluxo é de `manager`. Devolve só o id da conta e o @, nunca
 * token nem situação do webhook.
 */
import { randomUUID } from "node:crypto";
import type { NextResponse } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { logger } from "@/lib/logger";
import { PROVIDERS_DE_WHATSAPP } from "@/lib/channels/capabilities";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

export async function GET(): Promise<NextResponse> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "fluxos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const admin = createAdminClient();
  const [instagram, whatsapp] = await Promise.all([
    admin
      .from("channel_sessions")
      .select("social_account_id, display_name")
      .eq("organization_id", authz.org.orgId)
      .eq("provider", "meta_social")
      .is("archived_at", null)
      .order("created_at", { ascending: true }),
    admin
      .from("channel_sessions")
      .select("id, display_name")
      .eq("organization_id", authz.org.orgId)
      .in("provider", [...PROVIDERS_DE_WHATSAPP])
      .is("archived_at", null)
      .order("created_at", { ascending: true }),
  ]);
  if (instagram.error || whatsapp.error) {
    logger.warn("[fluxos] não deu para listar as contas", { organization_id: authz.org.orgId, codigo: (instagram.error ?? whatsapp.error)?.code });
    return fail("internal_error", t("Não foi possível carregar as contas conectadas."), 500, { requestId, headers });
  }
  const contasDoInstagram = ((instagram.data ?? []) as { social_account_id: string | null; display_name: string | null }[])
    .filter((c) => c.social_account_id)
    .map((c) => ({ ig_id: c.social_account_id as string, username: (c.display_name ?? "").replace(/^instagram\s*·\s*/i, ""), canal: "instagram" as const }));
  // No WhatsApp a "conta" do gatilho é a própria conexão (o número); o nome é o que a pessoa deu a ela.
  const numerosDeWhatsapp = ((whatsapp.data ?? []) as { id: string; display_name: string | null }[]).map((c) => ({
    ig_id: c.id,
    username: (c.display_name ?? "").trim() || "WhatsApp",
    canal: "whatsapp" as const,
  }));
  return ok({ contas: [...contasDoInstagram, ...numerosDeWhatsapp] }, { requestId, headers });
}
