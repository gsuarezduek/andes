import { Badge, type Tone } from "@/components/ui/badge";
import { GUARANTEE_STATUS_LABELS, type GuaranteeStatus } from "@/lib/rental-payment-groups";

const TONES: Record<GuaranteeStatus, Tone> = {
  held: "amber",
  returned: "emerald",
  partial: "blue",
  charged: "red",
};

export function GuaranteeStatusBadge({ status }: { status: GuaranteeStatus }) {
  return <Badge tone={TONES[status]}>{GUARANTEE_STATUS_LABELS[status]}</Badge>;
}
