import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth-helpers";

export const metadata: Metadata = { title: "Configuración — Andes" };

const options: { href: string; title: string; description: string }[] = [
  {
    href: "/settings/general",
    title: "Condiciones y checklist",
    description: "Condiciones económicas precargadas y checklist de entrega/devolución.",
  },
  {
    href: "/settings/calendar",
    title: "Calendario",
    description: "Orden de los autos y ajustes de la vista de calendario.",
  },
  {
    href: "/settings/payment-methods",
    title: "Medios de pago",
    description: "Medios de pago disponibles al cobrar en la entrega, con % de recargo/descuento.",
  },
  {
    href: "/settings/expense-categories",
    title: "Categorías de gasto",
    description: "Categorías opcionales para clasificar los Egresos en Caja.",
  },
  {
    href: "/settings/contract",
    title: "Contrato",
    description: "Condiciones generales que el cliente lee y firma en la entrega y la devolución.",
  },
  {
    href: "/settings/room-contract",
    title: "Condiciones de habitaciones",
    description: "Condiciones de hospedaje que el huésped lee y firma en la ficha de ingreso.",
  },
  {
    href: "/settings/owner-contract",
    title: "Contrato de cesión",
    description: "Cláusulas del contrato con los dueños de los autos de terceros.",
  },
  {
    href: "/settings/emails",
    title: "Correos electrónicos",
    description: "Quién recibe cada correo (actas, informe mensual), remitente y textos de las actas.",
  },
  {
    href: "/settings/whatsapp",
    title: "WhatsApp",
    description: "Cuenta conectada (Chakra), webhook y plantillas aprobadas.",
  },
  {
    href: "/settings/ai-usage",
    title: "Consumo de IA",
    description: "Tokens y costo estimado de la IA por mes: bot de WhatsApp, analizador de precios y demás.",
  },
  {
    href: "/settings/cloud",
    title: "Nube",
    description: "Espacio usado por la base de datos y los archivos (Cloudflare R2).",
  },
  {
    href: "/settings/api-tokens",
    title: "Acceso para agentes",
    description: "Tokens para que rutinas y agentes consulten Andes y, si lo permitís, carguen movimientos de Caja (MCP / API).",
  },
  {
    href: "/users",
    title: "Usuarios",
    description: "Alta, edición y desactivación de empleados y administradores.",
  },
];

export default async function SettingsPage() {
  await requireAdmin();

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Configuración</h1>
        <p className="text-sm text-foreground/60">Ajustes generales de la aplicación.</p>
      </div>

      <ul className="flex flex-col divide-y divide-foreground/10 overflow-hidden rounded-xl border border-foreground/10">
        {options.map((o) => (
          <li key={o.href}>
            <Link
              href={o.href}
              className="flex items-center justify-between gap-3 px-4 py-4 transition-colors hover:bg-foreground/[0.03]"
            >
              <div>
                <p className="font-medium">{o.title}</p>
                <p className="text-sm text-foreground/60">{o.description}</p>
              </div>
              <span aria-hidden="true" className="text-foreground/40">›</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
