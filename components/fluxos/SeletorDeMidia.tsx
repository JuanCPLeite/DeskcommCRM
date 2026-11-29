"use client";
/**
 * Em qual publicação o gatilho de comentário vale: em TODAS, em UMA específica (escolhida pela miniatura, sem
 * copiar id de lugar nenhum) ou só na PRÓXIMA que for ao ar. A lista vem da própria conta do Instagram.
 */
import { useState } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { useMidiasDaConta, type ContaDoFluxo } from "@/hooks/fluxos/useFluxos";
import { useT } from "@/hooks/i18n/useT";
import { MIDIA_PROXIMA, type Gatilho } from "@/lib/fluxos/schema";
import { cn } from "@/lib/utils";

type Modo = "todas" | "especifica" | "proxima";

const ROTULO_DO_PRODUTO: Record<string, string> = { REELS: "Reel", FEED: "Publicação", AD: "Anúncio", STORY: "Story" };

function modoDe(g: Gatilho): Modo {
  if (g.midia === MIDIA_PROXIMA) return "proxima";
  return g.midia ? "especifica" : "todas";
}

export function SeletorDeMidia({ g, contas, onChange }: { g: Gatilho; contas: ContaDoFluxo[]; onChange(fn: (x: Gatilho) => Gatilho): void }) {
  const t = useT();
  const [modo, setModo] = useState<Modo>(modoDe(g));
  // A conta cujas publicações aparecem: a do gatilho, ou a única conectada.
  const contaId = g.conta ?? (contas.length === 1 ? contas[0]!.ig_id : null);
  const midias = useMidiasDaConta(modo === "especifica" ? contaId : null);

  const escolherModo = (m: Modo) => {
    setModo(m);
    if (m === "todas") onChange((x) => ({ ...x, midia: null, proxima_a_partir_de: null }));
    else if (m === "proxima") onChange((x) => ({ ...x, midia: MIDIA_PROXIMA, proxima_a_partir_de: new Date().toISOString() }));
    else onChange((x) => ({ ...x, midia: x.midia === MIDIA_PROXIMA ? null : x.midia, proxima_a_partir_de: null }));
  };

  const OPCOES: { id: Modo; rotulo: string; ajuda: string }[] = [
    { id: "todas", rotulo: t("Todas as publicações"), ajuda: t("Vale em qualquer post, Reel ou Live da conta.") },
    { id: "especifica", rotulo: t("Uma publicação ou Reel"), ajuda: t("Escolha qual, pela miniatura.") },
    { id: "proxima", rotulo: t("A próxima publicação"), ajuda: t("Vale só na primeira que for ao ar daqui para a frente.") },
  ];

  return (
    <fieldset className="space-y-2" data-testid="seletor-de-midia">
      <legend className="text-xs font-medium text-muted-foreground">{t("Em qual publicação")}</legend>
      <div className="grid gap-2">
        {OPCOES.map((o) => (
          <label key={o.id} className={cn("flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2 text-sm", modo === o.id ? "border-accent bg-accent/5" : "border-border hover:bg-surface-elevated")}>
            <input type="radio" name={`midia-${g.id}`} checked={modo === o.id} onChange={() => escolherModo(o.id)} className="mt-1" />
            <span>
              <span className="block font-medium">{o.rotulo}</span>
              <span className="block text-xs text-muted-foreground">{o.ajuda}</span>
            </span>
          </label>
        ))}
      </div>

      {modo === "proxima" && g.proxima_a_partir_de && (
        <p className="rounded-md bg-info-bg px-2 py-1 text-xs text-info-fg">
          {t("Vale para a primeira publicação feita depois de")} {new Date(g.proxima_a_partir_de).toLocaleString()}. {t("No primeiro comentário nela, o gatilho se fixa nessa publicação.")}
        </p>
      )}

      {modo === "especifica" && (
        <div className="space-y-2">
          {!contaId && <p className="text-xs text-warning-fg">{t("Escolha a conta acima para ver as publicações dela.")}</p>}
          {contaId && midias.isLoading && <Skeleton className="h-32 w-full" />}
          {contaId && midias.isError && <p className="text-xs text-error-fg">{t("Não deu para carregar as publicações agora.")}</p>}
          {contaId && midias.data && midias.data.length === 0 && <p className="text-xs text-muted-foreground">{t("Esta conta ainda não tem publicações.")}</p>}
          <ul className="grid grid-cols-3 gap-2" data-testid="midias-da-conta">
            {(midias.data ?? []).map((m) => {
              const escolhida = g.midia === m.id;
              return (
                <li key={m.id}>
                  <button
                    type="button"
                    onClick={() => onChange((x) => ({ ...x, midia: m.id, proxima_a_partir_de: null }))}
                    aria-pressed={escolhida}
                    title={m.legenda ?? undefined}
                    className={cn("group relative block w-full overflow-hidden rounded-md border text-left", escolhida ? "border-accent ring-2 ring-accent/40" : "border-border hover:border-accent/60")}
                  >
                    <span className="block aspect-square bg-surface-elevated">
                      {m.miniatura ? (
                        // eslint-disable-next-line @next/next/no-img-element -- miniatura da CDN da Meta; o app não usa o otimizador de imagens
                        <img src={m.miniatura} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" loading="lazy" />
                      ) : (
                        <span className="flex h-full items-center justify-center p-1 text-center text-[10px] text-muted-foreground">{m.legenda?.slice(0, 40) ?? t("Sem imagem")}</span>
                      )}
                    </span>
                    <span className="absolute left-1 top-1 rounded-md bg-black/70 px-1 text-[10px] font-medium text-white">{t(ROTULO_DO_PRODUTO[m.produto ?? ""] ?? "Publicação")}</span>
                    <span className="block px-1 py-0.5 text-[10px] text-muted-foreground">
                      {m.publicadaEm ? new Date(m.publicadaEm).toLocaleDateString() : ""}
                      {m.comentarios !== null ? ` · ${m.comentarios} 💬` : ""}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {g.midia && g.midia !== MIDIA_PROXIMA && !(midias.data ?? []).some((m) => m.id === g.midia) && (
            <p className="text-xs text-muted-foreground">
              {t("Publicação escolhida")}: {g.midia} ({t("é mais antiga que as mostradas")})
            </p>
          )}
        </div>
      )}
    </fieldset>
  );
}
