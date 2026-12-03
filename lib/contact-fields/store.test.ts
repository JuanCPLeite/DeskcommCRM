import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import type { CustomFieldDef } from "@/lib/schemas/settings";

import { atualizarDefinicao, criarDefinicao, excluirDefinicao, listarDefinicoes } from "./store";

type Linha = Record<string, unknown>;

/** Banco em memória mínimo: só o que o store usa, com a unicidade (organização, chave). */
function bancoMinimo(inicial: Linha[] = []) {
  const linhas: Linha[] = inicial.map((l) => ({ ...l }));
  const consultas: Array<{ op: string; filtros: Array<[string, unknown]> }> = [];

  function from(tabela: string) {
    if (tabela !== "contact_field_definitions") throw new Error(`tabela inesperada ${tabela}`);
    const filtros: Array<[string, unknown]> = [];
    let op = "select";
    let corpo: Linha = {};
    let ordem: { col: string; asc: boolean } | null = null;
    let teto: number | null = null;
    let unico = false;

    const executar = () => {
      consultas.push({ op, filtros: [...filtros] });
      const casam = () => linhas.filter((l) => filtros.every(([c, v]) => l[c] === v));
      if (op === "insert") {
        if (linhas.some((l) => l.organization_id === corpo.organization_id && l.key === corpo.key)) {
          return { data: null, error: { code: "23505", message: "duplicate key" } };
        }
        linhas.push({ id: `id-${linhas.length}`, ...corpo });
        return { data: null, error: null };
      }
      if (op === "update") {
        for (const l of casam()) Object.assign(l, corpo);
        return { data: null, error: null };
      }
      if (op === "delete") {
        const alvo = casam();
        for (const l of alvo) linhas.splice(linhas.indexOf(l), 1);
        return { data: alvo.map((l) => ({ id: l.id })), error: null };
      }
      let r = casam();
      if (ordem) {
        const { col, asc } = ordem;
        r = [...r].sort((a, b) => ((a[col] as number) - (b[col] as number)) * (asc ? 1 : -1));
      }
      if (teto !== null) r = r.slice(0, teto);
      return { data: unico ? (r[0] ?? null) : r, error: null };
    };

    const q: Record<string, unknown> = {
      select: () => q,
      insert: (c: Linha) => ((op = "insert"), (corpo = c), q),
      update: (c: Linha) => ((op = "update"), (corpo = c), q),
      delete: () => ((op = "delete"), q),
      eq: (c: string, v: unknown) => (filtros.push([c, v]), q),
      order: (col: string, o?: { ascending?: boolean }) => ((ordem = { col, asc: o?.ascending !== false }), q),
      limit: (n: number) => ((teto = n), q),
      maybeSingle: () => ((unico = true), q),
      then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) =>
        Promise.resolve().then(executar).then(ok, ko),
    };
    return q;
  }
  return { db: { from } as unknown as SupabaseClient, linhas, consultas };
}

const def = (key: string, extra: Partial<CustomFieldDef> = {}): CustomFieldDef => ({
  key,
  label: key.toUpperCase(),
  type: "text",
  ...extra,
});

