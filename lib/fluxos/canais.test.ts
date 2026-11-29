import { describe, expect, it } from "vitest";

import { avisosDeCanal, canaisDoFluxo, canaisDoPassoNoFluxo, canalDoGatilho, type ContaComCanal } from "./canais";
import { lerFluxo, type Fluxo } from "./schema";

const CONTAS: ContaComCanal[] = [
  { ig_id: "ig-1", canal: "instagram" },
  { ig_id: "wa-1", canal: "whatsapp" },
];

function fluxo(gatilhos: unknown[], nos: unknown[] = []): Fluxo {
  const r = lerFluxo({ nome: "T", gatilhos, nos, ligacoes: [] });
  if (!r.ok) throw new Error(r.problemas.join("|"));
  return r.fluxo;
}
const g = (extra: Record<string, unknown> = {}) => ({ id: "g1", tipo: "dm", palavras: [], modo: "qualquer", ...extra });

describe("canais do fluxo", () => {
  it("vem da conta de cada gatilho; gatilho sem conta vale em TODAS as contas conectadas", () => {
    expect(canaisDoFluxo(fluxo([g({ conta: "ig-1" })]), CONTAS)).toEqual(["instagram"]);
    expect(canaisDoFluxo(fluxo([g()]), CONTAS)).toEqual(["instagram", "whatsapp"]);
    expect(canaisDoFluxo(fluxo([g({ conta: "ig-1" }), { ...g({ conta: "wa-1" }), id: "g2" }]), CONTAS)).toEqual(["instagram", "whatsapp"]);
    expect(canaisDoFluxo(fluxo([g({ conta: "desconhecida" })]), CONTAS)).toEqual([]);
  });

  it("o ícone do gatilho é o da conta dele", () => {
    expect(canalDoGatilho({ conta: "wa-1" }, CONTAS)).toBe("whatsapp");
    expect(canalDoGatilho({ conta: null }, CONTAS)).toBeNull();
  });
});

describe("avisos de canal", () => {
  const resp = { id: "n1", tipo: "responder_comentario", textos: ["oi"] };
  const privada = { id: "n2", tipo: "mensagem", envio: "resposta_privada", conteudos: [{ tipo: "texto", texto: "oi", botoes: [] }] };
  const comum = { id: "n3", tipo: "mensagem", envio: "dentro_da_janela", conteudos: [{ tipo: "texto", texto: "oi", botoes: [] }] };

  it("fluxo só de Instagram: nenhum aviso para passos de comentário", () => {
    expect(avisosDeCanal(fluxo([g({ tipo: "comentario", conta: "ig-1" })], [resp, privada, comum]), CONTAS)).toEqual({});
  });

  it("fluxo só de WhatsApp: responder comentário e resposta privada NÃO funcionam, e o aviso diz onde existem", () => {
    const a = avisosDeCanal(fluxo([g({ conta: "wa-1" })], [resp, privada, comum]), CONTAS);
    expect(a.n1![0]).toBe("Este passo não funciona em WhatsApp: ele só existe em Instagram e Facebook.");
    expect(a.n2).toHaveLength(1);
    expect(a.n3).toBeUndefined();
  });

  it("fluxo que mistura Instagram e WhatsApp: o passo de comentário avisa que, para o WhatsApp, vai por 'Se der erro'", () => {
    const a = avisosDeCanal(fluxo([g()], [resp]), CONTAS);
    expect(a.n1![0]).toContain("só funciona em Instagram");
    expect(a.n1![0]).toContain('"Se der erro"');
  });

  it("gatilho de Story numa conta de WhatsApp avisa no primeiro gatilho", () => {
    const a = avisosDeCanal(fluxo([g({ tipo: "resposta_story", conta: "wa-1" })]), CONTAS);
    expect(a.g1![0]).toBe("Este gatilho não existe no WhatsApp: ele só vale em Instagram.");
  });

  it("sem conta conhecida não há canal para julgar: nenhum aviso", () => {
    expect(avisosDeCanal(fluxo([g()], [resp]), [])).toEqual({});
  });
});

describe("canaisDoPassoNoFluxo", () => {
  it("é a interseção do passo com os canais do fluxo", () => {
    const resp = fluxo([g()], [{ id: "n1", tipo: "responder_comentario", textos: ["x"] }]).nos[0]!;
    expect(canaisDoPassoNoFluxo(resp, ["instagram", "whatsapp"])).toEqual(["instagram"]);
    expect(canaisDoPassoNoFluxo(resp, [])).toEqual(["instagram", "facebook"]);
  });
});
