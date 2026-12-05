import { beforeEach, describe, expect, it, vi } from "vitest";

import { comentarNoNegocio } from "./comentario";

const emit = vi.fn();
vi.mock("@/lib/leads/activity-emitter", () => ({ emitLeadActivity: (...a: unknown[]) => emit(...a) }));

let lead: { id: string } | null;
const banco = { from: (): unknown => new Proxy({}, { get: (_x, p: string) => (p === "maybeSingle" ? async () => ({ data: lead, error: null }) : () => banco.from()) }) };
const db = banco as never;

beforeEach(() => {
  lead = { id: "l1" };
  emit.mockReset().mockResolvedValue({ ok: true });
});

describe("comentarNoNegocio", () => {
  it("grava uma nota na linha do tempo do negócio aberto, com o fluxo como origem", async () => {
    expect(await comentarNoNegocio(db, "org", "c1", "e1", "  Pediu desconto  ")).toBe("comentario:l1");
    expect(emit).toHaveBeenCalledWith(db, expect.objectContaining({ organizationId: "org", leadId: "l1", contactId: "c1", type: "note", sourceModule: "fluxo", sourceId: "e1", reason: "Pediu desconto" }));
  });
  it("recusa texto vazio sem escrever", async () => {
    await expect(comentarNoNegocio(db, "org", "c1", "e1", "  ")).rejects.toThrow(/vazio/);
    expect(emit).not.toHaveBeenCalled();
  });
  it("falha com motivo quando o contato não tem negócio aberto", async () => {
    lead = null;
    await expect(comentarNoNegocio(db, "org", "c1", "e1", "oi")).rejects.toThrow(/sem_negocio_aberto/);
    expect(emit).not.toHaveBeenCalled();
  });
  it("falha quando a nota não grava", async () => {
    emit.mockResolvedValueOnce({ ok: false, error: "x" });
    await expect(comentarNoNegocio(db, "org", "c1", "e1", "oi")).rejects.toThrow(/não deu para gravar/);
  });
});
