import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A API de fluxos de ponta a ponta contra o banco em memória: as GUARDAS (papel, suporte, formato) e o
 * comportamento (criar, salvar rascunho, publicar, ativar, importar, exportar, arquivar, isolamento).
 * O store é o REAL; só o banco, a autorização e a auditoria são substituídos.
 */
import { bancoFalso, type BancoFalso } from "@/lib/fluxos/banco-falso.test-util";

let banco: BancoFalso;
let papelOk = true;
let suporteBloqueia = false;
let org = "org-A";
const audit = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => banco.db }));
vi.mock("@/lib/impersonate/support", () => ({
  requireSupportWrite: async () => (suporteBloqueia ? new Response(JSON.stringify({ error: { code: "support_readonly" } }), { status: 403 }) : null),
}));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () =>
    papelOk
      ? { ok: true, user: { id: "user-1", idioma: "pt-BR" }, org: { orgId: org, name: "Empresa" } }
      : { ok: false, response: new Response(JSON.stringify({ error: { code: "forbidden" } }), { status: 403 }) },
}));
vi.mock("@/lib/audit", () => ({ audit: (...a: unknown[]) => audit(...a) }));

import { GET as ativarGET } from "./[id]/route";
import { POST as ativar } from "./[id]/ativar/route";
import { GET as exportar } from "./[id]/exportar/route";
import { GET as execucoes } from "./[id]/execucoes/route";
import { POST as publicar } from "./[id]/publicar/route";
import { DELETE, PATCH } from "./[id]/route";
import { POST as importar } from "./importar/route";
import { GET as listar, POST as criar } from "./route";

const ID = "11111111-1111-4111-8111-111111111111";
const post = (corpo: unknown) => new Request("https://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) }) as never;
const patch = (corpo: unknown) => new Request("https://x/api", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) }) as never;
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const corpoDe = async (r: Response) => (await r.json()) as { data?: Record<string, unknown>; error?: { code: string; details?: { problemas?: string[] } } };

const VALIDO = {
  versao: 1,
  nome: "Molde",
  gatilhos: [{ id: "g1", tipo: "comentario", palavras: ["molde"], modo: "contem", conta: "ig-9" }],
  nos: [{ id: "n1", tipo: "etiquetar", etiqueta: "x" }],
  ligacoes: [{ de: "g1", porta: "saida", para: "n1" }],
};

beforeEach(() => {
  banco = bancoFalso();
  papelOk = true;
  suporteBloqueia = false;
  org = "org-A";
  audit.mockClear();
});

async function criado(): Promise<string> {
  const r = await criar(post({ nome: "Molde" }));
  expect(r.status).toBe(201);
  return (await corpoDe(r)).data!.id as string;
}

describe("guardas", () => {
  it("sem papel de manager nenhuma rota responde", async () => {
    papelOk = false;
    expect((await listar()).status).toBe(403);
    expect((await criar(post({ nome: "x" }))).status).toBe(403);
    expect((await publicar(post({}), ctx(ID))).status).toBe(403);
    expect((await importar(post({ fluxo: VALIDO }))).status).toBe(403);
    expect(banco.tabelas.fluxos ?? []).toHaveLength(0);
  });

  it("suporte só-leitura não escreve, e a escrita nem chega ao banco", async () => {
    suporteBloqueia = true;
    expect((await criar(post({ nome: "x" }))).status).toBe(403);
    expect((await importar(post({ fluxo: VALIDO }))).status).toBe(403);
    expect((await ativar(post({ ativo: true }), ctx(ID))).status).toBe(403);
    expect(banco.tabelas.fluxos ?? []).toHaveLength(0);
  });

  it("corpo fora do formato e id que não é uuid", async () => {
    expect((await criar(post({ nome: "" }))).status).toBe(400);
    expect((await criar(post({ nome: "x", extra: 1 }))).status).toBe(400);
    expect((await publicar(post({}), ctx("nao-e-uuid"))).status).toBe(404);
  });
});

