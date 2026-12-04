import { describe, expect, it } from "vitest";

import { gatilhoQueCasa, origemDoEvento } from "./casar";

describe("gatilhos sem texto (webhook e execução manual)", () => {
  const f = (tipo: "webhook" | "manual") => ({ gatilhos: [{ id: "g", tipo, palavras: [], modo: "contem" as const }] });
  it("o gatilho do tipo certo casa sem olhar o texto, e a origem é o próprio tipo", () => {
    expect(gatilhoQueCasa(f("webhook"), { tipo: "webhook", texto: "", midiaId: null, produto: null, aoVivo: false })).toEqual({ palavra: null, gatilhoId: "g" });
    expect(origemDoEvento({ tipo: "manual", texto: "", midiaId: null, produto: null, aoVivo: false })).toBe("manual");
  });
  it("webhook não dispara o gatilho de manual, nem uma DM dispara webhook", () => {
    expect(gatilhoQueCasa(f("manual"), { tipo: "webhook", texto: "", midiaId: null, produto: null, aoVivo: false })).toBeNull();
    expect(gatilhoQueCasa(f("webhook"), { tipo: "dm", texto: "oi", midiaId: null, produto: null, aoVivo: false })).toBeNull();
  });
});
