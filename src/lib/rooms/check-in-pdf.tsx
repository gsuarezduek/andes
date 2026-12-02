import { Document, Page, Text, View, Image } from "@react-pdf/renderer";
import { styles } from "@/lib/acta/styles";
import { Rows } from "@/lib/acta/components/rows";
import { Footer } from "@/lib/acta/components/footer";
import type { ActaRow } from "@/lib/acta/types";
import type { ContractText } from "@/lib/contract-text";
import type { RoomCheckInDictionary } from "@/lib/i18n/room-checkin";

export type RoomCheckInPdfData = {
  t: RoomCheckInDictionary;
  company: { name: string; legalName: string; cuit: string; address: string; phone: string; web: string };
  parties: string;
  placeStr: string;
  dateStr: string;
  guestRows: ActaRow[];
  stayRows: ActaRow[];
  moneyRows: ActaRow[];
  inventory: { label: string; ok: boolean }[];
  inventoryNotes: string | null;
  contract: ContractText;
  signatureDataUri?: string;
  signerName: string;
  registeredBy: string;
};

/** Ficha de ingreso de una habitación: una página con todo, como el papel. */
export function RoomCheckInDocument(d: RoomCheckInPdfData) {
  const { t } = d;
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={[styles.brand, { marginBottom: 4 }]}>{d.company.name}</Text>
            <Text style={styles.brandSub}>
              {d.company.phone} · {d.company.web}
            </Text>
            <Text style={styles.brandSub}>
              {d.company.legalName} · CUIT {d.company.cuit}
            </Text>
          </View>
          <View>
            <Text style={styles.title}>{t.title}</Text>
            <Text style={[styles.brandSub, { textAlign: "right" }]}>
              {t.place}: {d.placeStr}
            </Text>
            <Text style={[styles.brandSub, { textAlign: "right" }]}>
              {t.date}: {d.dateStr}
            </Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text>{d.parties}</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t.guestTitle}</Text>
          <Rows rows={d.guestRows} grid />
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t.stayTitle}</Text>
          <Rows rows={d.stayRows} grid />
        </View>

        {d.moneyRows.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t.moneyTitle}</Text>
            <Rows rows={d.moneyRows} grid />
          </View>
        ) : null}

        {d.inventory.length > 0 || d.inventoryNotes ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t.inventoryTitle}</Text>
            <View style={styles.checklistWrap}>
              {d.inventory.map((c, i) => (
                <View style={styles.li} key={i}>
                  <Text>{c.label}</Text>
                  <Text style={c.ok ? styles.ok : styles.fail}>{c.ok ? t.inventoryOk : t.inventoryMissing}</Text>
                </View>
              ))}
            </View>
            {d.inventoryNotes ? (
              <Text style={[styles.small, { marginTop: 4 }]}>
                {t.inventoryNotes}: {d.inventoryNotes}
              </Text>
            ) : null}
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{d.contract.title}</Text>
          {d.contract.paragraphs.map((p, i) => (
            <Text key={i} style={styles.legalP}>
              {p}
            </Text>
          ))}
        </View>

        <View style={[styles.section, styles.signatureBox]} wrap={false}>
          <Text style={styles.sectionTitle}>{t.signatureTitle}</Text>
          {d.signatureDataUri ? (
            // eslint-disable-next-line jsx-a11y/alt-text
            <Image src={d.signatureDataUri} style={styles.signatureImg} />
          ) : null}
          <Text style={styles.value}>
            {t.signerName}: {d.signerName}
          </Text>
          <Text style={styles.small}>
            {t.registeredBy}: {d.registeredBy}
          </Text>
        </View>

        <Footer companyName={d.company.name} dateStr={d.dateStr} />
      </Page>
    </Document>
  );
}
