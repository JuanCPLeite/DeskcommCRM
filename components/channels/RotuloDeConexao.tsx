"use client";
/**
 * Uma conexão na tela: o ÍCONE da rede (WhatsApp, Instagram, Facebook) e depois o nome — em vez de a rede
 * escrita por extenso. Um lugar só, para a conexão ter a mesma cara no Inbox, na Central de Conexões,
 * nas campanhas e onde mais aparecer.
 */
import { IconeDoCanal } from "@/components/fluxos/IconeDoCanal";
import { useT } from "@/hooks/i18n/useT";
import { channelLabel, type ChannelSession } from "@/hooks/channels/useChannelSessions";
import type { Canal } from "@/lib/fluxos/canais";

type Conexao = Pick<ChannelSession, "display_name" | "phone_number" | "waha_session_name"> & { provider?: string | null };

/** A rede de uma conexão. As redes sociais (`meta_social`) dizem a rede no começo do nome; o resto é número de WhatsApp. */
export function canalDaConexao(c: Pick<Conexao, "provider" | "display_name">): Canal | null {
  if (c.provider === "meta_social") return /^\s*facebook/i.test(c.display_name ?? "") ? "facebook" : "instagram";
  if (c.provider === "telegram" || c.provider === "zernio" || c.provider === "zernio_social" || c.provider === "datafy") return null;
  return "whatsapp";
}

/** O nome sem o prefixo da rede ("Instagram · loja" -> "loja"): o ícone já diz qual é. */
export function nomeDaConexao(c: Conexao, t: (s: string) => string): string {
  const nome = channelLabel(c, t);
  return c.provider === "meta_social" ? nome.replace(/^\s*(instagram|facebook)\s*[·\-–:]\s*/i, "") || nome : nome;
}

export function RotuloDeConexao({ c }: { c: Conexao }) {
  const t = useT();
  const canal = canalDaConexao(c);
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      {canal && <IconeDoCanal canal={canal} size={14} />}
      <span className="truncate">{nomeDaConexao(c, t)}</span>
    </span>
  );
}
