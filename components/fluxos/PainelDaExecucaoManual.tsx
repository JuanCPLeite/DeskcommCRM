"use client";
/**
 * O gatilho "Execução manual": escolhe um contato e roda o fluxo para ele na hora. Só funciona com o fluxo no ar (a
 * versão PUBLICADA é a que roda) e com um número de WhatsApp escolhido no gatilho, por onde as mensagens saem.
 */
import { useState } from "react";

import { SeletorDeContato } from "@/components/kanban/SeletorDeContato";
import { Button } from "@/components/ui/button";
import { useExecutarManual } from "@/hooks/fluxos/useFluxos";
import { useT } from "@/hooks/i18n/useT";
import type { Contact } from "@/lib/types/contacts";

export function PainelDaExecucaoManual({ fluxoId }: { fluxoId: string }) {
  const t = useT();
  const [contato, setContato] = useState<Contact | null>(null);
  const [feito, setFeito] = useState(false);
  const executar = useExecutarManual(fluxoId);
  return (
    <section className="space-y-3 rounded-lg border border-border p-3" data-testid="painel-da-execucao-manual">
      <h3 className="text-sm font-semibold">{t("Executar agora")}</h3>
      <p className="text-xs text-muted-foreground">{t("Escolha um contato e rode o fluxo para ele. O fluxo precisa estar no ar, e roda a versão publicada.")}</p>
      <SeletorDeContato
        escolhido={contato}
        onEscolher={(c) => {
          setContato(c);
          setFeito(false);
        }}
      />
      <Button
        type="button"
        disabled={!contato || executar.isPending}
        onClick={() => contato && executar.mutate(contato.id, { onSuccess: () => setFeito(true) })}
      >
        {executar.isPending ? t("Executando…") : t("Executar para este contato")}
      </Button>
      {feito && <p className="text-xs text-success">{t("Pronto: o fluxo começou para este contato. Veja em Execuções.")}</p>}
    </section>
  );
}
