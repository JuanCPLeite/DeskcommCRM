"use client";
/**
 * "Escolha o primeiro passo": o que aparece quando se aperta o + de uma saída. É assim que o fluxo cresce: cada
 * passo nasce da saída do anterior, sem paleta solta nem arrastar de uma lista. Agrupado em Conteúdo, Lógica e
 * Ações, com a cor e o ícone que o passo terá no canvas.
 */
import { useEffect, useState, type ReactNode } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/hooks/i18n/useT";
import { canaisDoTipo, ROTULO_DO_CANAL, type Canal } from "@/lib/fluxos/canais";
import type { TipoDeNo } from "@/lib/fluxos/schema";
import { cn } from "@/lib/utils";

import { GRUPOS_DE_PASSOS, VISUAL } from "./visual";

/** A lista de passos agrupada, sem moldura: serve ao + de uma saída (popover) e ao soltar de uma ligação (menu). */
export function ListaDePassos({ onEscolher, titulo, onEscolherGatilho, canais }: { onEscolher(tipo: TipoDeNo): void; titulo?: string; onEscolherGatilho?: () => void; canais?: readonly Canal[] }) {
  const t = useT();
  return (
    <div data-testid="escolha-do-passo">
      <p className="px-2 pb-1 pt-1 text-sm font-semibold">{titulo ?? t("Escolha o próximo passo")}</p>
      {onEscolherGatilho && (
        <div className="mt-1">
          <p className="px-2 py-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{t("Gatilho")}</p>
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-surface-elevated focus-visible:bg-surface-elevated focus-visible:outline-hidden"
            onClick={onEscolherGatilho}
          >
            <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-md", VISUAL.gatilho.chip)}>
              <VISUAL.gatilho.Icone size={16} aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium">{t("Novo gatilho")}</span>
              <span className="block truncate text-xs text-muted-foreground">{t("Mais uma forma de começar este fluxo.")}</span>
            </span>
          </button>
        </div>
      )}
      {GRUPOS_DE_PASSOS.map((g) => (
        <div key={g.titulo} className="mt-1">
          <p className="px-2 py-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{t(g.titulo)}</p>
          {g.tipos.map((tipo) => {
            const v = VISUAL[tipo];
            // O passo que não funciona em NENHUM canal do fluxo aparece desligado, dizendo onde existe.
            const suporta = canaisDoTipo(tipo);
            const serve = !canais || canais.length === 0 || canais.some((c) => suporta.includes(c));
            return (
              <button
                key={tipo}
                type="button"
                disabled={!serve}
                title={serve ? undefined : `${t("Só existe em")} ${suporta.map((c) => ROTULO_DO_CANAL[c]).join(", ")}`}
                className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-surface-elevated focus-visible:bg-surface-elevated focus-visible:outline-hidden", !serve && "cursor-not-allowed opacity-45 hover:bg-transparent")}
                onClick={() => onEscolher(tipo)}
              >
                <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-md", v.chip)}>
                  <v.Icone size={16} aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{t(v.rotulo)}</span>
                  <span className="block truncate text-xs text-muted-foreground">{serve ? t(v.descricao) : `${t("Só existe em")} ${suporta.map((c) => ROTULO_DO_CANAL[c]).join(", ")}`}</span>
                </span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function EscolhaDoPasso({ children, onEscolher, titulo, onEscolherGatilho, canais }: { children: ReactNode; onEscolher(tipo: TipoDeNo): void; titulo?: string; onEscolherGatilho?: () => void; canais?: readonly Canal[] }) {
  const [aberto, setAberto] = useState(false);
  // O canvas segura os cliques no fundo (arrastar e zoom) e o Radix não os vê: o clique FORA fecha por aqui, na captura.
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => {
      const alvo = e.target as Element | null;
      if (alvo?.closest?.("[data-radix-popper-content-wrapper]") || alvo?.closest?.('[aria-expanded="true"]')) return;
      setAberto(false);
    };
    document.addEventListener("pointerdown", fora, true);
    return () => document.removeEventListener("pointerdown", fora, true);
  }, [aberto]);
  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="nodrag nowheel max-h-[70vh] w-72 overflow-y-auto p-2">
        <ListaDePassos
          canais={canais}
          titulo={titulo}
          onEscolherGatilho={
            onEscolherGatilho
              ? () => {
                  setAberto(false);
                  onEscolherGatilho();
                }
              : undefined
          }
          onEscolher={(tipo) => {
            setAberto(false);
            onEscolher(tipo);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
