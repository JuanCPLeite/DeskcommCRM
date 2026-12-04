import { beforeEach, describe, expect, it, vi } from "vitest";

import { PROVIDERS_DE_WHATSAPP } from "@/lib/channels/capabilities";
import { bancoFalso, type BancoFalso } from "@/lib/fluxos/banco-falso.test-util";

let banco: BancoFalso;
let papelOk = true;
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => banco.db }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () =>
    papelOk
      ? { ok: true, user: { id: "u1", idioma: "pt-BR" }, org: { orgId: "org-A", name: "Empresa" } }
      : { ok: false, response: new Response(JSON.stringify({ error: { code: "forbidden" } }), { status: 403 }) },
}));

import { GET } from "./route";

beforeEach(() => {
  papelOk = true;
  banco = bancoFalso({
    channel_sessions: [
      { id: "s1", organization_id: "org-A", provider: "meta_social", social_account_id: "ig-1", display_name: "Instagram · loja", archived_at: null, created_at: "2026-01-01" },
      { id: "s2", organization_id: "org-A", provider: "meta_social", social_account_id: "ig-2", display_name: "Instagram · outra", archived_at: null, created_at: "2026-01-02" },
      { id: "s3", organization_id: "org-A", provider: "meta_social", social_account_id: "ig-3", display_name: "Instagram · velha", archived_at: "2026-02-01", created_at: "2026-01-03" },
      { id: "s4", organization_id: "org-B", provider: "meta_social", social_account_id: "ig-9", display_name: "Instagram · alheia", archived_at: null, created_at: "2026-01-04" },
      { id: "s5", organization_id: "org-A", provider: "outro_canal", social_account_id: null, display_name: "Outro", archived_at: null, created_at: "2026-01-05" },
      { id: "s6", organization_id: "org-A", provider: PROVIDERS_DE_WHATSAPP[0], social_account_id: null, display_name: "Comercial", archived_at: null, created_at: "2026-01-06" },
      { id: "s7", organization_id: "org-B", provider: PROVIDERS_DE_WHATSAPP[0], social_account_id: null, display_name: "Alheio", archived_at: null, created_at: "2026-01-07" },
      { id: "s8", organization_id: "org-A", provider: PROVIDERS_DE_WHATSAPP[0], social_account_id: null, display_name: "Velho", archived_at: "2026-02-01", created_at: "2026-01-08" },
      { id: "s9", organization_id: "org-A", provider: PROVIDERS_DE_WHATSAPP[0], social_account_id: null, display_name: null, archived_at: null, created_at: "2026-01-09" },
    ],
  });
});

describe("GET /api/v1/fluxos/contas (as contas que o gatilho pode escolher)", () => {
  it("devolve as contas Instagram e os números de WhatsApp ATIVOS da organização, e nunca token", async () => {
    const r = await GET();
    expect(r.status).toBe(200);
    const corpo = (await r.json()) as { data: { contas: { ig_id: string; username: string; canal: string }[] } };
    expect(corpo.data.contas).toEqual([
      { ig_id: "ig-1", username: "loja", canal: "instagram" },
      { ig_id: "ig-2", username: "outra", canal: "instagram" },
      { ig_id: "s6", username: "Comercial", canal: "whatsapp" },
      { ig_id: "s9", username: "WhatsApp", canal: "whatsapp" },
    ]);
    expect(JSON.stringify(corpo)).not.toMatch(/token/i);
  });

  it("quem não é manager não lê", async () => {
    papelOk = false;
    expect((await GET()).status).toBe(403);
  });
});
