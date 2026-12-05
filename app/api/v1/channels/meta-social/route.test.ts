import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A rota que inicia e conclui a conexão de contas Instagram pelo login unificado.
 * Mede as GUARDAS (papel, MFA, suporte, formato) e o mapa de erros, com o fluxo
 * (`conectar.ts`) substituído — ele tem os testes dele.
 */

const iniciar = vi.fn(async () => ({ url: "https://www.facebook.com/dialog/oauth?x=1" }));
const concluir = vi.fn(async () => ({
  vaga: 1 as 1 | 2,
  conectadas: [{ channelId: "canal-1", igId: "1784", username: "loja", webhookAssinado: true }],
  recusadas: [] as { igId: string; motivo: string }[],
}));
const audit = vi.fn();
let papelOk = true;
let mfaPendente = false;
let suporteBloqueia = false;
let limiteOk = true;
let souAdminDaPlataforma = false;

vi.mock("@/lib/impersonate/support", () => ({
  requireSupportWrite: async () => (suporteBloqueia ? new Response(null, { status: 403 }) : null),
}));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () =>
    papelOk
      ? { ok: true, user: { id: "user-1", idioma: "pt-BR", is_platform_admin: souAdminDaPlataforma }, org: { orgId: "org-A", name: "Empresa A" } }
      : { ok: false, response: new Response(JSON.stringify({ error: { code: "forbidden" } }), { status: 403 }) },
}));
vi.mock("@/lib/auth/server", () => ({ mfaEmDivida: async () => mfaPendente }));
vi.mock("@/lib/ai/dispatcher/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: limiteOk }) }));
vi.mock("@/lib/audit", () => ({ audit: (...a: unknown[]) => audit(...a) }));
let contasDoBanco: Record<string, unknown>[] = [];
let erroDaListagem: { code: string } | null = null;
let appConfigurado: { appId: string | null; loginConfigId: string | null; appSecret: string | null; verifyToken: string | null } = {
  appId: "1", loginConfigId: "2", appSecret: "s".repeat(32), verifyToken: "v",
};
let app2Configurado: typeof appConfigurado = { appId: null, loginConfigId: null, appSecret: null, verifyToken: null };
vi.mock("@/lib/channels/meta-social/app", () => ({
  appSocialDaMeta: async (vaga: number = 1) => (vaga === 2 ? app2Configurado : appConfigurado),
  vagaDaSessao: (m: { app_vaga?: unknown } | null) => (String(m?.app_vaga) === "2" ? 2 : 1),
}));
// A pausa do app 2 vem de uma constante; aqui ela é lida na hora do uso para cada caso escolher o seu estado.
let app2EmPausa = false;
vi.mock("@/lib/channels/meta-social/pausa-do-app-2", () => ({
  get APP_2_EM_PAUSA() {
    return app2EmPausa;
  },
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    const q: Record<string, unknown> = {
      select: () => q,
      eq: () => q,
      is: () => q,
      order: () => q,
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: erroDaListagem ? null : contasDoBanco, error: erroDaListagem }).then(ok),
    };
    return { from: () => q };
  },
}));
vi.mock("@/lib/webhooks/url-publica", () => ({
  basePublicaConfiguradaDaInstalacao: () => "https://crm.exemplo.com",
}));
vi.mock("@/lib/env", () => ({ env: { INTERNAL_SECRET: "segredo-interno-com-mais-de-dezesseis" } }));
vi.mock("@/lib/channels/meta-social/conectar", async () => {
  const real = await vi.importActual<typeof import("@/lib/channels/meta-social/conectar")>("@/lib/channels/meta-social/conectar");
  return {
    ...real,
    iniciarConexaoMeta: (...a: unknown[]) => iniciar(...(a as [])),
    concluirConexaoMeta: (...a: unknown[]) => concluir(...(a as [])),
  };
});

import { ErroDaConexaoMeta } from "@/lib/channels/meta-social/conectar";
import { GET, POST } from "./route";

const ESTADO = `${"A".repeat(40)}.${"a".repeat(64)}`;

function req(corpo: unknown) {
  return new Request("https://crm.exemplo.com/api/v1/channels/meta-social", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
  }) as never;
}

beforeEach(() => {
  vi.clearAllMocks();
  souAdminDaPlataforma = false;
  app2Configurado = { appId: null, loginConfigId: null, appSecret: null, verifyToken: null };
  app2EmPausa = false;
  papelOk = true;
  mfaPendente = false;
  suporteBloqueia = false;
  limiteOk = true;
  contasDoBanco = [];
  erroDaListagem = null;
  appConfigurado = { appId: "1", loginConfigId: "2", appSecret: "s".repeat(32), verifyToken: "v" };
});

