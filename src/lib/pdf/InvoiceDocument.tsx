"use client";

// src/lib/pdf/InvoiceDocument.tsx
// React-PDF document component. Uses ONLY the prebuilt model from
// buildInvoicePdfModel; no business logic, no DB, no amounts from the client.
//
// Fonts are bundled locally (Noto Sans, OFL) and registered via Font.register
// using a filesystem path. No network font fetching at runtime.

import { Font, Page, Text, View, Document, StyleSheet } from "@react-pdf/renderer";
import path from "path";
import type { InvoicePdfModel } from "@/lib/invoice-pdf-model";

// Register bundled fonts (regular + bold point to the same OFL TTF since only
// the regular file is vendored here; bold weight falls back to the regular file).
const FONT_DIR = path.join(process.cwd(), "src/assets/fonts");
Font.register({
  family: "Noto Sans",
  fonts: [
    { src: `${FONT_DIR}/NotoSans-Regular.ttf`, fontWeight: 400, fontStyle: "normal" },
    { src: `${FONT_DIR}/NotoSans-Regular.ttf`, fontWeight: 700, fontStyle: "normal" },
  ],
});

// Disable hyphenation so words never break strangely across lines.
Font.registerHyphenationCallback((w: string) => [w]);

const styles = StyleSheet.create({
  page: {
    size: "A4",
    marginTop: 40,
    marginRight: 40,
    marginBottom: 50,
    marginLeft: 40,
    fontFamily: "Noto Sans",
    fontSize: 9,
    color: "#1f2937",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 20,
  },
  sellerBlock: {
    flex: 1,
  },
  invoiceTitle: {
    textAlign: "right",
    fontSize: 26,
    fontWeight: 700,
    color: "#111827",
  },
  invoiceNumber: {
    textAlign: "right",
    fontSize: 12,
    color: "#6b7280",
    marginTop: 4,
  },
  statusLabel: {
    fontSize: 9,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: 0.08,
    paddingTop: 4,
    paddingRight: 8,
    paddingBottom: 4,
    paddingLeft: 8,
    borderRadius: 3,
    marginBottom: 16,
    alignSelf: "flex-start",
  },
  statusPaid: {
    backgroundColor: "#fef3c7",
    color: "#92400c",
    borderColor: "#fcd34d",
    borderWidth: 1,
    borderStyle: "solid",
  },
  statusDraft: {
    backgroundColor: "#e5e7eb",
    color: "#4b5563",
  },
  statusOverdue: {
    backgroundColor: "#fee2e2",
    color: "#b91c1c",
    borderColor: "#fca5a5",
    borderWidth: 1,
    borderStyle: "solid",
  },
  sectionTitle: {
    fontSize: 10,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: 0.08,
    color: "#6b7280",
    marginBottom: 6,
  },
  block: {
    marginBottom: 14,
  },
  blockRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  blockLabel: {
    fontSize: 8,
    color: "#6b7280",
  },
  blockValue: {
    fontSize: 9,
    color: "#111827",
  },
  table: {
    width: "100%",
    borderTopWidth: 1,
    borderTopColor: "#111827",
    borderBottomWidth: 1,
    borderBottomColor: "#111827",
    marginBottom: 16,
  },
  tableHeader: {
    flexDirection: "row",
    backgroundColor: "#f3f4f6",
    marginBottom: 0,
  },
  tableHeaderCell: {
    fontSize: 8,
    fontWeight: 700,
    color: "#6b7280",
    textTransform: "uppercase",
    letterSpacing: 0.08,
    paddingTop: 6,
    paddingRight: 8,
    paddingBottom: 6,
    paddingLeft: 8,
  },
  tableRow: {
    flexDirection: "row",
    paddingTop: 6,
    paddingRight: 8,
    paddingBottom: 6,
    paddingLeft: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#e5e7eb",
  },
  tableCellDesc: {
    fontSize: 9,
    color: "#1f2937",
  },
  tableCellRight: {
    fontSize: 9,
    color: "#1f2937",
    textAlign: "right",
  },
  totalsBlock: {
    flexDirection: "row",
    justifyContent: "flex-end",
    marginBottom: 20,
  },
  totalsTable: {
    width: 220,
  },
  totalsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingTop: 4,
    paddingBottom: 4,
  },
  totalsRowLabel: {
    fontSize: 9,
    color: "#6b7280",
  },
  totalsRowValue: {
    fontSize: 9,
    color: "#1f2937",
    textAlign: "right",
  },
  totalsTotalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingTop: 6,
    paddingBottom: 2,
    borderTopWidth: 1,
    borderTopColor: "#111827",
    marginTop: 4,
  },
  totalsTotalLabel: {
    fontSize: 11,
    fontWeight: 700,
    color: "#111827",
  },
  totalsTotalValue: {
    fontSize: 11,
    fontWeight: 800,
    color: "#111827",
    textAlign: "right",
  },
  notes: {
    fontSize: 9,
    color: "#1f2937",
    marginBottom: 24,
  },
  footer: {
    position: "absolute",
    bottom: 20,
    left: 40,
    right: 40,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7,
    color: "#9ca3af",
  },
  footerLeft: {
    fontSize: 7,
    color: "#9ca3af",
  },
});

