"use client";

import { HelpTip } from "@/components/ui/help-tip";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { formatArs } from "@/lib/contract";
import { APP_TIME_ZONE } from "@/lib/datetime";
import { disableWebRateRuleAction, enableWebRateRuleAction, restoreWebRatesAction } from "./actions";

export type RulePreviewModel = {
  wpCarId: number;
  name: string;
  /** Filas que cambiarían. */
  count: number;
  /** Algunas para mostrar (7, 15 y 30 días si están). */
  samples: { days: number; oldCost: number; newCost: number }[];
};

type Props = {
  isAdmin: boolean;
  enabled: boolean;
  ruleText: string | null;
  hasWebTable: boolean;
  appliedAt: string | null;
  error: string | null;
  canRestore: boolean;
  preview: RulePreviewModel[];
};

const box = "flex flex-col gap-2 rounded-xl border p-4 text-sm";

/** La regla de alquiler largo aplicada a la tabla de la web (v221). */
export function WebRulePanel(props: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState<"enable" | "restore" | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const rows = props.preview.reduce((acc, m) => acc + m.count, 0);

  function run(action: () => Promise<{ error?: string; rows?: number }>, okText: (rows: number) => string) {
    setMessage(null);
    start(async () => {
      const res = await action();
      setConfirm(null);
      setMessage(res.error ? { tone: "error", text: res.error } : { tone: "ok", text: okText(res.rows ?? 0) });
      router.refresh();
    });
  }

  const appliedAt = props.appliedAt
    ? new Intl.DateTimeFormat("es-AR", {
        timeZone: APP_TIME_ZONE,
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(new Date(props.appliedAt))
    : null;

  return (
    <section
      className={`${box} ${props.enabled ? "border-emerald-500/30 bg-emerald-500/5" : "border-foreground/10 bg-foreground/[0.02]"}`}
    >
      <div className="flex items-center gap-2">
        <h2 className="font-semibold">Regla de alquiler largo en la web</h2>
        <HelpTip>
          <span>La regla se cambia en Configuración → General.</span>
          <span>El precio de 1 día sale de Precios en USD, al publicarlos; los de 2 días o más, de la regla.</span>
          <span>
            Prendida, cada sincronización (cada 15 min) ajusta la tabla de la web a la regla: si alguien cambia en
            VikRentCar el precio de 2 días o más, se vuelve a la regla en el próximo sync.
          </span>
        </HelpTip>
      </div>
      <p className="text-foreground/70">
        {props.ruleText ? `Regla: ${props.ruleText}.` : "No hay regla de alquiler largo cargada."}
      </p>

      {props.enabled ? (
        <>
          <p className="font-medium text-emerald-800 dark:text-emerald-300">
            Prendida: se aplica en cada sync.
            {appliedAt ? ` Último control: ${appliedAt}.` : ""}
          </p>
        </>
      ) : !props.hasWebTable ? (
        <p className="text-foreground/60">Hace falta instalar andes-sync 1.17.0 en la web para ver la vista previa y aplicarla.</p>
      ) : rows === 0 ? (
        <p className="text-foreground/70">La tabla de la web ya coincide con la regla.</p>
      ) : (
        <p className="text-foreground/70">
          Apagada. Con la regla cambiarían <strong>{rows}</strong> precios en <strong>{props.preview.length}</strong>{" "}
          {props.preview.length === 1 ? "modelo" : "modelos"}:
        </p>
      )}

      {props.enabled && props.preview.length > 0 && (
        <p className="text-amber-800 dark:text-amber-300">Faltan ajustar {rows} precios: se mandan en el próximo sync.</p>
      )}
      {props.error && <p className="text-red-700 dark:text-red-400">Último intento con errores: {props.error}</p>}

      {props.preview.length > 0 && (
        <ul className="divide-y divide-foreground/10 rounded-lg border border-foreground/10 bg-background">
          {props.preview.map((m) => (
            <li key={m.wpCarId} className="flex flex-col gap-0.5 px-3 py-2">
              <span className="font-medium">
                {m.name} <span className="font-normal text-foreground/50">· {m.count} precios</span>
              </span>
              {m.samples.map((s) => (
                <span key={s.days} className="text-xs tabular-nums text-foreground/70">
                  {s.days} días: {formatArs(s.oldCost)} → <strong className="text-foreground">{formatArs(s.newCost)}</strong>
                </span>
              ))}
            </li>
          ))}
        </ul>
      )}

      {message && (
        <p className={message.tone === "ok" ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}>
          {message.text}
        </p>
      )}

      {props.isAdmin && (
        <div className="flex flex-wrap gap-2 pt-1">
          {!props.enabled && props.hasWebTable && props.ruleText && (
            <button
              type="button"
              disabled={pending}
              onClick={() => setConfirm("enable")}
              className="rounded-lg bg-foreground px-4 py-2 font-semibold text-background disabled:opacity-50"
            >
              Aplicar la regla en la web
            </button>
          )}
          {props.enabled && (
            <button
              type="button"
              disabled={pending}
              onClick={() => run(disableWebRateRuleAction, () => "Apagada: la tabla de la web queda como está.")}
              className="rounded-lg border border-foreground/15 px-4 py-2 font-medium disabled:opacity-50"
            >
              {pending ? "Apagando…" : "Apagar"}
            </button>
          )}
          {props.canRestore && (
            <button
              type="button"
              disabled={pending}
              onClick={() => setConfirm("restore")}
              className="rounded-lg border border-foreground/15 px-4 py-2 font-medium disabled:opacity-50"
            >
              Restaurar la tabla de antes
            </button>
          )}
        </div>
      )}

      <Modal
        open={confirm === "enable"}
        onClose={() => setConfirm(null)}
        title="Aplicar la regla en la web"
        className="max-w-md"
      >
        <div className="flex flex-col gap-3 text-sm">
          <p>
            Se cambian ya mismo <strong>{rows}</strong> precios de la tabla de VikRentCar y, desde ahora, cada sync la
            mantiene según la regla. El precio de 1 día no se toca y las reservas ya hechas no cambian.
          </p>
          <p className="text-foreground/70">Andes guarda la tabla de antes: se puede restaurar desde acá.</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setConfirm(null)} className="rounded-lg px-4 py-2 font-medium">
              Cancelar
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                run(enableWebRateRuleAction, (n) => (n > 0 ? `Listo: la web tomó ${n} precios nuevos.` : "Listo: la web ya coincidía."))
              }
              className="rounded-lg bg-foreground px-4 py-2 font-semibold text-background disabled:opacity-50"
            >
              {pending ? "Aplicando…" : "Aplicar"}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={confirm === "restore"}
        onClose={() => setConfirm(null)}
        title="Restaurar la tabla de antes"
        className="max-w-md"
      >
        <div className="flex flex-col gap-3 text-sm">
          <p>
            Se apaga la regla y la tabla de VikRentCar vuelve a los precios que tenía antes de aplicarla. Andes sigue
            cotizando con la regla de Configuración.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setConfirm(null)} className="rounded-lg px-4 py-2 font-medium">
              Cancelar
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => run(restoreWebRatesAction, (n) => `Listo: la web volvió a la tabla de antes (${n} precios).`)}
              className="rounded-lg bg-foreground px-4 py-2 font-semibold text-background disabled:opacity-50"
            >
              {pending ? "Restaurando…" : "Restaurar"}
            </button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
