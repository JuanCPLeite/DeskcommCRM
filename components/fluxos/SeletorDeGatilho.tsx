"use client";
/**
 * As duas escolhas do gatilho que a pessoa precisa ENXERGAR para decidir bem: o TIPO (cartões com ícone, o que é e em
 * quais redes existe) e a CONTA (lista com o ícone da rede de cada uma). Um `<select>` nativo não mostra ícone, e
 * sem ícone "Instagram" e "WhatsApp" se leem iguais.
 */
import { useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { ContaDoFluxo } from "@/hooks/fluxos/useFluxos";
import { useT } from "@/hooks/i18n/useT";
import { CANAIS_DO_GATILHO, ROTULO_DO_CANAL, type Canal } from "@/lib/fluxos/canais";
import { TIPOS_DE_GATILHO, type Gatilho } from "@/lib/fluxos/schema";
import { CaretDown, Check } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

import { IconeDoCanal, IconesDosCanais } from "./IconeDoCanal";
import { GATILHO_VISUAL } from "./visual";

export function SeletorDeTipoDeGatilho({ g, canalDaConta, onChange }: { g: Gatilho; canalDaConta: Canal | null; onChange(fn: (x: Gatilho) => Gatilho): void }) {
  const t = useT();
  return (
    <fieldset className="space-y-2" data-testid="seletor-de-tipo-de-gatilho">
      <legend className="text-xs font-medium text-muted-foreground">{t("O que faz o fluxo começar")}</legend>
      <div className="grid grid-cols-2 gap-2">
        {TIPOS_DE_GATILHO.map((tipo) => {
          const v = GATILHO_VISUAL[tipo];
          const escolhido = g.tipo === tipo;
          // A conta escolhida já diz a rede: um tipo que não existe nela fica visível, mas não escolhível.
          const naoServe = canalDaConta !== null && !CANAIS_DO_GATILHO[tipo].includes(canalDaConta);
          return (
            <button
              key={tipo}
              type="button"
              disabled={naoServe}
              aria-pressed={escolhido}
              onClick={() => onChange((x) => ({ ...x, tipo, midia: tipo === "dm" ? null : x.midia }))}
              className={cn(
                "flex flex-col gap-1 rounded-lg border p-2.5 text-left transition-colors",
                escolhido ? "border-accent bg-accent/5 ring-1 ring-accent/30" : "border-border hover:bg-surface-elevated",
                naoServe && "cursor-not-allowed opacity-50 hover:bg-transparent",
              )}
              title={naoServe ? `${t("Não existe no")} ${ROTULO_DO_CANAL[canalDaConta!]}` : undefined}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent-soft text-accent">
                  <v.Icone size={16} aria-hidden />
                </span>
                <IconesDosCanais canais={CANAIS_DO_GATILHO[tipo]} size={13} />
              </span>
              <span className="text-sm font-medium">{t(v.titulo)}</span>
              <span className="text-[11px] leading-snug text-muted-foreground">{t(v.descricao)}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function SeletorDeConta({ g, contas, onChange }: { g: Gatilho; contas: ContaDoFluxo[]; onChange(fn: (x: Gatilho) => Gatilho): void }) {
  const t = useT();
  const [aberto, setAberto] = useState(false);
  const atual = g.conta ? contas.find((c) => c.ig_id === g.conta) : undefined;
  // "Todas as contas" é do Instagram e do Facebook: o WhatsApp escolhe o número, de propósito.
  // Só entram as contas de uma rede onde ESTE gatilho existe (etiqueta, webhook e execução manual são do WhatsApp:
  // oferecer uma conta do Instagram seria deixar a pessoa montar um gatilho que nunca dispara).
  const doTipo = contas.filter((c) => CANAIS_DO_GATILHO[g.tipo].includes(c.canal));
  const canaisConectados = [...new Set(doTipo.filter((c) => c.canal !== "whatsapp").map((c) => c.canal))];
  const temTodas = canaisConectados.length > 0;
  const nome = (c: ContaDoFluxo) => (c.canal === "whatsapp" ? c.username : `@${c.username}`);
  const escolher = (id: string | null) => {
    onChange((x) => ({ ...x, conta: id }));
    setAberto(false);
  };
  return (
    <div className="space-y-1">
      <span className="text-xs font-medium text-muted-foreground">{t("Em qual conta")}</span>
      <Popover open={aberto} onOpenChange={setAberto}>
        <PopoverTrigger asChild>
          <button type="button" aria-label={t("Em qual conta")} className="flex h-10 w-full items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 text-sm" data-testid="seletor-de-conta">
            <span className="flex min-w-0 items-center gap-2">
              {atual ? <IconeDoCanal canal={atual.canal} size={16} /> : <IconesDosCanais canais={canaisConectados} size={16} />}
              <span className="truncate">{atual ? nome(atual) : g.conta ? t("Conta desconectada") : temTodas ? t("Todas as contas") : t("Escolher o número…")}</span>
            </span>
            <CaretDown size={14} aria-hidden />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-1">
          {temTodas && (
            <Opcao selecionada={!g.conta} onClick={() => escolher(null)}>
              <IconesDosCanais canais={canaisConectados} size={16} />
              <span>{t("Todas as contas")}</span>
            </Opcao>
          )}
          {doTipo.map((c) => (
            <Opcao key={c.ig_id} selecionada={g.conta === c.ig_id} onClick={() => escolher(c.ig_id)}>
              <IconeDoCanal canal={c.canal} size={16} />
              <span className="min-w-0 truncate">{nome(c)}</span>
              <span className="ml-auto text-[11px] text-muted-foreground">{ROTULO_DO_CANAL[c.canal]}</span>
            </Opcao>
          ))}
          {g.conta && !atual && (
            <Opcao selecionada onClick={() => setAberto(false)}>
              <span>{t("Conta desconectada")}</span>
            </Opcao>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}

function Opcao({ selecionada, onClick, children }: { selecionada: boolean; onClick(): void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={cn("flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-surface-elevated", selecionada && "bg-surface-elevated font-medium")}>
      {children}
      {selecionada && <Check size={14} className="ml-1 shrink-0 text-accent" aria-hidden />}
    </button>
  );
}
