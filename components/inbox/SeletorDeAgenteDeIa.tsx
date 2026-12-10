"use client";
/** Filtro do Inbox por agente de IA: só as conversas que o agente escolhido conduz. Some quando a organização não tem agente. */
import { useT } from "@/hooks/i18n/useT";
import { useAgentsList } from "@/hooks/ai/useAgents";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export function SeletorDeAgenteDeIa({ value, onChange }: { value: string | undefined; onChange(id: string | undefined): void }) {
  const t = useT();
  const { data } = useAgentsList();
  const agentes = data ?? [];
  if (agentes.length === 0) return null;
  return (
    <Select value={value ?? "todos"} onValueChange={(v) => onChange(v === "todos" ? undefined : v)}>
      <SelectTrigger className={cn("h-8 w-auto gap-1 text-xs", value != null && "border-accent bg-accent-soft text-accent")} aria-label={t("Filtrar por agente de IA")}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="todos">{t("Todos os agentes de IA")}</SelectItem>
        {agentes.map((a) => (
          <SelectItem key={a.id} value={a.id}>
            {a.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
