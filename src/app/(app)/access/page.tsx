import type { Metadata } from "next";
import { HelpTip } from "@/components/ui/help-tip";
import { requireUser } from "@/lib/auth-helpers";
import { listAccessCredentials, canRevealAccessCredential } from "@/lib/access-credentials";
import { SectionHeading } from "@/components/ui/section-heading";
import { AccessCredentialForm } from "@/components/access/access-credential-form";
import { AccessCredentialList } from "@/components/access/access-credential-list";
import { TeamTabs } from "@/components/tasks/team-tabs";

export const metadata: Metadata = { title: "Accesos — Andes" };

export default async function AccessPage() {
  const user = await requireUser();
  const credentials = await listAccessCredentials();

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-8">
      <TeamTabs active="access" />
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Accesos</h1>
          <HelpTip>
            Usuario y contraseña de los sitios y servicios que usa el equipo. Cualquiera puede cargar,
            editar o borrar un acceso; &quot;Solo admin&quot; restringe quién puede ver la contraseña o el
            extra de ese acceso puntual.
          </HelpTip>
        </div>
      </div>

      <section className="flex flex-col gap-3">
        <SectionHeading>Cargar nuevo acceso</SectionHeading>
        <AccessCredentialForm />
      </section>

      <section className="flex flex-col gap-3">
        <SectionHeading>{credentials.length} accesos</SectionHeading>
        {credentials.length > 0 ? (
          <AccessCredentialList
            credentials={credentials.map((c) => ({ ...c, canReveal: canRevealAccessCredential(c.adminOnly, user.role) }))}
          />
        ) : (
          <p className="text-sm text-foreground/50">Todavía no hay accesos cargados.</p>
        )}
      </section>
    </div>
  );
}
