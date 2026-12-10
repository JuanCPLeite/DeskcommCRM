"use client";
/** Filtro do Inbox: só as conversas de contatos com negócio aberto na etapa escolhida (agrupado por funil). */
import { useT } from "@/hooks/i18n/useT";
import { useFunisComEtapas } from "@/hooks/inbox/useFunisComEtapas";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export function SeletorDeEtapaDoNegocio({ value, onChange }: { value: string | undefined; onChange(id: string | undefined): void }) {
  const t = useT();
  const { data } = useFunisComEtapas(true);
  const funis = (data ?? []).filter((f) => f.stages.length > 0);
  if (funis.length === 0) return null;
  return (
    <Select value={value ?? "todas"} onValueChange={(v) => onChange(v === "todas" ? undefined : v)}>
      <SelectTrigger className={cn("h-8 w-auto gap-1 text-xs", value != null && "border-accent bg-accent-soft text-accent")} aria-label={t("Filtrar por etapa do negócio")}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="todas">{t("Qualquer etapa")}</SelectItem>
        {funis.map((f) => (
          <SelectGroup key={f.id}>
            <SelectLabel>{f.name}</SelectLabel>
            {f.stages.map((e) => (
              <SelectItem key={e.id} value={e.id}>
                {e.name}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
