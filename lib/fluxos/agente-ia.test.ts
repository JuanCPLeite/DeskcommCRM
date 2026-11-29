import { describe, expect, it } from "vitest";

import { executar } from "./executor";
import { lerFluxo, portasDoNo } from "./schema";
import { iniciarSimulacao } from "./simular";
import { atividadesDaRodada } from "./timeline";
import { validarGrafo } from "./validar";

const F = lerFluxo({
  nome: "Vende",
  gatilhos: [{ id: "g1", tipo: "dm", palavras: [], modo: "qualquer" }],
  nos: [
    { id: "n1", tipo: "etiquetar", etiqueta: "lead" },
    { id: "n2", tipo: "agente_ia" },
  ],
  ligacoes: [
    { de: "g1", porta: "saida", para: "n1" },
    { de: "n1", porta: "saida", para: "n2" },
  ],
});
if (!F.ok) throw new Error(F.problemas.join("|"));
const fluxo = F.fluxo;

describe("Passar ao agente de IA", () => {
  it("é um fim: não tem saída, e o grafo com ele publica sem problema", () => {
    expect(portasDoNo(fluxo.nos[1]!)).toEqual([]);
    expect(validarGrafo(fluxo)).toEqual([]);
  });

  it("o executor termina concluído e deixa 'Passou ao agente de IA' no caminho", async () => {
    const r = await executar(
      fluxo,
      { noAtual: "n1", contexto: { origem: "dm", palavra: null, primeiraVez: true, etiquetas: new Set(), nome: null, usuario: null, hora: 9 }, historico: [], passos: 0 },
      { responderComentario: async () => undefined, enviarMensagem: async () => ({ mensagemId: "m" }), etiquetar: async () => undefined, aleatorio: () => 0, agora: () => new Date() },
    );
    expect(r.fim).toBe("concluida");
    expect(r.estado.historico.at(-1)).toMatchObject({ no: "n2", tipo: "agente_ia", estado: "feito", detalhe: "Passou ao agente de IA" });
  });

  it("a ficha registra a passagem, e o teste simulado a mostra", async () => {
    const atividades = atividadesDaRodada({ fluxo, execucaoId: "e1", fim: "concluida", novos: [{ no: "n2", tipo: "agente_ia", estado: "feito", em: "x" }] });
    expect(atividades.map((a) => a.reason)).toContain('Conversa passada ao agente de IA pelo fluxo "Vende"');
    const s = await iniciarSimulacao(fluxo, { gatilhoId: "g1", texto: "oi", nome: "Ana", etiquetas: [], primeiraVez: true });
    expect(s.linhas.map((l) => l.tipo)).toEqual(["etiqueta", "agente", "fim"]);
  });
});
