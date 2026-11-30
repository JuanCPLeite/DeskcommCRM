import { beforeEach, describe, expect, it, vi } from "vitest";

import { avisarAEquipe } from "./notificar";

let contato: { id: string } | null;
const insert = vi.fn();
const db = {
  from: (t: string) =>
    t === "contacts"
      ? { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: contato, error: null }) }) }) }) }
      : { insert },
} as never;

beforeEach(() => {
  contato = { id: "c1" };
  insert.mockReset().mockResolvedValue({ error: null });
});

describe("avisarAEquipe", () => {
  it("grava um aviso informativo na Central apontando para o contato", async () => {
    expect(await avisarAEquipe(db, "org", "c1", " Lead quente ", " Pediu orçamento ")).toBe("aviso na Central");
    expect(insert).toHaveBeenCalledWith({ organization_id: "org", kind: "other", severity: "info", title: "Lead quente", body: "Pediu orçamento", ref_kind: "contact", ref_id: "c1" });
  });
  it("recusa título vazio sem escrever nada", async () => {
    await expect(avisarAEquipe(db, "org", "c1", "  ", "x")).rejects.toThrow(/sem título/);
    expect(insert).not.toHaveBeenCalled();
  });
  it("recusa contato que não é da organização", async () => {
    contato = null;
    await expect(avisarAEquipe(db, "org", "c1", "t", "m")).rejects.toThrow(/não existe mais/);
    expect(insert).not.toHaveBeenCalled();
  });
  it("falha com o código quando o banco recusa", async () => {
    insert.mockResolvedValueOnce({ error: { code: "23514", message: "x" } });
    await expect(avisarAEquipe(db, "org", "c1", "t", "")).rejects.toThrow(/23514/);
  });
});
