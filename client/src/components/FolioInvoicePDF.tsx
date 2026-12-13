import React from 'react';
import { Document, Font, Page, StyleSheet, Text, View, pdf } from '@react-pdf/renderer';
import dejavuSansRegular from '../assets/fonts/DejaVuSans.ttf';
import dejavuSansBold from '../assets/fonts/DejaVuSans-Bold.ttf';
import dejavuSerifBold from '../assets/fonts/DejaVuSerif-Bold.ttf';
import { formatFolioCategoryLabel, formatIdProofLabel, formatINR, formatShortDate } from '../lib/format';
import type { Folio, FolioItemCategory, Reservation } from '../types/pms';

// Register bundled Unicode fonts with full Indian Rupee (₹) glyph coverage
Font.register({
  family: 'CholaSans',
  fonts: [
    { src: dejavuSansRegular, fontWeight: 400 },
    { src: dejavuSansBold, fontWeight: 700 },
  ],
});

Font.register({
  family: 'CholaSerif',
  fonts: [{ src: dejavuSerifBold, fontWeight: 700 }],
});

const HOTEL_NAME = 'Chola Grand Residency — Chennai';
const HOTEL_ADDRESS_LINE_1 = 'No. 42, Anna Salai (Mount Road), Guindy';
const HOTEL_ADDRESS_LINE_2 = 'Chennai, Tamil Nadu 600032 · Phone: +91 44 2250 4800';
const HOTEL_GSTIN = '33AABCC1234D1Z5';
const HOTEL_SAC_CODE = '996311';
const HOTEL_STATE = 'Tamil Nadu (State Code: 33)';

const styles = StyleSheet.create({
  page: {
    fontFamily: 'CholaSans',
    fontSize: 9,
    color: '#0f172a',
    backgroundColor: '#ffffff',
    paddingTop: 34,
    paddingBottom: 38,
    paddingHorizontal: 36,
    lineHeight: 1.4,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingBottom: 14,
    borderBottomWidth: 2,
    borderBottomColor: '#b45309',
  },
  brandBlock: {
    width: '62%',
  },
  hotelName: {
    fontFamily: 'CholaSerif',
    fontSize: 16,
    fontWeight: 700,
    color: '#0f172a',
    marginBottom: 4,
  },
  hotelMeta: {
    fontSize: 8,
    color: '#475569',
    marginBottom: 2,
  },
  hotelTaxLine: {
    fontSize: 8,
    fontWeight: 700,
    color: '#1e293b',
    marginTop: 4,
  },
  invoiceMetaBlock: {
    width: '35%',
    alignItems: 'flex-end',
  },
  invoiceTitle: {
    fontSize: 13,
    fontWeight: 700,
    color: '#b45309',
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  folioTypeTag: {
    fontSize: 7.5,
    fontWeight: 700,
    color: '#1e293b',
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 3,
    marginBottom: 6,
  },
  metaLine: {
    fontSize: 8,
    color: '#475569',
    marginBottom: 2,
    textAlign: 'right',
  },
  metaBold: {
    fontWeight: 700,
    color: '#0f172a',
  },
  infoGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 14,
    marginBottom: 16,
    gap: 16,
  },
  infoCard: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 4,
    padding: 10,
    backgroundColor: '#f8fafc',
  },
  infoCardTitle: {
    fontSize: 7.5,
    fontWeight: 700,
    color: '#64748b',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 5,
  },
  infoPrimary: {
    fontSize: 10,
    fontWeight: 700,
    color: '#0f172a',
    marginBottom: 3,
  },
  infoLine: {
    fontSize: 8,
    color: '#334155',
    marginBottom: 2,
  },
  tableContainer: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 4,
    overflow: 'hidden',
    marginBottom: 16,
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#0f172a',
    color: '#ffffff',
    paddingVertical: 7,
    paddingHorizontal: 8,
    fontSize: 8,
    fontWeight: 700,
  },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: 6.5,
    paddingHorizontal: 8,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    fontSize: 8.2,
  },
  tableRowAlt: {
    backgroundColor: '#f8fafc',
  },
  tableRowPayment: {
    backgroundColor: '#ecfdf5',
  },
  colIndex: { width: '6%' },
  colDate: { width: '14%' },
  colDesc: { width: '38%' },
  colCat: { width: '16%' },
  colSac: { width: '10%', textAlign: 'center' },
  colAmt: { width: '16%', textAlign: 'right' },
  paymentText: {
    color: '#047857',
    fontWeight: 700,
  },
  emptyRow: {
    paddingVertical: 14,
    textAlign: 'center',
    color: '#64748b',
    fontSize: 8.5,
  },
  bottomGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 16,
  },
  notesBox: {
    width: '50%',
    padding: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 4,
    backgroundColor: '#ffffff',
  },
  notesTitle: {
    fontSize: 8,
    fontWeight: 700,
    color: '#0f172a',
    marginBottom: 4,
  },
  notesText: {
    fontSize: 7.5,
    color: '#475569',
    marginBottom: 3,
    lineHeight: 1.45,
  },
  paidBadge: {
    marginTop: 8,
    alignSelf: 'flex-start',
    borderWidth: 1.5,
    borderColor: '#059669',
    backgroundColor: '#ecfdf5',
    borderRadius: 4,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  paidBadgeText: {
    fontSize: 10,
    fontWeight: 700,
    color: '#047857',
    letterSpacing: 0.5,
  },
  summaryBox: {
    width: '46%',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 4,
    padding: 10,
    backgroundColor: '#f8fafc',
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 3,
    fontSize: 8.5,
  },
  summaryLabel: {
    color: '#475569',
  },
  summaryValue: {
    fontWeight: 700,
    color: '#0f172a',
  },
  summaryDivider: {
    borderTopWidth: 1,
    borderTopColor: '#cbd5e1',
    marginVertical: 5,
  },
  balanceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 4,
  },
  balanceLabel: {
    fontSize: 9.5,
    fontWeight: 700,
    color: '#0f172a',
  },
  balanceValueDue: {
    fontSize: 11,
    fontWeight: 700,
    color: '#b91c1c',
  },
  balanceValuePaid: {
    fontSize: 11,
    fontWeight: 700,
    color: '#047857',
  },
  footer: {
    position: 'absolute',
    bottom: 20,
    left: 36,
    right: 36,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    paddingTop: 6,
    flexDirection: 'row',
    justifyContent: 'space-between',
    fontSize: 7,
    color: '#64748b',
  },
});

