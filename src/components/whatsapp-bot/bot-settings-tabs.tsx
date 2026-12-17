"use client";

import { useState, type ReactNode } from "react";
import { TabBar } from "@/components/ui/tabs";

const SECTIONS = ["Personalidad", "Políticas", "Seguridad", "Etiquetas", "Bandeja", "Ejemplos", "Documentos", "Calidad", "Probar"];

export function BotSettingsTabs({
  personality,
  policies,
  security,
  states,
  inbox,
  examples,
  documents,
  quality,
  playground,
  initialTab,
}: {
  personality: ReactNode;
  policies: ReactNode;
  security: ReactNode;
  states: ReactNode;
  /** Etiquetas con IA, alertas y tiempo de respuesta: valen aunque el bot esté apagado. */
  inbox: ReactNode;
  examples: ReactNode;
  documents: ReactNode;
  quality: ReactNode;
  playground: ReactNode;
  /** Pestaña a abrir por nombre (`?tab=Etiquetas`, desde los avisos de Configuración, v235). */
  initialTab?: string;
}) {
  const [active, setActive] = useState(() => Math.max(0, SECTIONS.indexOf(initialTab ?? "")));
  const panels = [personality, policies, security, states, inbox, examples, documents, quality, playground];

  return (
    <div className="flex flex-col gap-5">
      <TabBar sections={SECTIONS} active={active} onChange={setActive} />
      {panels[active]}
    </div>
  );
}