describe("store de definições de campo do contato", () => {
  it("cria com escopo contato forçado e position crescente", async () => {
    const { db, linhas } = bancoMinimo();
    const a = await criarDefinicao(db, "org-1", def("cpf", { escopo: "negocio" }));
    const b = await criarDefinicao(db, "org-1", def("rg"));
    expect(a).toMatchObject({ ok: true, def: { key: "cpf", escopo: "contato" } });
    expect(b.ok).toBe(true);
    expect(linhas.map((l) => [l.key, l.position])).toEqual([
      ["cpf", 0],
      ["rg", 1],
    ]);
  });

  it("chave repetida na mesma organização vira chave_repetida; em outra organização pode", async () => {
    const { db } = bancoMinimo();
    await criarDefinicao(db, "org-1", def("cpf"));
    expect(await criarDefinicao(db, "org-1", def("cpf"))).toEqual({ ok: false, motivo: "chave_repetida" });
    expect((await criarDefinicao(db, "org-2", def("cpf"))).ok).toBe(true);
  });

  it("lista ordenada por position, pula linha inválida e filtra a organização", async () => {
    const { db, consultas } = bancoMinimo([
      { organization_id: "org-1", key: "b", position: 1, definicao: def("b", { escopo: "contato" }) },
      { organization_id: "org-1", key: "lixo", position: 2, definicao: { nada: true } },
      { organization_id: "org-1", key: "a", position: 0, definicao: def("a", { escopo: "contato" }) },
      { organization_id: "org-2", key: "z", position: 0, definicao: def("z", { escopo: "contato" }) },
    ]);
    const lista = await listarDefinicoes(db, "org-1");
    expect(lista.map((d) => d.key)).toEqual(["a", "b"]);
    expect(consultas.every((c) => c.filtros.some(([col, v]) => col === "organization_id" && v === "org-1"))).toBe(true);
  });

  it("atualiza sem mudar a key e devolve null quando não existe", async () => {
    const { db } = bancoMinimo();
    await criarDefinicao(db, "org-1", def("cpf"));
    const nova = await atualizarDefinicao(db, "org-1", "cpf", { label: "Novo", key: "outra" } as Partial<CustomFieldDef>);
    expect(nova).toMatchObject({ key: "cpf", label: "Novo", escopo: "contato" });
    expect((await listarDefinicoes(db, "org-1")).map((d) => d.key)).toEqual(["cpf"]);
    expect(await atualizarDefinicao(db, "org-1", "nao-existe", { label: "x" })).toBeNull();
  });

  it("atualizar com remover tira a chave da definição guardada (o merge sozinho nunca apaga)", async () => {
    const { db, linhas } = bancoMinimo();
    await criarDefinicao(db, "org-1", def("placa", { padrao: "^a$", mensagem_padrao: "x", options: [{ value: "a", label: "A" }] }));
    const sem = await atualizarDefinicao(db, "org-1", "placa", { label: "Placa" }, ["padrao", "mensagem_padrao", "options"]);
    expect(sem).not.toHaveProperty("padrao");
    expect(sem).not.toHaveProperty("mensagem_padrao");
    expect(sem).not.toHaveProperty("options");
    expect(linhas[0]!.definicao).not.toHaveProperty("padrao");
    // sem `remover`, o que não viaja continua como estava
    await criarDefinicao(db, "org-1", def("rg", { padrao: "^b$" }));
    expect(await atualizarDefinicao(db, "org-1", "rg", { label: "RG" })).toMatchObject({ padrao: "^b$" });
  });

  it("padrão em branco nunca é gravado, nem ao criar nem ao atualizar", async () => {
    const { db, linhas } = bancoMinimo();
    await criarDefinicao(db, "org-1", def("a", { padrao: "  ", mensagem_padrao: "" }));
    expect(linhas[0]!.definicao).not.toHaveProperty("padrao");
    expect(linhas[0]!.definicao).not.toHaveProperty("mensagem_padrao");
    await criarDefinicao(db, "org-1", def("b", { padrao: "^x$" }));
    await atualizarDefinicao(db, "org-1", "b", { padrao: "" });
    expect(linhas[1]!.definicao).not.toHaveProperty("padrao");
  });

  it("a position da próxima definição ignora outras organizações", async () => {
    const { db, linhas } = bancoMinimo([
      { organization_id: "org-2", key: "x", position: 9, definicao: def("x", { escopo: "contato" }) },
    ]);
    await criarDefinicao(db, "org-1", def("cpf"));
    expect(linhas.find((l) => l.organization_id === "org-1")?.position).toBe(0);
  });

  it("atualizar e excluir só alcançam a organização pedida (mesma chave nas duas)", async () => {
    const { db } = bancoMinimo();
    await criarDefinicao(db, "org-1", def("cpf"));
    await criarDefinicao(db, "org-2", def("cpf"));

    await atualizarDefinicao(db, "org-1", "cpf", { label: "Só da 1" });
    expect((await listarDefinicoes(db, "org-2"))[0]?.label).toBe("CPF");
    expect((await listarDefinicoes(db, "org-1"))[0]?.label).toBe("Só da 1");

    expect(await excluirDefinicao(db, "org-1", "cpf")).toBe(true);
    expect((await listarDefinicoes(db, "org-2")).map((d) => d.key)).toEqual(["cpf"]);
    expect(await listarDefinicoes(db, "org-1")).toEqual([]);
  });

  it("atualizar uma chave que só existe em outra organização devolve null", async () => {
    const { db } = bancoMinimo();
    await criarDefinicao(db, "org-2", def("cpf"));
    expect(await atualizarDefinicao(db, "org-1", "cpf", { label: "x" })).toBeNull();
    expect((await listarDefinicoes(db, "org-2"))[0]?.label).toBe("CPF");
  });

  it("definicao corrompida no banco: atualizar devolve null em vez de lançar", async () => {
    const { db } = bancoMinimo([
      { organization_id: "org-1", key: "cpf", position: 0, definicao: { lixo: true } },
    ]);
    expect(await atualizarDefinicao(db, "org-1", "cpf", { label: "x" })).toBeNull();
  });

  it("exclui: true na primeira vez, false depois", async () => {
    const { db } = bancoMinimo();
    await criarDefinicao(db, "org-1", def("cpf"));
    expect(await excluirDefinicao(db, "org-1", "cpf")).toBe(true);
    expect(await excluirDefinicao(db, "org-1", "cpf")).toBe(false);
  });
});
