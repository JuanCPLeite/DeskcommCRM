import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * O relatório do fluxo pela API: o contador (todas as execuções, por gatilho e por node), a lista de quem
 * passou e a ficha de uma pessoa. O store é o REAL contra o banco em memória; só a autorização é trocada.
 */
import { bancoFalso, type BancoFalso } from "@/lib/fluxos/banco-falso.test-util";

let banco: BancoFalso;
let org = "org-A";
let papelOk = true;

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => banco.db }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () =>
    papelOk
      ? { ok: true, user: { id: "user-1", idioma: "pt-BR" }, org: { orgId: org, name: "Empresa" } }
      : { ok: false, response: new Response(JSON.stringify({ error: { code: "forbidden" } }), { status: 403 }) },
}));

import { GET as contadores } from "./[id]/contadores/route";
import { GET as pessoas } from "./[id]/pessoas/route";
import { GET as ficha } from "./[id]/pessoas/[contactId]/route";

const FLUXO = "11111111-1111-4111-8111-111111111111";
const C1 = "22222222-2222-4222-8222-222222222221";
const C2 = "22222222-2222-4222-8222-222222222222";
const C_OUTRA_ORG = "22222222-2222-4222-8222-222222222299";

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const ctxPessoa = (id: string, contactId: string) => ({ params: Promise.resolve({ id, contactId }) });
const get = (qs = "") => new Request(`https://x/api${qs}`) as never;
const corpo = async (r: Response) => (await r.json()) as { data?: Record<string, unknown>; error?: { code: string } };

const passo = (no: string, estado: string) => ({ no, tipo: "etiquetar", estado, em: "x" });

beforeEach(() => {
  org = "org-A";
  papelOk = true;
  banco = bancoFalso({
    fluxos: [
      {
        id: FLUXO,
        organization_id: "org-A",
        nome: "Molde",
        ativo: true,
        versao: 1,
        archived_at: null,
        rascunho: { gatilhos: [{ id: "g1" }, { id: "g2" }] },
        publicado: { gatilhos: [{ id: "g1" }, { id: "g2" }] },
      },
    ],
    contacts: [
      { id: C1, organization_id: "org-A", name: "Maria Silva", display_name: "@maria", email: "m@x.com", custom_fields: { cidade: "Cuiabá" } },
      { id: C2, organization_id: "org-A", name: "João Souza", display_name: "@joao" },
      { id: C_OUTRA_ORG, organization_id: "org-B", name: "Estranho" },
    ],
    fluxo_execucoes: [
      { id: "e1", organization_id: "org-A", fluxo_id: FLUXO, contact_id: C1, estado: "concluida", no_atual: null, motivo: null, historico: [passo("n1", "feito")], contexto: { _gatilhoId: "g1", _participanteId: "123", nome: "Maria" }, created_at: "2026-11-29T10:00:00Z" },
      { id: "e2", organization_id: "org-A", fluxo_id: FLUXO, contact_id: C2, estado: "falhou", no_atual: "n1", motivo: "fora_da_janela", historico: [passo("n1", "falhou")], contexto: { _gatilhoId: "g2" }, created_at: "2026-11-29T11:00:00Z" },
      { id: "e3", organization_id: "org-B", fluxo_id: FLUXO, contact_id: C_OUTRA_ORG, estado: "concluida", no_atual: null, motivo: null, historico: [passo("n1", "feito")], contexto: { _gatilhoId: "g1" }, created_at: "2026-11-29T12:00:00Z" },
    ],
  });
});