const conta = (over: Record<string, unknown> = {}) => ({
  id: "canal-1",
  display_name: "instagram · loja",
  social_account_id: "17841400000000001",
  status: "WORKING",
  social_token_expires_at: null,
  metadata: { meta_social_webhook_assinado: true },
  created_at: "2026-11-27T12:00:00Z",
  ...over,
});
const reqGet = () => new Request("https://crm.exemplo.com/api/v1/channels/meta-social") as never;

describe("GET /api/v1/channels/meta-social", () => {

  it("lista as contas conectadas da organização, sem NENHUM campo de token", async () => {
    contasDoBanco = [conta(), conta({ id: "canal-2", social_account_id: "2" })];
    const r = await GET(reqGet());
    expect(r.status).toBe(200);
    const { data } = await r.json();
    expect(data.configured).toBe(true);
    expect(data.accounts).toHaveLength(2);
    expect(data.accounts[0]).toMatchObject({ channel_id: "canal-1", ig_id: "17841400000000001", username: "loja", health: "ok", webhook_assinado: true });
    expect(JSON.stringify(data)).not.toMatch(/token_encrypted|meta_social_token/);
  });

  it("token vencido pela data gravada aparece como `token_vencido`; webhook não assinado, como pendência", async () => {
    contasDoBanco = [conta({ social_token_expires_at: new Date(Date.now() - 1000).toISOString(), metadata: { meta_social_webhook_assinado: false } })];
    const { data } = await (await GET(reqGet())).json();
    expect(data.accounts[0]).toMatchObject({ health: "token_vencido", webhook_assinado: false });
  });

  it("app Meta não configurado: configured=false e o que falta; a lista continua vindo", async () => {
    appConfigurado = { appId: "1", loginConfigId: null, appSecret: null, verifyToken: null };
    contasDoBanco = [conta()];
    const { data } = await (await GET(reqGet())).json();
    expect(data.configured).toBe(false);
    // Sem ID da configuração o modo é o do Login do Instagram, que dispensa esse campo: só a chave falta.
    expect(data.faltam).toEqual(["appSecret"]);
    expect(data.accounts).toHaveLength(1);
  });

  it("recusa quem não é admin, e a falha de leitura vira 500 em vez de lista vazia", async () => {
    papelOk = false;
    expect((await GET(reqGet())).status).toBe(403);
    papelOk = true;
    erroDaListagem = { code: "XX000" };
    expect((await GET(reqGet())).status).toBe(500);
  });
});

describe("o app 2 (teste do login novo)", () => {
  it("GET: o admin da empresa nunca vê o app 2, mesmo configurado", async () => {
    app2Configurado = { appId: "2", loginConfigId: "3", appSecret: "s".repeat(32), verifyToken: "v" };
    contasDoBanco = [conta()];
    const { data } = await (await GET(reqGet())).json();
    expect(data.segundo_app).toBeNull();
  });

  it("GET: o admin da plataforma vê o app 2 só quando há credencial dele, e o que falta", async () => {
    souAdminDaPlataforma = true;
    contasDoBanco = [conta({ metadata: { app_vaga: 2 } })];
    expect((await (await GET(reqGet())).json()).data.segundo_app).toBeNull();
    app2Configurado = { appId: "2", loginConfigId: "3", appSecret: null, verifyToken: null };
    const { data } = await (await GET(reqGet())).json();
    expect(data.segundo_app).toEqual({ configured: false, faltam: ["appSecret"] });
    expect(data.accounts[0].app_vaga).toBe(2);
    app2Configurado = { appId: "2", loginConfigId: "3", appSecret: "s".repeat(32), verifyToken: "v" };
    expect((await (await GET(reqGet())).json()).data.segundo_app).toEqual({ configured: true, faltam: [] });
  });

  it("GET: conta sem o campo é do app 1", async () => {
    contasDoBanco = [conta()];
    expect((await (await GET(reqGet())).json()).data.accounts[0].app_vaga).toBe(1);
  });

  it("POST iniciar: sem vaga é o app 1; com vaga 2 pede o app 2; vaga inválida é recusada", async () => {
    await POST(req({ acao: "iniciar" }));
    expect(iniciar).toHaveBeenLastCalledWith(expect.anything(), 1);
    await POST(req({ acao: "iniciar", vaga: 2 }));
    expect(iniciar).toHaveBeenLastCalledWith(expect.anything(), 2);
    expect((await POST(req({ acao: "iniciar", vaga: 3 }))).status).toBe(400);
  });

  it("POST concluir: a auditoria diz de qual app veio a conexão", async () => {
    concluir.mockResolvedValueOnce({
      vaga: 2,
      conectadas: [{ channelId: "canal-9", igId: "9", username: "teste", webhookAssinado: true }],
      recusadas: [],
    });
    await POST(req({ acao: "concluir", estado: ESTADO, code: "CODIGO-DA-META-123" }));
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ metadata: expect.objectContaining({ app_vaga: 2 }) }));
  });

  describe("com o app 2 em pausa", () => {
    it("GET: nem o admin da plataforma recebe o app 2, mesmo configurado (o botão some)", async () => {
      app2EmPausa = true;
      souAdminDaPlataforma = true;
      app2Configurado = { appId: "2", loginConfigId: "3", appSecret: "s".repeat(32), verifyToken: "v" };
      contasDoBanco = [conta()];
      expect((await (await GET(reqGet())).json()).data.segundo_app).toBeNull();
    });

    it("POST iniciar pela vaga 2 é recusado com 409 sem chamar a Meta; pela vaga 1 segue normal", async () => {
      app2EmPausa = true;
      iniciar.mockClear();
      const r = await POST(req({ acao: "iniciar", vaga: 2 }));
      expect(r.status).toBe(409);
      expect((await r.json()).error.code).toBe("app_2_em_pausa");
      expect(iniciar).not.toHaveBeenCalled();
      expect((await POST(req({ acao: "iniciar" }))).status).toBe(200);
      expect(iniciar).toHaveBeenLastCalledWith(expect.anything(), 1);
    });

    it("POST concluir de quem já tinha começado pelo app 2 continua valendo", async () => {
      app2EmPausa = true;
      concluir.mockResolvedValueOnce({
        vaga: 2,
        conectadas: [{ channelId: "canal-9", igId: "9", username: "teste", webhookAssinado: true }],
        recusadas: [],
      });
      expect((await POST(req({ acao: "concluir", estado: ESTADO, code: "CODIGO-DA-META-123" }))).status).toBe(200);
    });
  });
});

