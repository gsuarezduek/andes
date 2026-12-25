import { HelpTip } from "@/components/ui/help-tip";

/**
 * Qué es cada botón de una cuenta corriente (proveedor o asociado) y qué
 * quiere decir el saldo, en un `?` (v284) en vez de texto fijo: va una vez
 * arriba de la lista y al lado de los botones en la página de la cuenta.
 * Cada formulario sigue con su cartel (`MovementExplainer`) al abrirlo.
 */
export function ThirdPartyActionsHelp({ ownership }: { ownership: "provider" | "associate" }) {
  const associate = ownership === "associate";
  return (
    <HelpTip label="Qué es cada botón">
      <span>
        <strong>Le debemos / A favor:</strong> el saldo de la cuenta corriente. «Le debemos» es lo que falta pagarle;
        «A favor», lo que le pagamos de más (o lo que nos debe).
      </span>
      <span>
        <strong>+ Deuda:</strong> anotar algo que le debemos y todavía no le pagamos
        {associate
          ? " (el sueldo, extras, o algo que pagó con su plata en nombre de la empresa)"
          : " (una factura, un service, un repuesto que nos dejó a cuenta)"}
        . No mueve caja: sube el saldo.
      </span>
      <span>
        <strong>+ Pago:</strong>{" "}
        {associate
          ? "pregunta de dónde salió la plata. De una cuenta de la empresa es un egreso; si un cliente le pagó directo a él, es un ingreso de la empresa. Los dos bajan lo que le debemos."
          : "le pagamos con plata de una cuenta de la empresa. Es un egreso de la caja y baja lo que le debemos."}
      </span>
      <span>
        <strong>Compensar:</strong> le pagamos cargándole esa misma deuda a otra cuenta corriente, sin pasar por la
        caja. Ej: un asociado compra cubiertas para uso personal y el proveedor se las cobra a la empresa.
      </span>
    </HelpTip>
  );
}

/** Fila chica arriba de la lista de cuentas corrientes con el `?` de los botones. */
export function ThirdPartyListHelp({ ownership }: { ownership: "provider" | "associate" }) {
  return (
    <p className="flex items-center justify-end gap-1.5 text-xs text-foreground/50">
      Deuda, Pago y Compensar
      <ThirdPartyActionsHelp ownership={ownership} />
    </p>
  );
}
