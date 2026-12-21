"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/fields";
import { createApiToken } from "./actions";

/**
 * Crea un token y lo muestra **una sola vez**, con cómo conectarlo: por MCP
 * (Claude Code, Grok u otro cliente que acepte un header) o por REST con curl.
 * Por defecto es de solo lectura; con la casilla, además carga ingresos y
 * egresos de Caja (alcance `cash:write`, v167).
 */
export function ApiTokenCreator({ baseUrl }: { baseUrl: string }) {
  const [name, setName] = useState("");
  const [cashWrite, setCashWrite] = useState(false);
  const [pricingWrite, setPricingWrite] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function create() {
    setError(undefined);
    startTransition(async () => {
      const result = await createApiToken(name, { cashWrite, pricingWrite });
      if (result.error) setError(result.error);
      else if (result.token) {
        setToken(result.token);
        setName("");
        setCashWrite(false);
      }
    });
  }

  if (token) {
    const mcpUrl = `${baseUrl}/api/mcp`;
    const claudeCode = `claude mcp add --transport http andes ${mcpUrl} --header "Authorization: Bearer ${token}"`;
    const curl = `curl -H "Authorization: Bearer ${token}" "${baseUrl}/api/v1/list_rentals?from=2026-12-01&to=2026-12-31"`;
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-sm">
        <p className="font-medium text-emerald-700 dark:text-emerald-400">
          Token creado. Copialo ahora: no se vuelve a mostrar.
        </p>
        <CopyBlock label="Token" value={token} />
        <CopyBlock label="Servidor MCP (URL)" value={mcpUrl} />
        <CopyBlock label="Claude Code" value={claudeCode} />
        <CopyBlock label="REST (ejemplo con curl)" value={curl} />
        <p className="text-xs text-foreground/60">
          El índice de la API REST, con todos los parámetros, está en <span className="font-mono">{baseUrl}/api/v1</span>{" "}
          (con el mismo header).
        </p>
        <Button type="button" variant="secondary" onClick={() => setToken(null)}>
          Listo, ya lo guardé
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <TextField
        id="apiTokenName"
        label="Nombre"
        hint="Para reconocerlo en la lista, ej. «Rutina diaria de Caja»"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={80}
      />
      <label className="flex items-start gap-2 text-sm text-foreground/70">
        <input
          type="checkbox"
          checked={cashWrite}
          onChange={(e) => setCashWrite(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-foreground/30"
        />
        <span>
          Puede cargar ingresos, egresos y rendimientos en Caja
          <span className="block text-xs text-foreground/50">
            Quedan a tu nombre y marcados «vía agente» con el nombre del token. Puede borrar lo que cargó él mismo en
            las últimas 24 h y corregir fecha, categoría y detalle de cualquier movimiento (nunca monto ni cuenta). Sin
            tildar, el token solo consulta.
          </span>
        </span>
      </label>
      <label className="flex items-start gap-2 text-sm text-foreground/70">
        <input
          type="checkbox"
          checked={pricingWrite}
          onChange={(e) => setPricingWrite(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-foreground/30"
        />
        <span>
          Puede cargar y publicar los precios en USD de la web
          <span className="block text-xs text-foreground/50">
            Precios por modelo, meses de temporada alta, fines de semana largos y el dólar de precios, y «Publicar en la
            web» (cambia los precios y temporadas de VikRentCar). Queda en el historial «vía agente». Restaurar la web
            sigue siendo solo desde la pantalla.
          </span>
        </span>
      </label>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <Button type="button" onClick={create} disabled={pending || !name.trim()}>
        {pending
          ? "Creando…"
          : cashWrite || pricingWrite
            ? `Crear token con ${[cashWrite && "carga de Caja", pricingWrite && "precios en USD"].filter(Boolean).join(" y ")}`
            : "Crear token de solo lectura"}
      </Button>
    </div>
  );
}

function CopyBlock({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Sin permiso de portapapeles: el texto ya está visible para copiarlo a mano.
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-foreground/60">{label}</span>
        <button type="button" onClick={copy} className="text-xs font-medium text-foreground/60 hover:text-foreground">
          {copied ? "Copiado ✓" : "Copiar"}
        </button>
      </div>
      <code className="block break-all rounded-lg bg-foreground/5 px-3 py-2 font-mono text-xs">{value}</code>
    </div>
  );
}
