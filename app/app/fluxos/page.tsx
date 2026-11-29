import type { Metadata } from "next";

import { ListaDeFluxos } from "./_client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Fluxos" };

export default function FluxosPage() {
  // Auth e organização já vêm garantidas pelo layout de /app; a lista carrega pela API, que confere o papel
  // `manager` por conta própria.
  return <ListaDeFluxos />;
}
