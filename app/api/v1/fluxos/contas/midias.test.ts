import { beforeEach, describe, expect, it, vi } from "vitest";

/** As publicações da conta no seletor do gatilho: só da organização de quem pede, e nunca com o token. */
let org = "org-A";
let papelOk = true;
let dona: { token: string; metadata: unknown } | null = { token: "TOKEN-SECRETO", metadata: null };
const { listar, contaDaOrganizacao, ErroDeComentario } = vi.hoisted(() => ({
  listar: vi.fn(),
  contaDaOrganizacao: vi.fn(),
  ErroDeComentario: class extends Error {
    constructor(readonly codigo: string) {
      super("falhou");
    }
  },
}));

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () =>
    papelOk
      ? { ok: true, user: { id: "u1", idioma: "pt-BR" }, org: { orgId: org, name: "Empresa" } }
      : { ok: false, response: new Response(JSON.stringify({ error: { code: "forbidden" } }), { status: 403 }) },
}));
vi.mock("@/lib/channels/meta-social/comentarios", () => ({
  ErroDeComentario,
  contaDaOrganizacao: (...a: unknown[]) => contaDaOrganizacao(...a),
  listarMidias: (...a: unknown[]) => listar(...a),
}));
vi.mock("@/lib/channels/meta-social/instagram-login", () => ({ baseDaGraph: () => "https://graph.instagram.com/v25.0", modoDaSessao: () => "instagram_login" }));

import { GET } from "./[igId]/midias/route";

const ctx = (igId: string) => ({ params: Promise.resolve({ igId }) });
const req = () => new Request("https://x/api") as never;

beforeEach(() => {
  org = "org-A";
  papelOk = true;
  dona = { token: "TOKEN-SECRETO", metadata: null };
  listar.mockReset().mockResolvedValue([{ id: "m1", legenda: "Molde novo", produto: "REELS", link: null, miniatura: null, publicadaEm: "2026-11-29T10:00:00Z", comentarios: 3 }]);
  contaDaOrganizacao.mockReset().mockImplementation(async () => dona);
});

describe("GET /fluxos/contas/:igId/midias", () => {
  it("lista as publicações e nunca devolve o token", async () => {
    const r = await GET(req(), ctx("17841400000000000"));
    expect(r.status).toBe(200);
    const texto = await r.text();
    expect(texto).toContain("Molde novo");
    expect(texto).not.toContain("TOKEN-SECRETO");
    // O token é lido pela organização da SESSÃO, e o id da conta é só o que se procura dentro dela.
    expect(contaDaOrganizacao).toHaveBeenCalledWith(expect.anything(), "org-A", "17841400000000000");
  });

  it("conta que não é da organização responde como se não existisse, sem ir à Meta", async () => {
    dona = null;
    expect((await GET(req(), ctx("17841400000000000"))).status).toBe(404);
    expect(listar).not.toHaveBeenCalled();
  });

  it("id que não é número de conta: 404 sem ler credencial", async () => {
    expect((await GET(req(), ctx("../../etc"))).status).toBe(404);
    expect(contaDaOrganizacao).not.toHaveBeenCalled();
  });

  it("sem papel de manager: 403", async () => {
    papelOk = false;
    expect((await GET(req(), ctx("17841400000000000"))).status).toBe(403);
  });

  it("a Meta fora do ar vira 502 legível, sem vazar detalhe", async () => {
    listar.mockRejectedValue(new ErroDeComentario("meta_indisponivel"));
    const r = await GET(req(), ctx("17841400000000000"));
    expect(r.status).toBe(502);
    expect(await r.text()).not.toContain("TOKEN-SECRETO");
  });
});
