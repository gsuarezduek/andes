import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { CONFIRMATION_CONTACT } from "./dictionary";
import type { ConfirmationData } from "./data";

const GREEN = "#5fa83b";
const GREEN_SOFT = "#eef6e9";
const MUTED = "#6b7280";
const LINE = "#e5e7eb";

const s = StyleSheet.create({
  page: { paddingTop: 36, paddingHorizontal: 44, paddingBottom: 40, fontSize: 10, color: "#111827", fontFamily: "Helvetica", lineHeight: 1.35 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingBottom: 10, borderBottomWidth: 1.5, borderBottomColor: GREEN },
  logo: { width: 120, height: 47, objectFit: "contain" },
  title: { fontSize: 16, fontFamily: "Helvetica-Bold", textAlign: "right" },
  number: { fontSize: 11, color: MUTED, textAlign: "right", marginTop: 4 },
  numberValue: { fontSize: 13, fontFamily: "Helvetica-Bold", color: GREEN },
  table: { marginTop: 8 },
  row: { flexDirection: "row", paddingVertical: 5, paddingHorizontal: 6, borderBottomWidth: 0.5, borderBottomColor: LINE },
  rowLabel: { width: 150, color: MUTED, fontSize: 9.5 },
  rowValue: { fontFamily: "Helvetica-Bold" },
  rowSub: { fontFamily: "Helvetica", color: "#374151", fontSize: 9.5 },
  status: { fontFamily: "Helvetica-Bold", color: GREEN },
  sectionTitle: { fontSize: 12, fontFamily: "Helvetica-Bold", color: GREEN, marginTop: 16, marginBottom: 4, paddingHorizontal: 6 },
  priceRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 5, paddingHorizontal: 6, borderBottomWidth: 0.5, borderBottomColor: LINE },
  totalRow: { backgroundColor: GREEN_SOFT, fontFamily: "Helvetica-Bold" },
  balanceRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 6, paddingHorizontal: 6, backgroundColor: GREEN, color: "#ffffff", fontFamily: "Helvetica-Bold" },
  note: { fontSize: 8.5, color: MUTED, marginTop: 4, paddingHorizontal: 6 },
  bullet: { paddingHorizontal: 6, marginBottom: 2 },
  contact: { fontFamily: "Helvetica-Bold", paddingHorizontal: 6 },
  footer: { marginTop: 22, fontSize: 8.5, color: MUTED, textAlign: "center" },
});

function Row({ label, value, sub, valueStyle }: { label: string; value: string; sub?: string | null; valueStyle?: typeof s.rowValue }) {
  return (
    <View style={s.row} wrap={false}>
      <Text style={s.rowLabel}>{label}</Text>
      <View style={{ flex: 1 }}>
        <Text style={valueStyle ?? s.rowValue}>{value}</Text>
        {sub ? <Text style={s.rowSub}>{sub}</Text> : null}
      </View>
    </View>
  );
}

function PriceRow({ label, amount, bold }: { label: string; amount: string; bold?: boolean }) {
  return (
    <View style={bold ? [s.priceRow, s.totalRow] : s.priceRow} wrap={false}>
      <Text>{label}</Text>
      <Text>{amount}</Text>
    </View>
  );
}

/** Confirmación de reserva para el cliente: una página, sin nada interno. */
export function BookingConfirmationDocument({ data, logoDataUri }: { data: ConfirmationData; logoDataUri: string }) {
  const { t } = data;
  const hasMoney = data.priceLines.length > 0 || data.total != null || data.paid != null || data.balance != null;
  return (
    <Document title={`${t.title} ${data.number}`} author="MDZ Rent a Car">
      <Page size="A4" style={s.page}>
        <View style={s.header}>
          {/* eslint-disable-next-line jsx-a11y/alt-text */}
          <Image style={s.logo} src={logoDataUri} />
          <View>
            <Text style={s.title}>{t.title}</Text>
            <Text style={s.number}>
              {t.bookingNo} <Text style={s.numberValue}>{data.number}</Text>
            </Text>
          </View>
        </View>

        <View style={s.table}>
          <Row label={t.status} value={data.statusLabel} valueStyle={s.status} />
          <Row label={t.createdAt} value={data.createdDate} />
          <Row label={t.client} value={data.clientName} />
          {data.vehicle ? <Row label={t.vehicle} value={data.vehicle} /> : null}
          <Row label={t.pickup} value={data.pickup.when} sub={data.pickup.place} />
          <Row label={t.dropoff} value={data.dropoff.when} sub={data.dropoff.place} />
          {data.days ? <Row label={t.days} value={data.days} /> : null}
        </View>

        {hasMoney ? (
          <View wrap={false}>
            <Text style={s.sectionTitle}>{t.pricesTitle}</Text>
            {data.priceLines.map((l, i) => (
              <PriceRow key={i} label={l.label} amount={l.amount} />
            ))}
            {data.discount ? <PriceRow label={data.discount.label} amount={data.discount.amount} /> : null}
            {data.total != null ? <PriceRow label={t.total} amount={data.total} bold /> : null}
            {data.paid != null ? <PriceRow label={t.paid} amount={`– ${data.paid}`} /> : null}
            {data.balance != null ? (
              <View style={s.balanceRow}>
                <Text>{t.balance}</Text>
                <Text>{data.balance}</Text>
              </View>
            ) : null}
            <Text style={s.note}>{t.vatIncluded}</Text>
          </View>
        ) : null}

        <View wrap={false}>
          <Text style={s.sectionTitle}>{t.bringTitle}</Text>
          {t.bringItems.map((item, i) => (
            <Text key={i} style={s.bullet}>
              • {item}
            </Text>
          ))}
        </View>

        <View wrap={false}>
          <Text style={s.sectionTitle}>{t.contactTitle}</Text>
          <Text style={s.contact}>
            WhatsApp {CONFIRMATION_CONTACT.whatsapp} · {CONFIRMATION_CONTACT.web} · {t.hours}
          </Text>
        </View>

        <Text style={s.footer}>{t.footer}</Text>
      </Page>
    </Document>
  );
}
