import { beforeEach, describe, expect, it, vi } from "vitest";

import { passarAoAtendente } from "./atendente";

let membro: { user_id: string; role: string } | null;
const rpc = vi.fn();
const banco = {
  from: (): unknown => new Proxy({}, { get: (_x, p: string) => (p === "maybeSingle" ? async () => ({ data: membro, error: null }) : () => banco.from()) }),
  rpc,
};
const db = banco as never;

beforeEach(() => {
  membro = { user_id: "u1", role: "agent" };
  rpc.mockReset().mockImplementation(async (nome: string) => (nome === "fn_passar_conversas_do_contato" ? { data: 2, error: null } : { data: null, error: null }));
});

describe("passarAoAtendente", () => {
  it("passa a carteira e as conversas pelas portas únicas, com a origem automação", async () => {
    expect(await passarAoAtendente(db, "org", "c1", "u1")).toBe("carteira e 2 conversa(s)");
    expect(rpc).toHaveBeenNthCalledWith(1, "fn_definir_carteira_do_cliente", { p_org: "org", p_actor: null, p_contact: "c1", p_dono: "u1", p_origem: "automacao" });
    expect(rpc).toHaveBeenNthCalledWith(2, "fn_passar_conversas_do_contato", { p_org: "org", p_contact: "c1", p_dono: "u1" });
  });
  it("recusa quem não é membro ativo, sem escrever nada", async () => {
    membro = null;
    await expect(passarAoAtendente(db, "org", "c1", "u1")).rejects.toThrow(/atendente_fora_da_organizacao/);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("recusa visualizador", async () => {
    membro = { user_id: "u1", role: "viewer" };
    await expect(passarAoAtendente(db, "org", "c1", "u1")).rejects.toThrow(/atendente_sem_permissao_de_atender/);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("falha com o código quando a carteira não passa, e não mexe nas conversas", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "x" } });
    await expect(passarAoAtendente(db, "org", "c1", "u1")).rejects.toThrow(/42501/);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