describe("POST /api/v1/channels/meta-social", () => {
  it("iniciar devolve a URL do diálogo da Meta", async () => {
    const r = await POST(req({ acao: "iniciar" }));
    expect(r.status).toBe(200);
    expect((await r.json()).data.url).toContain("facebook.com/dialog/oauth");
  });

  it("concluir devolve as contas conectadas e audita sem o token", async () => {
    const r = await POST(req({ acao: "concluir", estado: ESTADO, code: "CODIGO-DA-META-123" }));
    expect(r.status).toBe(200);
    const corpo = await r.json();
    expect(corpo.data.conectadas[0]).toMatchObject({ channel_id: "canal-1", username: "loja" });
    expect(JSON.stringify(audit.mock.calls)).not.toContain("CODIGO-DA-META");
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "channel.connected", organizationId: "org-A" }));
  });

  it("recusa quem não é admin, quem está em suporte, e quem deve a verificação em duas etapas", async () => {
    papelOk = false;
    expect((await POST(req({ acao: "iniciar" }))).status).toBe(403);
    papelOk = true;
    suporteBloqueia = true;
    expect((await POST(req({ acao: "iniciar" }))).status).toBe(403);
    suporteBloqueia = false;
    mfaPendente = true;
    const r = await POST(req({ acao: "iniciar" }));
    expect(r.status).toBe(403);
    expect((await r.json()).error.code).toBe("mfa_required");
    expect(iniciar).not.toHaveBeenCalled();
  });

  it("corpo fora do formato é 400, e o excesso de tentativas é 429", async () => {
    expect((await POST(req({ acao: "concluir", estado: "curto", code: "x" }))).status).toBe(400);
    expect((await POST(req({ acao: "outra" }))).status).toBe(400);
    limiteOk = false;
    expect((await POST(req({ acao: "iniciar" }))).status).toBe(429);
  });

  it("app não configurado vira 422 com o que falta; estado inválido vira 400", async () => {
    iniciar.mockRejectedValueOnce(new ErroDaConexaoMeta("app_nao_configurado", "x", ["appSecret"]));
    const a = await POST(req({ acao: "iniciar" }));
    expect(a.status).toBe(422);
    expect((await a.json()).error.code).toBe("app_nao_configurado");
    concluir.mockRejectedValueOnce(new ErroDaConexaoMeta("estado_invalido", "x"));
    expect((await POST(req({ acao: "concluir", estado: ESTADO, code: "CODIGO-DA-META-123" }))).status).toBe(400);
  });

  it("conta já conectada em outra organização aparece como recusada, sem erro HTTP", async () => {
    concluir.mockResolvedValueOnce({ vaga: 1 as const, conectadas: [], recusadas: [{ igId: "1784", motivo: "ja_conectada_em_outra_organizacao" }] });
    const r = await POST(req({ acao: "concluir", estado: ESTADO, code: "CODIGO-DA-META-123" }));
    expect(r.status).toBe(200);
    expect((await r.json()).data.recusadas).toEqual([{ ig_id: "1784", motivo: "ja_conectada_em_outra_organizacao" }]);
  });
});
