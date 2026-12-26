import type { Metadata } from "next";
import { HelpTip } from "@/components/ui/help-tip";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth-helpers";
import { formatDateTime } from "@/lib/datetime";
import { SavedBanner } from "@/components/ui/saved-banner";
import { SectionHeading } from "@/components/ui/section-heading";
import { splitParagraphs } from "@/lib/contract-text";
import { defaultRoomContractFields } from "@/lib/rooms/check-in";
import { ContractForm } from "../contract/contract-form";
import { saveRoomContract } from "./actions";
import { SettingsBackLink } from "@/components/settings/settings-back-link";

export const metadata: Metadata = { title: "Condiciones de habitaciones — Andes" };

function signedLabel(n: number) {
  if (n === 0) return "todavía sin firmas";
  return n === 1 ? "firmada en 1 ingreso" : `firmada en ${n} ingresos`;
}

export default async function RoomContractSettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  await requireAdmin();
  const { saved } = await searchParams;

  const [versions, originalSignedCount] = await Promise.all([
    prisma.roomContractVersion.findMany({
      orderBy: { createdAt: "desc" },
      take: 30,
      select: {
        id: true,
        esTitle: true,
        esBody: true,
        enTitle: true,
        enBody: true,
        createdAt: true,
        createdByName: true,
        _count: { select: { checkIns: true } },
      },
    }),
    prisma.roomCheckIn.count({ where: { contractVersionId: null } }),
  ]);
  const original = defaultRoomContractFields();
  const current = versions[0];
  const previous = versions.slice(1);

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-8">
      <div className="flex flex-col gap-2">
        <SettingsBackLink />
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Condiciones de habitaciones</h1>
          <HelpTip>
            Condiciones de hospedaje que el huésped lee y acepta al firmar la ficha de ingreso: aparecen en la pantalla de firma y en el
            PDF que se le manda por mail.
          </HelpTip>
        </div>
        <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
          Cada cambio se guarda como una versión nueva y rige para lo que se firme desde ese momento. Las fichas ya firmadas conservan
          el texto que firmó el huésped, también al reenviarlas.
        </p>
      </div>

      <SavedBanner show={saved === "1"} label="Condiciones guardadas. Rigen desde ahora para los próximos ingresos." />

      <p className="text-sm text-foreground/70">
        {current ? (
          <>
            Versión vigente: guardada por <span className="font-medium">{current.createdByName}</span> el{" "}
            {formatDateTime(current.createdAt)} · {signedLabel(current._count.checkIns)}.
          </>
        ) : (
          <>Vigente: texto original del sistema (todavía no se editó).</>
        )}
      </p>

      <ContractForm initial={current ?? original} original={original} save={saveRoomContract} saveLabel="Guardar condiciones" />

      <section className="flex flex-col gap-3 border-t border-foreground/10 pt-6">
        <SectionHeading description="Solo lectura. Para volver a una versión anterior, copiá su texto en el editor y guardá.">
          Versiones anteriores
        </SectionHeading>
        <ul className="flex flex-col gap-2">
          {previous.map((v) => (
            <VersionItem key={v.id} heading={`${formatDateTime(v.createdAt)} · ${v.createdByName}`} detail={signedLabel(v._count.checkIns)} fields={v} />
          ))}
          {current && <VersionItem heading="Texto original del sistema" detail={signedLabel(originalSignedCount)} fields={original} />}
        </ul>
        {!current && <p className="text-sm text-foreground/50">Todavía no hay versiones anteriores.</p>}
      </section>
    </div>
  );
}

function VersionItem({
  heading,
  detail,
  fields,
}: {
  heading: string;
  detail: string;
  fields: { esTitle: string; esBody: string; enTitle: string; enBody: string };
}) {
  return (
    <li>
      <details className="rounded-xl border border-foreground/10 px-4 py-3">
        <summary className="cursor-pointer text-sm">
          <span className="font-medium">{heading}</span>
          <span className="text-foreground/50"> · {detail}</span>
        </summary>
        <div className="mt-3 flex flex-col gap-4 text-sm leading-relaxed text-foreground/80">
          {(
            [
              ["Español", fields.esTitle, fields.esBody],
              ["Inglés", fields.enTitle, fields.enBody],
            ] as const
          ).map(([lang, title, body]) => (
            <div key={lang} className="flex flex-col gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-foreground/50">{lang}</p>
              <p className="font-semibold">{title}</p>
              {splitParagraphs(body).map((p, i) => (
                <p key={i} className="whitespace-pre-line">{p}</p>
              ))}
            </div>
          ))}
        </div>
      </details>
    </li>
  );
}
