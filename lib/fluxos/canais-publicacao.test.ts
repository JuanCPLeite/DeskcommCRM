import { describe, expect, it } from "vitest";

import { problemasDeCanal } from "./canais";

const contas = [
  { ig_id: "ig-1", canal: "instagram" as const },
  { ig_id: "wa-1", canal: "whatsapp" as const },
];
const gat = (tipo: string, conta: string | null) => ({ id: "g", tipo, palavras: [], modo: "qualquer", conta, resposta_publica: [], mapeamento: [] }) as never;
const no = (tipo: string, extra: object = {}) => ({ id: "n", tipo, ...extra }) as never;

describe("problemasDeCanal", () => {
  it("webhook e manual exigem um número de WhatsApp", () => {
    expect(problemasDeCanal({ gatilhos: [gat("webhook", null)], nos: [] }, contas)[0]).toContain("precisa de um número de WhatsApp");
    expect(problemasDeCanal({ gatilhos: [gat("manual", "ig-1")], nos: [] }, contas)[0]).toContain("não existe no Instagram");
    expect(problemasDeCanal({ gatilhos: [gat("webhook", "wa-1")], nos: [] }, contas)).toEqual([]);
  });
  it("passo que não serve a nenhum canal do fluxo trava; o que serve a parte só avisa", () => {
    const f = { gatilhos: [gat("webhook", "wa-1")], nos: [no("responder_comentario", { textos: ["x"] })] };
    expect(problemasDeCanal(f, contas)[0]).toContain("não funciona em WhatsApp");
    expect(problemasDeCanal({ gatilhos: [gat("dm", "wa-1")], nos: [no("mensagem", { envio: "dentro_da_janela" })] }, contas)).toEqual([]);
  });
  it("DM no Instagram com resposta privada é permitida (existe onde há comentário)", () => {
    expect(problemasDeCanal({ gatilhos: [gat("comentario", "ig-1")], nos: [no("mensagem", { envio: "resposta_privada" })] }, contas)).toEqual([]);
  });
});
