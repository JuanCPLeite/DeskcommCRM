"use client";
/**
 * Abre um fluxo: carrega pela API, confere a FORMA do rascunho e entrega ao canvas. Rascunho com forma inválida
 * (editado à mão no banco) não abre em branco nem quebra: a tela diz o que está errado e deixa voltar.
 */
import Link from "next/link";

import { CanvasDeFluxo } from "@/components/fluxos/CanvasDeFluxo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useFluxo } from "@/hooks/fluxos/useFluxos";
import { useT } from "@/hooks/i18n/useT";
import { lerFluxo } from "@/lib/fluxos/schema";

export function AbrirFluxo({ id }: { id: string }) {
  const t = useT();
  const q = useFluxo(id);

  if (q.isLoading) return <Skeleton className="m-6 h-[60vh]" />;
  if (q.isError || !q.data) {
    return (
      <Card className="m-6 space-y-3 p-4" role="alert">
        <p>{t("Fluxo não encontrado.")}</p>
        <Button variant="outline" asChild>
          <Link href="/app/fluxos">{t("Voltar para os fluxos")}</Link>
        </Button>
      </Card>
    );
  }
  const lido = lerFluxo(q.data.rascunho);
  if (!lido.ok) {
    return (
      <Card className="m-6 space-y-3 p-4" role="alert">
        <p className="font-medium">{t("O rascunho deste fluxo está com problemas e não dá para abri-lo.")}</p>
        <ul className="list-disc pl-5 text-sm text-muted-foreground">
          {lido.problemas.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        <Button variant="outline" asChild>
          <Link href="/app/fluxos">{t("Voltar para os fluxos")}</Link>
        </Button>
      </Card>
    );
  }
  return <CanvasDeFluxo key={id} id={id} fluxoInicial={lido.fluxo} ativo={q.data.ativo} versao={q.data.versao} />;
}
