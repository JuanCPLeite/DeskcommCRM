/**
 * PATCH/DELETE /api/v1/contact-fields/[key] — edita ou remove uma definição de campo
 * do contato. `manager`; a `key` é a identidade e NÃO muda (é a chave dos valores em
 * `contacts.custom_fields`). Excluir não apaga os valores já gravados nos contatos.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { mfaEmDivida } from "@/lib/auth/server";
import { atualizarDefinicao, excluirDefinicao } from "@/lib/contact-fields/store";
import { recusaDoPadrao, recusaDoTipo, separarRemocoes } from "@/lib/contact-fields/padrao-valido";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { customFieldSchema } from "@/lib/schemas/settings";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ key: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx): Promise<Response> {
  const denied = await requireSupportWrite();
  if (denied) return denied;
  const requestId = randomUUID();
  const auth = await requireRole("manager", { requestId, resource: "contact_fields" });
  if (!auth.ok) return auth.response;
  if (await mfaEmDivida())
    return fail("mfa_required", "Confirme a verificação em duas etapas.", 403, { requestId });

  const { key } = await ctx.params;
  const { corpo, remover } = separarRemocoes(await req.json().catch(() => null));
  const parsed = customFieldSchema.partial().safeParse(corpo);
  if (!parsed.success) {
    return fail("validation_failed", "Confira os dados do campo.", 422, {
      requestId,
      details: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  if (parsed.data.key !== undefined && parsed.data.key !== key) {
    return fail("validation_failed", "A chave do campo não pode ser alterada.", 422, {
      requestId,
      details: [{ path: "key", message: "A chave do campo não pode ser alterada." }],
    });
  }

  const recusa = recusaDoTipo(parsed.data.type) ?? recusaDoPadrao(parsed.data.padrao);
  if (recusa) {
    return fail("validation_failed", "Confira o tipo e o padrão do campo.", 422, { requestId, details: [recusa] });
  }

  try {
    const db = await createClient();
    const def = await atualizarDefinicao(db, auth.org.orgId, key, parsed.data, remover);
    if (!def) return fail("not_found", "Campo não encontrado.", 404, { requestId });
    void audit({
      action: "contact_field.updated",
      actorUserId: auth.user.id,
      organizationId: auth.org.orgId,
      // `resource_id` é uuid: a chave do campo (texto) vai no metadata.
      resourceType: "organization",
      resourceId: auth.org.orgId,
      requestId,
      metadata: { key, campos: [...Object.keys(parsed.data), ...remover] },
    });
    return ok({ definicao: def }, { requestId });
  } catch {
    return fail("internal_error", "Não foi possível atualizar o campo.", 500, { requestId });
  }
}

export async function DELETE(_req: NextRequest, ctx: Ctx): Promise<Response> {
  const denied = await requireSupportWrite();
  if (denied) return denied;
  const requestId = randomUUID();
  const auth = await requireRole("manager", { requestId, resource: "contact_fields" });
  if (!auth.ok) return auth.response;
  if (await mfaEmDivida())
    return fail("mfa_required", "Confirme a verificação em duas etapas.", 403, { requestId });

  const { key } = await ctx.params;
  try {
    const db = await createClient();
    const excluido = await excluirDefinicao(db, auth.org.orgId, key);
    if (!excluido) return fail("not_found", "Campo não encontrado.", 404, { requestId });
    void audit({
      action: "contact_field.deleted",
      actorUserId: auth.user.id,
      organizationId: auth.org.orgId,
      resourceType: "organization",
      resourceId: auth.org.orgId,
      requestId,
      metadata: { key },
    });
    return ok({ excluido: true }, { requestId });
  } catch {
    return fail("internal_error", "Não foi possível excluir o campo.", 500, { requestId });
  }
}
