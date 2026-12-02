"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { resendRoomCheckIn } from "@/app/(app)/rooms/check-in-actions";

/** Regenera el PDF de la ficha de ingreso y vuelve a mandar los mails. */
export function ResendCheckInButton({ checkInId }: { checkInId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  return (
    <div className="flex flex-col gap-1">
      <Button
        type="button"
        variant="secondary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await resendRoomCheckIn(checkInId);
            setMsg(res.error ? { ok: false, text: res.error } : { ok: true, text: "Ficha reenviada." });
            router.refresh();
          })
        }
      >
        {pending ? "Reenviando…" : "Reenviar ficha por mail"}
      </Button>
      {msg ? <p className={`text-xs ${msg.ok ? "text-emerald-600" : "text-red-600"}`}>{msg.text}</p> : null}
    </div>
  );
}
