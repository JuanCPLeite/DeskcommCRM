"use client";
/**
 * O ícone de um canal (Instagram, Facebook, WhatsApp) com a cor da marca, para a pessoa reconhecer de relance em
 * qual rede um gatilho, uma conta ou um passo vale. A cor é a da MARCA da rede (reconhecimento), não a do tema.
 */
import type { ComponentType } from "react";

import { useT } from "@/hooks/i18n/useT";
import { ROTULO_DO_CANAL, type Canal } from "@/lib/fluxos/canais";
import { InstagramLogo, MessengerLogo, WhatsappLogo } from "@/lib/ui/icons";

type Icone = ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean; weight?: "fill" | "regular" | "bold" }>;

const ICONE: Record<Canal, Icone> = { instagram: InstagramLogo, facebook: MessengerLogo, whatsapp: WhatsappLogo };
const COR_DA_MARCA: Record<Canal, string> = { instagram: "#E1306C", facebook: "#1877F2", whatsapp: "#25D366" };

export function IconeDoCanal({ canal, size = 14 }: { canal: Canal; size?: number }) {
  const t = useT();
  const I = ICONE[canal];
  return (
    <span title={ROTULO_DO_CANAL[canal]} aria-label={`${t("Canal")}: ${ROTULO_DO_CANAL[canal]}`} role="img" className="inline-flex shrink-0 items-center" style={{ color: COR_DA_MARCA[canal] }} data-canal={canal}>
      <I size={size} weight="fill" aria-hidden />
    </span>
  );
}

/** Vários canais lado a lado. */
export function IconesDosCanais({ canais, size = 14 }: { canais: readonly Canal[]; size?: number }) {
  if (canais.length === 0) return null;
  return (
    <span className="inline-flex items-center gap-1">
      {canais.map((c) => (
        <IconeDoCanal key={c} canal={c} size={size} />
      ))}
    </span>
  );
}
