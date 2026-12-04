import type { Metadata } from "next";

import { AbrirFluxo } from "./_client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Fluxo" };

export default async function FluxoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Auth e organização já vêm garantidas pelo layout de /app; o fluxo carrega pela API, que confere o papel
  // `manager` e a organização por conta própria.
  return <AbrirFluxo id={id} />;
}
