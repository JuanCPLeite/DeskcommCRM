import { beforeEach, describe, expect, it, vi } from "vitest";

type Linha = Record<string, unknown>;

/** Banco em memória só com o que o store usa: select/order/limit/maybeSingle/eq/insert/update/delete. */
function criarBanco(inicial: Linha[] = []) {
  const linhas: Linha[] = inicial.map((l) => ({ ...l }));
  let falhaProxima: string | null = null;
  const from = (_t: string) => {
    const filtros: Array<[string, unknown]> = [];
    let op: "select" | "insert" | "update" | "delete" = "select";
    let corpo: Linha = {};
    let ordem: { col: string; asc: boolean } | null = null;
    let teto: number | null = null;
    let unico = false;
    const executar = (): { data: unknown; error: { code: string; message: string } | null } => {
      if (falhaProxima) {
        const message = falhaProxima;
        falhaProxima = null;
        return { data: null, error: { code: "XX000", message } };
      }
      if (op === "insert") {
        const dup = linhas.some((l) => l.organization_id === corpo.organization_id && l.key === corpo.key);
        if (dup) return { data: null, error: { code: "23505", message: "dup" } };
        linhas.push({ ...corpo });
        return { data: null, error: null };
      }
      let alvo = linhas.filter((l) => filtros.every(([c, v]) => l[c] === v));
      if (op === "update") {
        for (const l of alvo) Object.assign(l, corpo);
        return { data: null, error: null };
      }
      if (op === "delete") {
        for (const l of alvo) linhas.splice(linhas.indexOf(l), 1);
        return { data: alvo.map((l) => ({ id: l.key })), error: null };
      }
      if (ordem) {
        const { col, asc } = ordem;
        alvo = [...alvo].sort((a, b) => ((a[col] as number) - (b[col] as number)) * (asc ? 1 : -1));
      }
      if (teto !== null) alvo = alvo.slice(0, teto);
      return { data: unico ? (alvo[0] ?? null) : alvo, error: null };
    };
    const q: Record<string, unknown> = {
      select: () => q,
      insert: (c: Linha) => ((op = "insert"), (corpo = c), q),
      update: (c: Linha) => ((op = "update"), (corpo = c), q),
      delete: () => ((op = "delete"), q),
      eq: (c: string, v: unknown) => (filtros.push([c, v]), q),
      order: (col: string, o?: { ascending?: boolean }) => ((ordem = { col, asc: o?.ascending !== false }), q),
      limit: (n: number) => ((teto = n), q),
      maybeSingle: () => ((unico = true), Promise.resolve(executar())),
      then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(executar()).then(ok, ko),
    };
    return q;
  };
  return { db: { from }, linhas, falharProxima: (m: string) => void (falhaProxima = m) };
}

let banco: ReturnType<typeof criarBanco>;
let papel: "viewer" | "agent" | "manager" = "manager";
let orgAtiva = "org-A";
const RANK = { viewer: 1, agent: 2, manager: 3 } as const;
const auditar = vi.fn(async (_e: unknown) => undefined);

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => banco.db }));
vi.mock("@/lib/audit", () => ({ audit: (e: unknown) => auditar(e) }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: async () => null }));
vi.mock("@/lib/auth/server", () => ({ mfaEmDivida: async () => false }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async (min: "viewer" | "agent" | "manager") =>
    RANK[papel] >= RANK[min]
      ? { ok: true, user: { id: "u1" }, org: { orgId: orgAtiva, name: "Empresa" } }
      : { ok: false, response: new Response(JSON.stringify({ error: { code: "forbidden" } }), { status: 403 }) },
}));

import { DELETE, PATCH } from "./[key]/route";
import { GET, POST } from "./route";

const req = (corpo?: unknown) =>
  new Request("http://x/api/v1/contact-fields", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  }) as never;
const ctx = (key: string) => ({ params: Promise.resolve({ key }) });
const def = (key: string, extra: Record<string, unknown> = {}) => ({ key, label: key.toUpperCase(), type: "text", ...extra });
const json = async (r: Response) => (await r.json()) as { data: { definicao: Record<string, unknown> & { escopo?: string }; definicoes: { key: string }[]; excluido?: boolean }; error?: { code: string } };

beforeEach(() => {
  papel = "manager";
  orgAtiva = "org-A";
  auditar.mockClear();
  banco = criarBanco();
});