function sacForCategory(category: FolioItemCategory): string {
  switch (category) {
    case 'ROOM_CHARGE':
    case 'CGST':
    case 'SGST':
      return HOTEL_SAC_CODE;
    case 'SOUTH_INDIAN_DINING':
    case 'MINIBAR':
      return '996331';
    case 'PAYMENT':
      return '—';
  }
}

export interface FolioInvoicePDFProps {
  reservation: Reservation;
  folio: Folio;
}

export function FolioInvoicePDF({ reservation, folio }: FolioInvoicePDFProps) {
  const isCorporate = folio.folioType === 'CORPORATE_MASTER';
  const folioLabel = isCorporate ? 'CORPORATE MASTER FOLIO' : 'PRIMARY GUEST FOLIO';
  const invoiceNumber = `CGR/${new Date().getFullYear()}/${folio.id.replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase()}`;
  const issuedDate = formatShortDate(new Date().toISOString());

  let roomCharges = 0;
  let incidentalCharges = 0;
  let cgstTotal = 0;
  let sgstTotal = 0;
  let paymentsReceived = 0;

  for (const item of folio.items) {
    const val = Number.parseFloat(item.amount || '0');
    if (item.category === 'ROOM_CHARGE') {
      roomCharges += val;
    } else if (item.category === 'SOUTH_INDIAN_DINING' || item.category === 'MINIBAR') {
      incidentalCharges += val;
    } else if (item.category === 'CGST') {
      cgstTotal += val;
    } else if (item.category === 'SGST') {
      sgstTotal += val;
    } else if (item.category === 'PAYMENT') {
      paymentsReceived += Math.abs(val);
    }
  }

  const taxableSubtotal = roomCharges + incidentalCharges;
  const grossTotal = taxableSubtotal + cgstTotal + sgstTotal;
  const balanceDue = Number.parseFloat(folio.balance || '0');
  const isSettled = balanceDue <= 0.005;

  return (
    <Document
      title={`${HOTEL_NAME} - GST Tax Invoice ${invoiceNumber}`}
      author={HOTEL_NAME}
      subject={`Indian GST Tax Invoice for Room ${reservation.room.roomNumber}`}
    >
      <Page size="A4" style={styles.page}>
        {/* Header */}
        <View style={styles.headerRow}>
          <View style={styles.brandBlock}>
            <Text style={styles.hotelName}>{HOTEL_NAME}</Text>
            <Text style={styles.hotelMeta}>{HOTEL_ADDRESS_LINE_1}</Text>
            <Text style={styles.hotelMeta}>{HOTEL_ADDRESS_LINE_2}</Text>
            <Text style={styles.hotelTaxLine}>
              GSTIN: {HOTEL_GSTIN}  |  SAC: {HOTEL_SAC_CODE}  |  {HOTEL_STATE}
            </Text>
          </View>

          <View style={styles.invoiceMetaBlock}>
            <Text style={styles.invoiceTitle}>TAX INVOICE</Text>
            <Text style={styles.folioTypeTag}>{folioLabel}</Text>
            <Text style={styles.metaLine}>
              Invoice No: <Text style={styles.metaBold}>{invoiceNumber}</Text>
            </Text>
            <Text style={styles.metaLine}>
              Issue Date: <Text style={styles.metaBold}>{issuedDate}</Text>
            </Text>
            <Text style={styles.metaLine}>
              Place of Supply: <Text style={styles.metaBold}>Chennai, TN (33)</Text>
            </Text>
          </View>
        </View>

        {/* Guest & Stay Particulars */}
        <View style={styles.infoGrid}>
          <View style={styles.infoCard}>
            <Text style={styles.infoCardTitle}>Billed To ({isCorporate ? 'Corporate Account' : 'Guest'})</Text>
            {isCorporate && reservation.guest.companyName ? (
              <>
                <Text style={styles.infoPrimary}>{reservation.guest.companyName}</Text>
                <Text style={styles.infoLine}>Attn: {reservation.guest.fullName}</Text>
              </>
            ) : (
              <>
                <Text style={styles.infoPrimary}>{reservation.guest.fullName}</Text>
                {reservation.guest.companyName && (
                  <Text style={styles.infoLine}>Company: {reservation.guest.companyName}</Text>
                )}
              </>
            )}
            <Text style={styles.infoLine}>
              Guest GSTIN: {reservation.guest.gstin || 'Unregistered / B2C Consumer'}
            </Text>
            <Text style={styles.infoLine}>
              KYC: {formatIdProofLabel(reservation.guest.idProofType)} — {reservation.guest.idNumber}
            </Text>
            <Text style={styles.infoLine}>
              Contact: {reservation.guest.phone} · {reservation.guest.email}
            </Text>
          </View>

          <View style={styles.infoCard}>
            <Text style={styles.infoCardTitle}>Reservation &amp; Room Details</Text>
            <Text style={styles.infoPrimary}>
              Room {reservation.room.roomNumber} · {reservation.room.roomType.name}
            </Text>
            <Text style={styles.infoLine}>
              Check-In: {formatShortDate(reservation.checkIn)}  |  Check-Out:{' '}
              {formatShortDate(reservation.checkOut)}
            </Text>
            <Text style={styles.infoLine}>
              Duration: {reservation.nightlyBreakdown.length} Night(s) · Floor {reservation.room.floor}
            </Text>
            <Text style={styles.infoLine}>
              Booking Ref: {reservation.id.toUpperCase()} · SAC {HOTEL_SAC_CODE}
            </Text>
            <Text style={styles.infoLine}>Currency: Indian Rupees (INR / ₹)</Text>
          </View>
        </View>

        {/* Itemized Folio Ledger */}
        <View style={styles.tableContainer}>
          <View style={styles.tableHeader}>
            <Text style={styles.colIndex}>#</Text>
            <Text style={styles.colDate}>Date</Text>
            <Text style={styles.colDesc}>Particulars / Description</Text>
            <Text style={styles.colCat}>Category</Text>
            <Text style={styles.colSac}>SAC</Text>
            <Text style={styles.colAmt}>Amount (₹)</Text>
          </View>

          {folio.items.length === 0 ? (
            <Text style={styles.emptyRow}>No charges or payments posted to this folio.</Text>
          ) : (
            folio.items.map((item, idx) => {
              const isPayment = item.category === 'PAYMENT';
              return (
                <View
                  key={item.id}
                  style={[
                    styles.tableRow,
                    isPayment ? styles.tableRowPayment : idx % 2 === 1 ? styles.tableRowAlt : {},
                  ]}
                >
                  <Text style={styles.colIndex}>{idx + 1}</Text>
                  <Text style={styles.colDate}>{formatShortDate(item.postedAt)}</Text>
                  <Text style={styles.colDesc}>{item.description}</Text>
                  <Text style={styles.colCat}>{formatFolioCategoryLabel(item.category)}</Text>
                  <Text style={styles.colSac}>{sacForCategory(item.category)}</Text>
                  <Text style={[styles.colAmt, isPayment ? styles.paymentText : {}]}>
                    {formatINR(item.amount)}
                  </Text>
                </View>
              );
            })
          )}
        </View>

        {/* Tax Breakdown & Settlement Summary */}
        <View style={styles.bottomGrid}>
          <View style={styles.notesBox}>
            <Text style={styles.notesTitle}>Indian Hotel GST &amp; Settlement Notes</Text>
            <Text style={styles.notesText}>
              • Accommodation Services (SAC {HOTEL_SAC_CODE}): 5% GST (2.5% CGST + 2.5% SGST) for
              nightly room tariffs ≤ ₹7,500; 18% GST (9% CGST + 9% SGST) for tariffs above ₹7,500.
            </Text>
            <Text style={styles.notesText}>
              • Intra-state supply within Tamil Nadu (Code 33) — CGST &amp; SGST charged equally.
            </Text>
            <Text style={styles.notesText}>
              • All disputes are subject to Chennai, Tamil Nadu jurisdiction only.
            </Text>

            {isSettled && (
              <View style={styles.paidBadge}>
                <Text style={styles.paidBadgeText}>₹0.00 PAID · FOLIO SETTLED</Text>
              </View>
            )}
          </View>

          <View style={styles.summaryBox}>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Room Tariff Subtotal</Text>
              <Text style={styles.summaryValue}>{formatINR(roomCharges)}</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Dining &amp; Minibar Incidentals</Text>
              <Text style={styles.summaryValue}>{formatINR(incidentalCharges)}</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>CGST (Central GST)</Text>
              <Text style={styles.summaryValue}>{formatINR(cgstTotal)}</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>SGST (Tamil Nadu State GST)</Text>
              <Text style={styles.summaryValue}>{formatINR(sgstTotal)}</Text>
            </View>

            <View style={styles.summaryDivider} />

            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Gross Invoice Total</Text>
              <Text style={styles.summaryValue}>{formatINR(grossTotal)}</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Payments Received</Text>
              <Text style={[styles.summaryValue, { color: '#047857' }]}>
                {paymentsReceived > 0 ? `-${formatINR(paymentsReceived)}` : formatINR(0)}
              </Text>
            </View>

            <View style={styles.summaryDivider} />

            <View style={styles.balanceRow}>
              <Text style={styles.balanceLabel}>Final Balance Due</Text>
              <Text style={isSettled ? styles.balanceValuePaid : styles.balanceValueDue}>
                {isSettled ? '₹0.00 PAID' : formatINR(balanceDue)}
              </Text>
            </View>
          </View>
        </View>

        {/* Footer */}
        <View style={styles.footer} fixed>
          <Text>
            {HOTEL_NAME} · GSTIN {HOTEL_GSTIN} · SAC {HOTEL_SAC_CODE}
          </Text>
          <Text>Computer-Generated Indian GST Tax Invoice · Thank you for staying with us</Text>
        </View>
      </Page>
    </Document>
  );
}

export async function downloadFolioInvoicePdf(
  reservation: Reservation,
  folio: Folio
): Promise<void> {
  const blob = await pdf(<FolioInvoicePDF reservation={reservation} folio={folio} />).toBlob();
  const url = URL.createObjectURL(blob);
  const folioSlug = folio.folioType === 'CORPORATE_MASTER' ? 'CorporateMaster' : 'PrimaryGuest';
  const safeRoom = reservation.room.roomNumber.replace(/[^a-zA-Z0-9]/g, '');
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `CholaGrand_GST_Invoice_Room${safeRoom}_${folioSlug}.pdf`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