describe("GET /fluxos/:id/contadores", () => {
  it("conta por gatilho, por node e o total, sem misturar organizações", async () => {
    const r = await corpo(await contadores(get(), ctx(FLUXO)));
    const c = r.data!.contadores as Record<string, { entraram: number; passaram: number; falhas: number }>;
    expect(c["*"]).toMatchObject({ entraram: 2, passaram: 1, falhas: 1 });
    expect(c.g1).toMatchObject({ entraram: 1, passaram: 1 });
    expect(c.g2).toMatchObject({ entraram: 1, falhas: 1 });
    expect(c.n1).toMatchObject({ entraram: 2, passaram: 1, falhas: 1 });
    expect(r.data!.truncado).toBe(false);
  });

  it("lê além da primeira página (o contador é o real, não as últimas mil)", async () => {
    const muitas = Array.from({ length: 1500 }, (_, i) => ({
      id: `x${i}`, organization_id: "org-A", fluxo_id: FLUXO, contact_id: C1, estado: "concluida", no_atual: null, motivo: null,
      historico: [], contexto: { _gatilhoId: "g1" }, created_at: `2026-11-30T10:${String(i % 60).padStart(2, "0")}:00Z`,
    }));
    banco.tabelas.fluxo_execucoes!.push(...muitas);
    const r = await corpo(await contadores(get(), ctx(FLUXO)));
    expect((r.data!.contadores as Record<string, { entraram: number }>)["*"]!.entraram).toBe(1502);
  });

  it("sem papel de manager: 403; fluxo de outra organização: 404", async () => {
    papelOk = false;
    expect((await contadores(get(), ctx(FLUXO))).status).toBe(403);
    papelOk = true;
    org = "org-B";
    expect((await contadores(get(), ctx(FLUXO))).status).toBe(404);
  });
});

describe("GET /fluxos/:id/pessoas", () => {
  it("lista quem falhou no node, com nome e @", async () => {
    const r = await corpo(await pessoas(get("?no=n1&aba=erros"), ctx(FLUXO)));
    const lista = r.data!.pessoas as { contact_id: string; nome: string; usuario: string; motivo: string }[];
    expect(lista).toEqual([expect.objectContaining({ contact_id: C2, nome: "João Souza", usuario: "joao", motivo: "fora_da_janela" })]);
    expect(r.data!.total).toBe(1);
  });

  it("o gatilho lista só quem ele abriu, e o total (*) lista todos da organização", async () => {
    const g1 = await corpo(await pessoas(get("?no=g1&aba=entraram"), ctx(FLUXO)));
    expect((g1.data!.pessoas as { contact_id: string }[]).map((p) => p.contact_id)).toEqual([C1]);
    const todos = await corpo(await pessoas(get("?no=*&aba=entraram"), ctx(FLUXO)));
    expect((todos.data!.pessoas as { contact_id: string }[]).map((p) => p.contact_id).sort()).toEqual([C1, C2].sort());
  });

  it("a busca filtra pelo nome ou @, e o total acompanha", async () => {
    const r = await corpo(await pessoas(get("?no=*&aba=entraram&q=mari"), ctx(FLUXO)));
    expect((r.data!.pessoas as { nome: string }[]).map((p) => p.nome)).toEqual(["Maria Silva"]);
    expect(r.data!.total).toBe(1);
  });

  it("consulta inválida: 422", async () => {
    expect((await pessoas(get("?aba=erros"), ctx(FLUXO))).status).toBe(422);
    expect((await pessoas(get("?no=n1&aba=qualquer"), ctx(FLUXO))).status).toBe(422);
  });
});

describe("GET /fluxos/:id/pessoas/:contactId (a ficha)", () => {
  it("devolve o contato e cada passagem dele, sem as chaves internas do motor", async () => {
    const r = await corpo(await ficha(get(), ctxPessoa(FLUXO, C1)));
    expect((r.data!.contato as { name: string }).name).toBe("Maria Silva");
    const exec = (r.data!.execucoes as { id: string; variaveis: Record<string, unknown> }[])[0]!;
    expect(exec.id).toBe("e1");
    expect(exec.variaveis).toEqual({ nome: "Maria" });
  });

  it("contato de outra organização não abre, mesmo com o id certo", async () => {
    expect((await ficha(get(), ctxPessoa(FLUXO, C_OUTRA_ORG))).status).toBe(404);
  });

  it("ids que não são uuid: 404 sem ir ao banco", async () => {
    expect((await ficha(get(), ctxPessoa(FLUXO, "nao-e-uuid"))).status).toBe(404);
  });
});
