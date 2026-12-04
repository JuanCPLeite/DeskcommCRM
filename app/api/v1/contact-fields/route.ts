/**
 * GET/POST /api/v1/contact-fields — as definições de campo do CONTATO da organização
 * ativa (`contact_field_definitions`, ver `lib/contact-fields/store.ts`).
 *
 * Leitura: `agent` (a ficha do contato mostra esses campos a quem atende).
 * Escrita: `manager` — mudar a definição reescreve a ficha de toda a organização,
 * é configuração e não atendimento (mesma régua do vocabulário de etiquetas).
 *
 * A organização vem SEMPRE da autorização, nunca do corpo; o servidor força
 * `escopo: "contato"`. O client é o da SESSÃO: a RLS vale por cima do filtro
 * explícito de `organization_id` do store.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { mfaEmDivida } from "@/lib/auth/server";
import { criarDefinicao, listarDefinicoes } from "@/lib/contact-fields/store";
import { recusaDoPadrao, recusaDoTipo, separarRemocoes } from "@/lib/contact-fields/padrao-valido";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { customFieldSchema } from "@/lib/schemas/settings";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const auth = await requireRole("agent", { requestId, resource: "contact_fields" });
  if (!auth.ok) return auth.response;
  try {
    const db = await createClient();
    const definicoes = await listarDefinicoes(db, auth.org.orgId);
    return ok({ definicoes }, { requestId });
  } catch {
    return fail("internal_error", "Não foi possível carregar os campos do contato.", 500, { requestId });
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  const denied = await requireSupportWrite();
  if (denied) return denied;
  const requestId = randomUUID();
  const auth = await requireRole("manager", { requestId, resource: "contact_fields" });
  if (!auth.ok) return auth.response;
  if (await mfaEmDivida())
    return fail("mfa_required", "Confirme a verificação em duas etapas.", 403, { requestId });

  const { corpo } = separarRemocoes(await req.json().catch(() => null));
  const parsed = customFieldSchema.safeParse(corpo);
  if (!parsed.success) {
    return fail("validation_failed", "Confira a chave, o nome e o tipo do campo.", 422, {
      requestId,
      details: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }

  // O schema compartilhado não refina o `padrao` (de propósito): a recusa da regex
  // quebrada é daqui — gravada, ela fecharia toda escrita naquele campo.
  const recusa = recusaDoTipo(parsed.data.type) ?? recusaDoPadrao(parsed.data.padrao);
  if (recusa) {
    return fail("validation_failed", "Confira o tipo e o padrão do campo.", 422, { requestId, details: [recusa] });
  }

  try {
    const db = await createClient();
    const r = await criarDefinicao(db, auth.org.orgId, parsed.data);
    if (!r.ok)
      return fail("custom_field_key_taken", "Já existe um campo do contato com essa chave.", 409, { requestId });
    void audit({
      action: "contact_field.created",
      actorUserId: auth.user.id,
      organizationId: auth.org.orgId,
      // `resource_id` é uuid: a chave do campo (texto) vai no metadata.
      resourceType: "organization",
      resourceId: auth.org.orgId,
      requestId,
      metadata: { key: r.def.key, type: r.def.type },
    });
    return ok({ definicao: r.def }, { requestId, status: 201 });
  } catch {
    return fail("internal_error", "Não foi possível criar o campo.", 500, { requestId });
  }
}
