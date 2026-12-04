/**
 * O corpo recebido como lista de FOLHAS (caminho + valor), para a tela mostrar a árvore e a pessoa apontar "este campo é o
 * telefone" com um clique. Os caminhos saem no mesmo formato que `lerCaminho` entende (`a.b[0].c`).
 */
export interface Folha {
  caminho: string;
  valor: string;
}

const LIMITE_DE_FOLHAS = 80;

export function folhasDoCorpo(corpo: unknown): Folha[] {
  const saida: Folha[] = [];
  const visitar = (v: unknown, caminho: string, fundo: number): void => {
    if (saida.length >= LIMITE_DE_FOLHAS || fundo > 8) return;
    if (v === null || v === undefined) return;
    if (Array.isArray(v)) {
      v.slice(0, 20).forEach((item, i) => visitar(item, `${caminho}[${i}]`, fundo + 1));
      return;
    }
    if (typeof v === "object") {
      for (const [k, item] of Object.entries(v as Record<string, unknown>)) visitar(item, caminho ? `${caminho}.${k}` : k, fundo + 1);
      return;
    }
    if (caminho) saida.push({ caminho, valor: String(v).slice(0, 200) });
  };
  visitar(corpo, "", 0);
  return saida;
}
