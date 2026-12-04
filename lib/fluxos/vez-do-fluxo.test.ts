import { describe, expect, it } from "vitest";

import { bancoFalso } from "./banco-falso.test-util";
import { HORAS_DE_VEZ_DO_FLUXO, temFluxoEsperandoResposta } from "./store";

const ORG = "org-A";
const AGORA = new Date("2026-11-29T12:00:00.000Z");
const ha = (horas: number) => new Date(AGORA.getTime() - horas * 3600_000).toISOString();
const exec = (extra: Record<string, unknown>) => ({ id: `e${Math.random()}`, organization_id: ORG, contact_id: "c1", estado: "esperando", espera_por: "clique", updated_at: ha(1), ...extra });

describe("a vez do fluxo: quando o agente de IA deve ficar quieto", () => {
  it("fluxo esperando clique ou resposta desta pessoa tem a vez", async () => {
    for (const espera of ["clique", "resposta"]) {
      const b = bancoFalso({ fluxo_execucoes: [exec({ espera_por: espera })] });
      expect(await temFluxoEsperandoResposta(b.db, ORG, "c1", AGORA)).toBe(true);
    }
  });

  it("espera de TEMPO não cala o agente: a pessoa que escreve no meio de uma pausa é atendida", async () => {
    const b = bancoFalso({ fluxo_execucoes: [exec({ espera_por: "tempo" })] });
    expect(await temFluxoEsperandoResposta(b.db, ORG, "c1", AGORA)).toBe(false);
  });

  it("a vez é LIMITADA: parado há mais de 24 horas não silencia ninguém (fluxo travado nunca cala uma pessoa para sempre)", async () => {
    const b = bancoFalso({ fluxo_execucoes: [exec({ updated_at: ha(HORAS_DE_VEZ_DO_FLUXO + 1) })] });
    expect(await temFluxoEsperandoResposta(b.db, ORG, "c1", AGORA)).toBe(false);
  });

  it("execução que já terminou, de outra pessoa ou de outra organização não conta", async () => {
    const b = bancoFalso({
      fluxo_execucoes: [exec({ estado: "concluida" }), exec({ contact_id: "c2" }), exec({ organization_id: "org-B" })],
    });
    expect(await temFluxoEsperandoResposta(b.db, ORG, "c1", AGORA)).toBe(false);
  });
});