describe("/api/v1/contact-fields", () => {
  it("viewer e agent recebem 403 ao escrever (e nada é gravado nem auditado)", async () => {
    for (const p of ["viewer", "agent"] as const) {
      papel = p;
      expect((await POST(req(def("cpf")))).status).toBe(403);
      expect((await PATCH(req({ label: "x" }), ctx("cpf"))).status).toBe(403);
      expect((await DELETE(req(), ctx("cpf"))).status).toBe(403);
    }
    expect(banco.linhas).toHaveLength(0);
    expect(auditar).not.toHaveBeenCalled();
  });

  it("viewer não lê; agent lê", async () => {
    papel = "viewer";
    expect((await GET()).status).toBe(403);
    papel = "agent";
    expect((await GET()).status).toBe(200);
  });

  it("manager cria (201, escopo contato forçado) e o GET devolve; audita uma vez", async () => {
    const r = await POST(req(def("cpf", { escopo: "negocio" })));
    expect(r.status).toBe(201);
    expect((await json(r)).data.definicao.escopo).toBe("contato");
    expect(auditar).toHaveBeenCalledTimes(1);
    expect(auditar.mock.calls[0]![0]).toMatchObject({ action: "contact_field.created", organizationId: "org-A" });
    const lista = await json(await GET());
    expect(lista.data.definicoes.map((d: { key: string }) => d.key)).toEqual(["cpf"]);
  });

  it("chave repetida: 409 custom_field_key_taken, sem auditoria", async () => {
    await POST(req(def("cpf")));
    auditar.mockClear();
    const r = await POST(req(def("cpf")));
    expect(r.status).toBe(409);
    expect((await json(r)).error?.code).toBe("custom_field_key_taken");
    expect(auditar).not.toHaveBeenCalled();
  });

  it("tipo `file` é 422 no POST e no PATCH: o anexo é do negócio, a ficha do contato não o guarda", async () => {
    const r = await POST(req(def("contrato", { type: "file" })));
    expect(r.status).toBe(422);
    expect((await json(r)).error?.code).toBe("validation_failed");
    expect(banco.linhas).toHaveLength(0);
    await POST(req(def("cpf")));
    const p = await PATCH(req({ type: "file" }), ctx("cpf"));
    expect(p.status).toBe(422);
    expect(banco.linhas[0]).toMatchObject({ key: "cpf" });
    expect((banco.linhas[0]!.definicao as { type: string }).type).toBe("text");
  });

  it("chave inválida (1abc) é 422 validation_failed", async () => {
    const r = await POST(req(def("1abc")));
    expect(r.status).toBe(422);
    expect((await json(r)).error?.code).toBe("validation_failed");
    expect(banco.linhas).toHaveLength(0);
  });

  it("PATCH atualiza e audita uma vez; trocar a key é 422; inexistente é 404", async () => {
    await POST(req(def("cpf")));
    auditar.mockClear();
    const ok = await PATCH(req({ label: "Documento" }), ctx("cpf"));
    expect(ok.status).toBe(200);
    expect((await json(ok)).data.definicao).toMatchObject({ key: "cpf", label: "Documento" });
    expect(auditar).toHaveBeenCalledTimes(1);
    expect(auditar.mock.calls[0]![0]).toMatchObject({ action: "contact_field.updated" });

    auditar.mockClear();
    expect((await PATCH(req({ key: "outro" }), ctx("cpf"))).status).toBe(422);
    expect((await PATCH(req({ label: "x" }), ctx("nao_existe"))).status).toBe(404);
    expect(auditar).not.toHaveBeenCalled();
  });

  describe("padrão (regex)", () => {
    const guardado = () => banco.linhas[0]!.definicao as Record<string, unknown>;

    it("POST com regex quebrada: 422 validation_failed com detalhe em padrao, sem gravar nem auditar", async () => {
      const r = await POST(req(def("placa", { padrao: "^(" })));
      expect(r.status).toBe(422);
      const corpo = (await r.json()) as { error: { code: string; details: Array<{ path: string }> } };
      expect(corpo.error.code).toBe("validation_failed");
      expect(corpo.error.details.map((d) => d.path)).toEqual(["padrao"]);
      expect(banco.linhas).toHaveLength(0);
      expect(auditar).not.toHaveBeenCalled();
    });

    it("PATCH com regex quebrada: 422, a definição e a auditoria ficam como estavam", async () => {
      await POST(req(def("placa", { padrao: "^[A-Z]+$" })));
      auditar.mockClear();
      const r = await PATCH(req({ padrao: "[" }), ctx("placa"));
      expect(r.status).toBe(422);
      expect((await json(r)).error?.code).toBe("validation_failed");
      expect(guardado().padrao).toBe("^[A-Z]+$");
      expect(auditar).not.toHaveBeenCalled();
    });

    it("POST e PATCH com regex válida gravam o padrão", async () => {
      expect((await POST(req(def("placa", { padrao: "^[A-Z]{3}$" })))).status).toBe(201);
      expect(guardado().padrao).toBe("^[A-Z]{3}$");
      expect((await PATCH(req({ padrao: "^[0-9]+$" }), ctx("placa"))).status).toBe(200);
      expect(guardado().padrao).toBe("^[0-9]+$");
    });

    it("PATCH com padrao null remove a chave (e a mensagem, e as opções) da definição guardada", async () => {
      await POST(
        req(def("sit", { type: "select", options: [{ value: "a", label: "A" }], padrao: "^a$", mensagem_padrao: "so a" })),
      );
      auditar.mockClear();
      const r = await PATCH(req({ padrao: null, mensagem_padrao: null, options: null }), ctx("sit"));
      expect(r.status).toBe(200);
      for (const k of ["padrao", "mensagem_padrao", "options"]) expect(guardado()).not.toHaveProperty(k);
      expect(Object.keys((await json(r)).data.definicao)).not.toContain("padrao");
      expect(auditar.mock.calls[0]![0]).toMatchObject({
        metadata: { campos: expect.arrayContaining(["padrao", "mensagem_padrao", "options"]) },
      });
    });

    it('PATCH com padrao "" (ou só espaços) remove a chave: nunca grava padrão vazio', async () => {
      await POST(req(def("placa", { padrao: "^a$", mensagem_padrao: "x" })));
      expect((await PATCH(req({ padrao: "   ", mensagem_padrao: "" }), ctx("placa"))).status).toBe(200);
      expect(guardado()).not.toHaveProperty("padrao");
      expect(guardado()).not.toHaveProperty("mensagem_padrao");
    });

    it('POST com padrao "" ou null não grava a chave', async () => {
      expect((await POST(req(def("a", { padrao: "" })))).status).toBe(201);
      expect((await POST(req(def("b", { padrao: null })))).status).toBe(201);
      for (const l of banco.linhas) expect(l.definicao).not.toHaveProperty("padrao");
    });
  });

  it("DELETE remove e audita uma vez; inexistente é 404", async () => {
    await POST(req(def("cpf")));
    auditar.mockClear();
    const r = await DELETE(req(), ctx("cpf"));
    expect(r.status).toBe(200);
    expect((await json(r)).data).toEqual({ excluido: true });
    expect(auditar).toHaveBeenCalledTimes(1);
    expect(auditar.mock.calls[0]![0]).toMatchObject({ action: "contact_field.deleted" });
    auditar.mockClear();
    expect((await DELETE(req(), ctx("cpf"))).status).toBe(404);
    expect(auditar).not.toHaveBeenCalled();
  });

  it("a organização B nunca vê, edita nem apaga campo da A", async () => {
    await POST(req(def("cpf")));
    orgAtiva = "org-B";
    expect((await json(await GET())).data.definicoes).toEqual([]);
    expect((await PATCH(req({ label: "invasor" }), ctx("cpf"))).status).toBe(404);
    expect((await DELETE(req(), ctx("cpf"))).status).toBe(404);
    expect(banco.linhas).toHaveLength(1);
    expect(banco.linhas[0]).toMatchObject({ organization_id: "org-A" });
  });

  it("a mesma chave em duas organizações não colide", async () => {
    await POST(req(def("cpf")));
    orgAtiva = "org-B";
    expect((await POST(req(def("cpf")))).status).toBe(201);
  });

  it("erro de banco vira 500 sem vazar a mensagem", async () => {
    banco.falharProxima("segredo interno do banco");
    const r = await GET();
    expect(r.status).toBe(500);
    expect(JSON.stringify(await r.json())).not.toContain("segredo interno");
  });
});
