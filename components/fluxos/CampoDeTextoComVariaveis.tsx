"use client";
/**
 * Campo de texto (linha ou várias) com o botão "Inserir variável": o token entra NA POSIÇÃO DO CURSOR (ou no lugar do
 * trecho selecionado) e o cursor fica logo depois dele. Só vai em campo que o motor realmente interpreta
 * (`{{...}}` passa por `preencher`/`preencherCorpo`/`urlDoBotao`); campo que o motor lê como está não leva o botão.
 *
 * O que o fluxo em edição oferece (variáveis definidas, respostas de URL) chega pelo `ContextoDeVariaveis`, posto uma
 * vez pelo painel, para não atravessar cada sub-painel como prop.
 */
import { createContext, useContext, useEffect, useRef, type ComponentProps } from "react";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SEM_VARIAVEIS, type VariaveisDoFluxo } from "@/lib/fluxos/ui/variaveis-do-fluxo";
import { cn } from "@/lib/utils";

import { SeletorDeVariavel } from "./SeletorDeVariavel";

export const ContextoDeVariaveis = createContext<VariaveisDoFluxo>(SEM_VARIAVEIS);

type Base = { valor: string; onChange(v: string): void; multilinha?: boolean };
type Props = Base & Omit<ComponentProps<"input"> & ComponentProps<"textarea">, "value" | "onChange" | "ref" | "type">;

export function CampoDeTextoComVariaveis({ valor, onChange, multilinha = false, maxLength, className, ...resto }: Props) {
  const fluxo = useContext(ContextoDeVariaveis);
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  // Onde o cursor deve ficar depois que o valor novo chegar (o React reescreve o campo controlado).
  const cursor = useRef<number | null>(null);

  useEffect(() => {
    if (cursor.current === null) return;
    const el = ref.current;
    const pos = cursor.current;
    cursor.current = null;
    if (!el) return;
    el.focus();
    el.setSelectionRange(pos, pos);
  }, [valor]);

  const inserir = (token: string) => {
    const el = ref.current;
    const ini = el?.selectionStart ?? valor.length;
    const fim = el?.selectionEnd ?? valor.length;
    const proximo = valor.slice(0, ini) + token + valor.slice(fim);
    if (maxLength !== undefined && proximo.length > maxLength) return;
    cursor.current = ini + token.length;
    onChange(proximo);
  };

  const seletor = <SeletorDeVariavel onEscolher={inserir} variaveisDoFluxo={fluxo.variaveis} respostasDeUrl={fluxo.respostasDeUrl} />;

  if (multilinha) {
    return (
      <div className="space-y-1">
        <Textarea ref={ref} value={valor} maxLength={maxLength} className={className} onChange={(e) => onChange(e.target.value)} {...(resto as ComponentProps<"textarea">)} />
        <div className="flex justify-end">{seletor}</div>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <Input ref={ref} value={valor} maxLength={maxLength} className={cn("min-w-0 flex-1", className)} onChange={(e) => onChange(e.target.value)} {...(resto as ComponentProps<"input">)} />
      {seletor}
    </div>
  );
}
