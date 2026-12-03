"use client";
/**
 * Escolher entre o que já existe (etiquetas, campos personalizados), com "criar" no mesmo campo: o que a pessoa
 * digita filtra a lista, e se não casa com nenhuma opção aparece "Criar «texto»". Com `permitirNovo` falso (remover,
 * limpar) só se escolhe o que existe.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useCamposExistentes, useEtiquetasExistentes } from "@/hooks/fluxos/useOpcoesDoContato";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/types";
import { sugerirChaveDeCampo } from "@/lib/contact-fields/sugerir-chave";
import { cn } from "@/lib/utils";

export interface OpcaoExistente {
  valor: string;
  rotulo: string;
}

export function SeletorDeExistentes({
  valor,
  opcoes,
  onChange,
  rotulo,
  permitirNovo = true,
  carregando = false,
  maxLength = 40,
  vazio,
  criar,
}: {
  valor: string;
  opcoes: readonly OpcaoExistente[];
  onChange(v: string): void;
  rotulo: string;
  permitirNovo?: boolean;
  carregando?: boolean;
  maxLength?: number;
  vazio?: string;
  /**
   * Criar de verdade (no servidor) antes de escolher: devolve o valor a escolher ou o erro a mostrar. Sem isto, "Criar «x»"
   * só escolhe o texto (a etiqueta nasce quando o fluxo roda). Com erro, nada é escolhido.
   */
  criar?(texto: string): Promise<{ valor: string } | { erro: string }>;
}) {
  const t = useT();
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const [criando, setCriando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const q = busca.trim();
  const filtradas = opcoes.filter((o) => !q || o.rotulo.toLowerCase().includes(q.toLowerCase()) || o.valor.toLowerCase().includes(q.toLowerCase()));
  const jaExiste = opcoes.some((o) => o.valor.toLowerCase() === q.toLowerCase());
  const atual = opcoes.find((o) => o.valor === valor)?.rotulo ?? valor;
  const escolher = (v: string) => {
    onChange(v);
    setAberto(false);
    setBusca("");
    setErro(null);
  };
  const criarENovo = async (texto: string) => {
    if (!criar) return escolher(texto);
    if (criando) return;
    setCriando(true);
    setErro(null);
    try {
      const r = await criar(texto);
      if ("erro" in r) setErro(r.erro);
      else escolher(r.valor);
    } finally {
      setCriando(false);
    }
  };
  return (
    <Popover
      open={aberto}
      onOpenChange={(a) => {
        setAberto(a);
        if (!a) {
          setBusca("");
          setErro(null);
        }
      }}
    >
      <PopoverTrigger asChild>
        <button type="button" aria-label={rotulo} className="flex h-9 w-full items-center justify-between rounded-md border border-border bg-surface px-3 text-left text-sm">
          <span className={cn("truncate", !valor && "text-muted-foreground")}>{valor ? atual : t("Escolher…")}</span>
          <span aria-hidden className="ml-2 text-muted-foreground">
            ▾
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="nodrag nowheel w-[var(--radix-popover-trigger-width)] min-w-56 p-2">
        <input
          autoFocus
          value={busca}
          maxLength={maxLength}
          placeholder={permitirNovo ? t("Buscar ou criar…") : t("Buscar…")}
          aria-label={t("Buscar")}
          className="mb-2 h-8 w-full rounded-md border border-border bg-surface px-2 text-sm outline-hidden"
          onChange={(e) => {
            setBusca(e.target.value);
            setErro(null);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (filtradas[0] && (jaExiste || !permitirNovo)) escolher(filtradas[0].valor);
            else if (permitirNovo && q) void criarENovo(q);
          }}
        />
        <div role="listbox" className="max-h-56 overflow-y-auto">
          {carregando && <p className="px-2 py-1.5 text-xs text-muted-foreground">{t("Carregando…")}</p>}
          {!carregando && filtradas.length === 0 && !(permitirNovo && q) && <p className="px-2 py-1.5 text-xs text-muted-foreground">{vazio ?? t("Nada por aqui ainda.")}</p>}
          {filtradas.map((o) => (
            <button
              key={o.valor}
              type="button"
              role="option"
              aria-selected={o.valor === valor}
              className={cn("flex w-full items-center rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-elevated focus-visible:bg-surface-elevated focus-visible:outline-hidden", o.valor === valor && "font-medium text-accent")}
              onClick={() => escolher(o.valor)}
            >
              <span className="truncate">{o.rotulo}</span>
            </button>
          ))}
          {permitirNovo && q && !jaExiste && (
            <button type="button" disabled={criando} className="mt-1 flex w-full items-center rounded-md border border-dashed border-border px-2 py-1.5 text-left text-sm text-accent hover:bg-surface-elevated disabled:opacity-60" onClick={() => void criarENovo(q)}>
              {criando ? t("Criando…") : <>{t("Criar")} «{q}»</>}
            </button>
          )}
          {erro && (
            <p role="alert" className="mt-1 px-2 text-xs text-error-fg">
              {erro}
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** As etiquetas da organização. Em `remover` só aparecem as que existem; em `colocar`, dá para criar uma nova. */
export function SeletorDeEtiqueta({ valor, onChange, remover = false, rotulo }: { valor: string; onChange(v: string): void; remover?: boolean; rotulo?: string }) {
  const t = useT();
  const { data, isLoading } = useEtiquetasExistentes();
  const opcoes = (data ?? []).map((e) => ({ valor: e, rotulo: e }));
  return <SeletorDeExistentes valor={valor} opcoes={opcoes} onChange={onChange} rotulo={rotulo ?? t("Etiqueta")} permitirNovo={!remover} carregando={isLoading} vazio={t("Nenhuma etiqueta existe ainda.")} />;
}

/** Os campos personalizados do contato. Em `limpar` só aparecem os que existem; em `definir`, dá para criar um novo. */
export function SeletorDeCampo({ valor, onChange, limpar = false, rotulo }: { valor: string; onChange(v: string): void; limpar?: boolean; rotulo?: string }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { data, isLoading } = useCamposExistentes();
  const opcoes = (data ?? []).map((c) => ({ valor: c.key, rotulo: c.label === c.key ? c.key : `${c.label} (${c.key})` }));
  // "Criar «x»" cria a DEFINIÇÃO do campo (tipo texto) e só então escolhe: nada de campo fantasma que o fluxo grava e a ficha não mostra.
  const criar = async (texto: string): Promise<{ valor: string } | { erro: string }> => {
    const key = sugerirChaveDeCampo(texto);
    if (!key) return { erro: t("Use ao menos uma letra ou um número no nome do campo.") };
    try {
      await apiClient.post("/api/v1/contact-fields", { key, label: texto.slice(0, 80), type: "text" });
    } catch (e) {
      // Já existe com essa chave: é o campo que a pessoa quer, só faltava ele na lista.
      if (!(e instanceof ApiError && e.code === "custom_field_key_taken")) {
        return { erro: e instanceof ApiError && e.status === 403 ? t("Só gerente ou administrador pode criar campo do contato.") : t("Não foi possível criar o campo. Tente de novo.") };
      }
    }
    await queryClient.invalidateQueries({ queryKey: ["contact-fields"] });
    return { valor: key };
  };
  return <SeletorDeExistentes valor={valor} opcoes={opcoes} onChange={onChange} rotulo={rotulo ?? t("Campo do contato")} permitirNovo={!limpar} carregando={isLoading} maxLength={60} vazio={t("Nenhum campo personalizado existe ainda.")} criar={limpar ? undefined : criar} />;
}
