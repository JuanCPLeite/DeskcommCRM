/**
 * Um banco EM MEMÓRIA para os testes dos fluxos: só o que o store e o disparo usam (select, insert, update,
 * eq, is, in, lte, order, limit, single, maybeSingle) e a unicidade de `fluxo_execucoes`
 * (organização, fluxo, chave do evento), que devolve o `23505` do Postgres. NÃO emula RLS: o isolamento por
 * organização é provado nos invariantes, contra o Postgres de verdade; aqui se prova que toda consulta do
 * store LEVA o filtro de organização (`consultas` guarda cada uma para o teste conferir).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

type Linha = Record<string, unknown>;
type Filtro = { op: "eq" | "is" | "in" | "lte" | "gte" | "notin"; col: string; val: unknown };

export interface ConsultaFeita {
  tabela: string;
  op: "select" | "insert" | "update";
  filtros: Filtro[];
}

export interface BancoFalso {
  db: SupabaseClient;
  tabelas: Record<string, Linha[]>;
  consultas: ConsultaFeita[];
  /** Faz a próxima operação nesta tabela falhar com este código. */
  falharProxima(tabela: string, codigo: string): void;
}

let contador = 0;
const novoId = () => `00000000-0000-4000-8000-${String(++contador).padStart(12, "0")}`;

function casa(l: Linha, f: Filtro): boolean {
  const v = l[f.col];
  if (f.op === "eq") return v === f.val;
  if (f.op === "is") return (v ?? null) === f.val;
  if (f.op === "in") return (f.val as unknown[]).includes(v);
  if (f.op === "notin") return !(f.val as unknown[]).includes(v);
  if (f.op === "gte") return typeof v === "string" && typeof f.val === "string" && v >= f.val;
  return typeof v === "string" && typeof f.val === "string" && v <= f.val;
}

export function bancoFalso(inicial: Record<string, Linha[]> = {}): BancoFalso {
  const tabelas: Record<string, Linha[]> = {};
  for (const [k, v] of Object.entries(inicial)) tabelas[k] = v.map((l) => ({ ...l }));
  const consultas: ConsultaFeita[] = [];
  const falhas = new Map<string, string>();

  function from(tabela: string) {
    tabelas[tabela] ??= [];
    const filtros: Filtro[] = [];
    let op: "select" | "insert" | "update" = "select";
    let corpo: Linha | Linha[] | null = null;
    let ordem: { col: string; asc: boolean } | null = null;
    let teto: number | null = null;
    let faixa: [number, number] | null = null;
    let unico: "single" | "maybe" | null = null;
    let devolve = false;

    const executar = (): { data: unknown; error: { code: string; message: string } | null } => {
      consultas.push({ tabela, op, filtros: [...filtros] });
      const falha = falhas.get(tabela);
      if (falha) {
        falhas.delete(tabela);
        return { data: null, error: { code: falha, message: `falha simulada ${falha}` } };
      }
      const linhas = tabelas[tabela]!;
      if (op === "insert") {
        // Os padrões que o banco aplicaria (a trava otimista do `publicar` compara `versao`).
        const padroes: Linha = tabela === "fluxos" ? { ativo: false, versao: 0, publicado: null, archived_at: null } : {};
        // `created_at` cresce a cada linha: a ordem de criação (e o desempate) é determinística.
        const novas: Linha[] = (Array.isArray(corpo) ? corpo : [corpo!]).map((c) => ({
          id: novoId(),
          created_at: new Date(Date.now() + ++contador).toISOString(),
          ...padroes,
          ...c,
        }));
        for (const n of novas) {
          if (tabela === "fluxo_execucoes") {
            const repetida = linhas.some(
              (l) => l.organization_id === n.organization_id && l.fluxo_id === n.fluxo_id && l.evento_chave === n.evento_chave,
            );
            if (repetida) return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
          }
          linhas.push(n);
        }
        return { data: unico ? novas[0] : novas, error: null };
      }
      let alvo = linhas.filter((l) => filtros.every((f) => casa(l, f)));
      if (op === "update") {
        for (const l of alvo) Object.assign(l, corpo, { updated_at: new Date().toISOString() });
        if (!devolve) return { data: null, error: null };
      }
      if (ordem) {
        const { col, asc } = ordem;
        alvo = [...alvo].sort((a, b) => (String(a[col] ?? "") < String(b[col] ?? "") ? (asc ? -1 : 1) : String(a[col] ?? "") > String(b[col] ?? "") ? (asc ? 1 : -1) : 0));
      }
      if (faixa) alvo = alvo.slice(faixa[0], faixa[1] + 1);
      if (teto !== null) alvo = alvo.slice(0, teto);
      if (unico === "single") return alvo.length === 1 ? { data: alvo[0], error: null } : { data: null, error: { code: "PGRST116", message: "não achou" } };
      if (unico === "maybe") return { data: alvo[0] ?? null, error: null };
      return { data: alvo, error: null };
    };

    const q: Record<string, unknown> = {
      select: () => {
        devolve = true;
        return q;
      },
      insert: (c: Linha | Linha[]) => {
        op = "insert";
        corpo = c;
        return q;
      },
      update: (c: Linha) => {
        op = "update";
        corpo = c;
        return q;
      },
      eq: (col: string, val: unknown) => (filtros.push({ op: "eq", col, val }), q),
      is: (col: string, val: unknown) => (filtros.push({ op: "is", col, val }), q),
      in: (col: string, val: unknown[]) => (filtros.push({ op: "in", col, val }), q),
      lte: (col: string, val: unknown) => (filtros.push({ op: "lte", col, val }), q),
      gte: (col: string, val: unknown) => (filtros.push({ op: "gte", col, val }), q),
      // `.not(col, "in", "(a,b)")` do PostgREST: exclui as linhas cujo valor está na lista.
      not: (col: string, _op: string, val: string) => (filtros.push({ op: "notin", col, val: val.replace(/^\(|\)$/g, "").split(",") }), q),
      order: (col: string, o?: { ascending?: boolean }) => {
        ordem = { col, asc: o?.ascending !== false };
        return q;
      },
      limit: (n: number) => {
        teto = n;
        return q;
      },
      // `.range(de, ate)` do PostgREST: as linhas de `de` a `ate`, as duas pontas incluídas.
      range: (de: number, ate: number) => {
        faixa = [de, ate];
        return q;
      },
      single: () => {
        unico = "single";
        return Promise.resolve(executar());
      },
      maybeSingle: () => {
        unico = "maybe";
        return Promise.resolve(executar());
      },
      then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(executar()).then(ok, ko),
    };
    return q;
  }

  return {
    db: { from } as unknown as SupabaseClient,
    tabelas,
    consultas,
    falharProxima: (tabela, codigo) => void falhas.set(tabela, codigo),
  };
}