function renderAddressLines(lines: string[]): React.ReactElement[] {
  return lines.map((line, i) => (
    <Text key={i} style={styles.blockValue}>
      {line}
    </Text>
  ));
}

interface InvoiceDocumentProps {
  model: InvoicePdfModel;
}

export function InvoiceDocument({ model }: InvoiceDocumentProps): React.ReactElement {
  const statusVariant =
    model.status === "PAID"
      ? styles.statusPaid
      : model.status === "DRAFT"
        ? styles.statusDraft
        : styles.statusOverdue;

  return (
    <Document title={`Invoice ${model.invoiceNumber}`} author={model.seller.name} creator="InvoiceFlow">
      <Page style={styles.page}>
        <View style={styles.header}>
          <View style={styles.sellerBlock}>
            <Text style={styles.sectionTitle}>From</Text>
            <Text style={{ fontSize: 12, fontWeight: 700, color: "#111827" }}>{model.seller.name}</Text>
            {model.seller.addressLines.length > 0 && renderAddressLines(model.seller.addressLines)}
            {model.seller.vatNumber && (
              <Text style={styles.blockValue}>VAT: {model.seller.vatNumber}</Text>
            )}
            {model.seller.contactEmail && (
              <Text style={styles.blockValue}>{model.seller.contactEmail}</Text>
            )}
            {model.seller.phone && <Text style={styles.blockValue}>{model.seller.phone}</Text>}
          </View>
          <View>
            <Text style={styles.invoiceTitle}>INVOICE</Text>
            <Text style={styles.invoiceNumber}>{model.invoiceNumber}</Text>
          </View>
        </View>

        <View style={[styles.statusLabel, statusVariant]}>{model.status}</View>

        <View style={styles.block}>
          <View style={styles.sectionTitle}>Bill to</View>
          <Text style={{ fontSize: 11, fontWeight: 700, color: "#111827" }}>{model.client.name}</Text>
          {model.client.email && <Text style={styles.blockValue}>{model.client.email}</Text>}
          {model.client.addressLines.length > 0 && renderAddressLines(model.client.addressLines)}
          {model.client.vatNumber && <Text style={styles.blockValue}>VAT: {model.client.vatNumber}</Text>}
        </View>

        <View style={styles.block}>
          <View style={styles.blockRow}>
            <View>
              <Text style={styles.blockLabel}>Issue date</Text>
              <Text style={styles.blockValue}>{model.issueDate}</Text>
            </View>
            <View>
              <Text style={styles.blockLabel}>Due date</Text>
              <Text style={styles.blockValue}>{model.dueDate}</Text>
            </View>
            <View>
              <Text style={styles.blockLabel}>Currency</Text>
              <Text style={styles.blockValue}>{model.currency}</Text>
            </View>
          </View>
        </View>

        <View style={styles.table}>
          <View style={styles.tableHeader}>
            <Text style={[styles.tableHeaderCell, { flex: 1 }]}>Description</Text>
            <Text style={[styles.tableHeaderCell, styles.tableCellRight, { width: 40 }]}>Qty</Text>
            <Text style={[styles.tableHeaderCell, styles.tableCellRight, { width: 90 }]}>Unit price</Text>
            <Text style={[styles.tableHeaderCell, styles.tableCellRight, { width: 90 }]}>Amount</Text>
          </View>
          {model.lines.map((line) => (
            <View key={line.position} style={styles.tableRow}>
              <Text style={styles.tableCellDesc}>{line.description}</Text>
              <Text style={styles.tableCellRight}>{line.quantity}</Text>
              <Text style={styles.tableCellRight}>{line.unitPrice}</Text>
              <Text style={styles.tableCellRight}>{line.lineTotal}</Text>
            </View>
          ))}
        </View>

        <View style={styles.totalsBlock}>
          <View style={styles.totalsTable}>
            <View style={styles.totalsRow}>
              <Text style={styles.totalsRowLabel}>Subtotal</Text>
              <Text style={styles.totalsRowValue}>{model.subtotal}</Text>
            </View>
            <View style={styles.totalsRow}>
              <Text style={styles.totalsRowLabel}>{model.vatLabel}</Text>
              <Text style={styles.totalsRowValue}>{model.vat}</Text>
            </View>
            <View style={styles.totalsTotalRow}>
              <Text style={styles.totalsTotalLabel}>Total</Text>
              <Text style={styles.totalsTotalValue}>{model.total}</Text>
            </View>
          </View>
        </View>

        {model.notes && (
          <View style={styles.notes}>
            <Text style={styles.sectionTitle}>Notes</Text>
            <Text style={styles.blockValue}>{model.notes}</Text>
          </View>
        )}

        <View style={styles.footer}>
          <Text style={styles.footerLeft}>InvoiceFlow - {model.invoiceNumber}</Text>
          <Text style={styles.footerLeft}>Page 1</Text>
        </View>
      </Page>
    </Document>
  );
}
