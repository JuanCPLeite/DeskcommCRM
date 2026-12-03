import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `GET /api/v1/contacts/campos-de-contato` lê TABELA PRIMEIRO: a definição apagada
 * em Configurações › Campos não volta do `settings` do funil, onde a migration a
 * deixou. O legado só responde se a tabela não puder ser lida.
 */
let tabela: Array<{ organization_id: string; definicao: unknown }> = [];
let funis: unknown[] = [];
let tabelaComErro = false;

function banco() {
  const from = (nome: string) => {
    const filtros: Array<[string, unknown]> = [];
    const resultado = () => {
      if (nome === "contact_field_definitions") {
        if (tabelaComErro) return { data: null, error: { message: "boom" } };
        return {
          data: tabela
            .map((l, i) => ({ position: i, ...l }))
            .filter((l) => filtros.every(([c, v]) => (l as Record<string, unknown>)[c] === v)),
          error: null,
        };
      }
      return { data: funis.map((settings) => ({ settings })), error: null };
    };
    const q: Record<string, unknown> = {
      select: () => q,
      eq: (c: string, v: unknown) => (filtros.push([c, v]), q),
      order: () => q,
      then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) =>
        Promise.resolve().then(resultado).then(ok, ko),
    };
    return q;
  };
  return { from };
}

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => banco() }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () => ({ ok: true, user: { id: "u1" }, org: { orgId: "org-1", name: "Empresa" } }),
}));

import { GET } from "./route";

const campo = (key: string, label: string) => ({ key, label, type: "text", escopo: "contato" });
const chaves = async () => {
  const corpo = (await (await GET()).json()) as { data: { definicoes: Array<{ key: string }> } };
  return corpo.data.definicoes.map((d) => d.key);
};

beforeEach(() => {
  tabela = [];
  funis = [];
  tabelaComErro = false;
});

describe("GET /api/v1/contacts/campos-de-contato", () => {
  it("lista a tabela e não o legado que a migration deixou no funil", async () => {
    tabela = [{ organization_id: "org-1", definicao: campo("cpf", "CPF") }];
    funis = [{ fields: [campo("cpf", "CPF"), campo("rg", "RG")] }];
    expect(await chaves()).toEqual(["cpf"]);
  });

  it("campo APAGADO da tabela (tabela vazia) não reaparece do funil", async () => {
    funis = [{ fields: [campo("rg", "RG")] }];
    expect(await chaves()).toEqual([]);
  });

  it("tabela que não lê: cai para o legado do funil", async () => {
    tabelaComErro = true;
    funis = [{ fields: [campo("rg", "RG")] }];
    expect(await chaves()).toEqual(["rg"]);
  });
});
