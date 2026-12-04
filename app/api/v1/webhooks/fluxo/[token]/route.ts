/**
 * POST /api/v1/webhooks/fluxo/[token] — a URL pública de um fluxo com gatilho Webhook.
 *
 * O token do caminho resolve o fluxo e a organização (fonte confiável: nunca o corpo). A credencial é o segredo do fluxo,
 * por assinatura HMAC (`X-Deskcomm-Signature`) ou `Authorization: Bearer`. O trabalho todo está em
 * `lib/fluxos/webhook/receber.ts`; aqui só se lê a requisição e se devolve o status.
 */
import { NextResponse, type NextRequest } from "next/server";

import { receberWebhookDeFluxo } from "@/lib/fluxos/webhook/receber";
import { HEADER_DE_ASSINATURA } from "@/lib/fluxos/webhook/entrega";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ token: string }> };

export async function POST(req: NextRequest, { params }: Ctx): Promise<NextResponse> {
  const { token } = await params;
  const bruto = await req.text();
  const r = await receberWebhookDeFluxo(createAdminClient(), {
    token,
    bruto,
    tipoDeConteudo: req.headers.get("content-type"),
    assinatura: req.headers.get(HEADER_DE_ASSINATURA),
    autorizacao: req.headers.get("authorization"),
    chave: req.headers.get("idempotency-key") ?? req.headers.get("x-delivery-id"),
  });
  return NextResponse.json(r.corpo, { status: r.status, headers: { "Cache-Control": "no-store" } });
}