describe("ciclo do fluxo", () => {
  it("cria em rascunho e aparece na lista, inativo e sem publicação", async () => {
    const id = await criado();
    const lista = (await corpoDe(await listar())).data!.fluxos as { id: string; ativo: boolean; publicado: boolean }[];
    expect(lista).toEqual([expect.objectContaining({ id, ativo: false, publicado: false })]);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "fluxo.created", resourceId: id }));
  });

  it("salva o rascunho (forma válida) e recusa forma inválida com o caminho do problema", async () => {
    const id = await criado();
    expect((await PATCH(patch({ fluxo: VALIDO }), ctx(id))).status).toBe(200);
    const ruim = await PATCH(patch({ fluxo: { ...VALIDO, nos: [{ id: "n1", tipo: "voar" }] } }), ctx(id));
    expect(ruim.status).toBe(422);
    expect((await corpoDe(ruim)).error!.details!.problemas!.join(" ")).toMatch(/nos/);
  });

  it("publicar grafo com ligação solta: 422 com a lista e a versão NÃO sobe", async () => {
    const id = await criado();
    await PATCH(patch({ fluxo: { ...VALIDO, ligacoes: [] } }), ctx(id));
    const r = await publicar(post({}), ctx(id));
    expect(r.status).toBe(422);
    expect((await corpoDe(r)).error!.details!.problemas!.join(" ")).toMatch(/sem passo/);
    expect((await corpoDe(await ativarGET(new Request("https://x") as never, ctx(id)))).data!.versao).toBe(0);
  });

  it("publica, e só então ativa; ativar sem publicado é 409", async () => {
    const id = await criado();
    await PATCH(patch({ fluxo: VALIDO }), ctx(id));
    expect((await ativar(post({ ativo: true }), ctx(id))).status).toBe(409);
    const pub = await publicar(post({}), ctx(id));
    expect((await corpoDe(pub)).data).toMatchObject({ versao: 1 });
    const lig = await ativar(post({ ativo: true }), ctx(id));
    expect(lig.status).toBe(200);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "fluxo.activated" }));
    await ativar(post({ ativo: false }), ctx(id));
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "fluxo.deactivated" }));
  });

  it("arquivar tira da lista", async () => {
    const id = await criado();
    expect((await DELETE(post({}), ctx(id))).status).toBe(200);
    expect(((await corpoDe(await listar())).data!.fluxos as unknown[]).length).toBe(0);
  });

  it("lista as execuções do fluxo", async () => {
    const id = await criado();
    banco.tabelas.fluxo_execucoes = [
      { id: "e1", organization_id: "org-A", fluxo_id: id, estado: "falhou", no_atual: "n1", motivo: "x", contact_id: "c1", evento_chave: "comment:1", created_at: "2026-11-28T10:00:00Z" },
      { id: "e2", organization_id: "org-B", fluxo_id: id, estado: "concluida", no_atual: null, motivo: null, contact_id: "c9", evento_chave: "comment:2", created_at: "2026-11-28T11:00:00Z" },
    ];
    const r = await corpoDe(await execucoes(new Request("https://x") as never, ctx(id)));
    expect((r.data!.execucoes as { id: string }[]).map((e) => e.id)).toEqual(["e1"]);
  });
});

describe("importar e exportar", () => {
  it("importa o JSON válido como rascunho NOVO, e a conta da instalação de origem some do gatilho", async () => {
    const r = await importar(post({ fluxo: VALIDO }));
    expect(r.status).toBe(201);
    const linha = banco.tabelas.fluxos![0]!;
    expect(linha.ativo).toBe(false);
    expect((linha.rascunho as { gatilhos: { conta: unknown }[] }).gatilhos[0]!.conta).toBeNull();
  });

  it("arquivo inválido: 422 com o caminho de cada problema, e nada é criado", async () => {
    const r = await importar(post({ fluxo: { nome: "x", gatilhos: [] } }));
    expect(r.status).toBe(422);
    expect((await corpoDe(r)).error!.details!.problemas!.length).toBeGreaterThan(0);
    expect(banco.tabelas.fluxos ?? []).toHaveLength(0);
  });

  it("exporta como arquivo .json, no formato que a importação lê (ida e volta)", async () => {
    const id = await criado();
    await PATCH(patch({ fluxo: VALIDO }), ctx(id));
    const r = await exportar(new Request("https://x") as never, ctx(id));
    expect(r.headers.get("content-disposition")).toMatch(/attachment; filename="molde\.json"/);
    const arquivo = JSON.parse(await r.text()) as unknown;
    expect((await importar(post({ fluxo: arquivo }))).status).toBe(201);
    expect((arquivo as { gatilhos: { conta: unknown }[] }).gatilhos[0]!.conta).toBeNull();
  });
});

describe("isolamento entre organizações", () => {
  it("a organização B não lê, não edita, não publica nem arquiva o fluxo da A", async () => {
    const id = await criado();
    org = "org-B";
    expect((await ativarGET(new Request("https://x") as never, ctx(id))).status).toBe(404);
    expect((await PATCH(patch({ fluxo: VALIDO }), ctx(id))).status).toBe(404);
    expect((await publicar(post({}), ctx(id))).status).toBe(404);
    expect((await DELETE(post({}), ctx(id))).status).toBe(404);
    expect(((await corpoDe(await listar())).data!.fluxos as unknown[]).length).toBe(0);
  });
});
