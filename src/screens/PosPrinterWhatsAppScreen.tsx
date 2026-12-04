import React, { useEffect, useMemo, useState } from 'react';
import { Bluetooth, CheckCircle2, Edit3, MessageCircle, Printer, Save, Usb, Cable, Unplug } from 'lucide-react';
import {
  EmptyStateCard,
  FilterChipRow,
  ModalDialog,
  PrintableDocumentModal,
  ReShoesCard,
  SectionHeader,
  StatusBadge,
  getStatusToneAndLabel,
} from '../components/SharedComponents';
import { useReShoes } from '../store/ReShoesContext';
import {
  PRINTER_CONNECTION_LABELS,
  PrinterConnectionType,
  PrinterReceiptSettings,
  RECEIPT_FONT_SIZE_LABELS,
  ReceiptFontSize,
  WA_TEMPLATE_META,
  WhatsAppTemplate,
} from '../types/models';
import {
  buildPlainTextReceipt,
  buildWaMeUrl,
  formatDateTime,
  normalizePhoneNumber,
  renderWaTemplate,
} from '../utils/formatters';
import {
  connectThermalPrinter,
  disconnectThermalPrinter,
  getThermalPrinterStatus,
  printDocumentWithThermalSupport,
  subscribeThermalPrinterStatus,
  ThermalTransport,
} from '../services/thermalPrinter';

export const PosPrinterWhatsAppScreen: React.FC = () => {
  const {
    state,
    activeMember,
    isManager,
    savePrinterSettings,
    saveWhatsAppTemplate,
    approvePendingWhatsAppLog,
    showToast,
  } = useReShoes();

  const [tab, setTab] = useState<'PRINTER' | 'WA_TEMPLATES' | 'WA_LOGS'>('PRINTER');
  const [printerDraft, setPrinterDraft] = useState<PrinterReceiptSettings>(state.printerSettings);
  const [testPrintOpen, setTestPrintOpen] = useState(false);
  const [editingTpl, setEditingTpl] = useState<WhatsAppTemplate | null>(null);
  const [thermalStatus, setThermalStatus] = useState(() => getThermalPrinterStatus());
  const [connectingTransport, setConnectingTransport] = useState<ThermalTransport | null>(null);

  useEffect(() => {
    return subscribeThermalPrinterStatus(() => {
      setThermalStatus(getThermalPrinterStatus());
    });
  }, []);

  const [renderNow] = useState(() => Date.now());

  const sampleOrder = useMemo(() => {
    return (
      state.orders[0] ?? {
        id: 'sample_ord',
        orderNumber: 'ORD-0099',
        customerName: 'Budi Santoso',
        customerPhone: '081234567890',
        notes: 'Sample test print',
        status: 'OPEN' as const,
        totalShoes: 1,
        archived: false,
        deadlineMillis: renderNow + 172_800_000,
        createdAt: renderNow,
        updatedAt: renderNow,
        posSubtotalRp: 125_000,
        expressFeeRp: 0,
        deliveryFeeRp: 0,
        discountRp: 0,
        totalBillRp: 125_000,
        downPaymentRp: 125_000,
        amountPaidRp: 125_000,
        paymentStatus: 'PAID' as const,
        paymentMethod: 'QRIS',
        orderSource: 'POS_COUNTER' as const,
      }
    );
  }, [state.orders, renderNow]);

  const sampleShoes = useMemo(() => {
    const matched = state.shoes.filter((s) => s.orderId === sampleOrder.id);
    if (matched.length > 0) return matched;
    return [
      {
        id: 'sample_shoe',
        orderId: sampleOrder.id,
        orderNumber: sampleOrder.orderNumber,
        shoeCode: 'SH-0099-01',
        customerName: sampleOrder.customerName,
        brand: 'Nike',
        model: 'Air Force 1',
        color: 'Putih',
        material: 'Leather',
        serviceCode: 'REGLUE' as const,
        serviceName: 'Reglue Total',
        templateId: 'tpl_reglue',
        templateVersion: 1,
        qrPayload: 'RESHOES|ORD-0099|SH-0099-01',
        status: 'WAITING' as const,
        currentStageIndex: 0,
        totalStages: 3,
        archived: false,
        deadlineMillis: sampleOrder.deadlineMillis,
        createdAt: sampleOrder.createdAt,
        updatedAt: sampleOrder.updatedAt,
        serviceCatalogCode: 'REGLUE_TOTAL',
        financialCategory: 'REPAIR_STRUCTURAL' as const,
        posPriceRp: 125_000,
        directMaterialCostRp: 26_000,
      },
    ];
  }, [state.shoes, sampleOrder]);

  if (!isManager) {
    return (
      <EmptyStateCard
        icon={<Printer className="h-6 w-6" />}
        title="Akses Khusus Admin / Owner"
        subtitle="Konfigurasi printer thermal dan template WhatsApp hanya dikelola oleh Admin / Owner."
      />
    );
  }

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Printer Thermal & WhatsApp POS"
        subtitle="Pengaturan kwitansi 58mm/80mm, 10 template notifikasi WhatsApp, dan log pengiriman"
      />

      <FilterChipRow
        options={[
          { value: 'PRINTER' as const, label: 'Printer & Layout Kwitansi' },
          { value: 'WA_TEMPLATES' as const, label: 'Template WhatsApp', count: state.whatsappTemplates.length },
          { value: 'WA_LOGS' as const, label: 'Riwayat Pesan WA', count: state.whatsappLogs.length },
        ]}
        selected={tab}
        onSelect={setTab}
      />

      {tab === 'PRINTER' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <ReShoesCard className="space-y-4">
            <h3 className="text-sm font-extrabold">Pengaturan Printer & Konten Nota</h3>

            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block font-bold">Mode Cetak</label>
                <select
                  value={printerDraft.connectionType}
                  onChange={(e) =>
                    setPrinterDraft({ ...printerDraft, connectionType: e.target.value as PrinterConnectionType })
                  }
                  className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2"
                >
                  {(Object.keys(PRINTER_CONNECTION_LABELS) as PrinterConnectionType[]).map((ct) => (
                    <option key={ct} value={ct}>
                      {PRINTER_CONNECTION_LABELS[ct].label}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {PRINTER_CONNECTION_LABELS[printerDraft.connectionType].description}
                </p>
              </div>

              <div>
                <label className="mb-1 block font-bold">Lebar Kertas</label>
                <select
                  value={printerDraft.paperWidthMm}
                  onChange={(e) => setPrinterDraft({ ...printerDraft, paperWidthMm: Number(e.target.value) })}
                  className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2"
                >
                  <option value={58}>58 mm (Compact)</option>
                  <option value={80}>80 mm (Lebar)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-bold">Ukuran Huruf</label>
                <select
                  value={printerDraft.fontSize}
                  onChange={(e) => setPrinterDraft({ ...printerDraft, fontSize: e.target.value as ReceiptFontSize })}
                  className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2"
                >
                  {(Object.keys(RECEIPT_FONT_SIZE_LABELS) as ReceiptFontSize[]).map((fs) => (
                    <option key={fs} value={fs}>
                      {RECEIPT_FONT_SIZE_LABELS[fs]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-bold">Nama Usaha</label>
                <input
                  type="text"
                  value={printerDraft.businessName}
                  onChange={(e) => setPrinterDraft({ ...printerDraft, businessName: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold">Tagline</label>
                <input
                  type="text"
                  value={printerDraft.tagline}
                  onChange={(e) => setPrinterDraft({ ...printerDraft, tagline: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-bold">Alamat & Kontak Workshop</label>
                <input
                  type="text"
                  value={printerDraft.addressContact}
                  onChange={(e) => setPrinterDraft({ ...printerDraft, addressContact: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-bold">Catatan Kebijakan Nota</label>
                <textarea
                  rows={2}
                  value={printerDraft.policyNotes}
                  onChange={(e) => setPrinterDraft({ ...printerDraft, policyNotes: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] p-2.5"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-bold">Pesan Penutup</label>
                <textarea
                  rows={2}
                  value={printerDraft.closingMessage}
                  onChange={(e) => setPrinterDraft({ ...printerDraft, closingMessage: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] p-2.5"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-3 text-xs">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={printerDraft.showLogo}
                  onChange={(e) => setPrinterDraft({ ...printerDraft, showLogo: e.target.checked })}
                />
                Logo Nota
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={printerDraft.showCustomerPhone}
                  onChange={(e) => setPrinterDraft({ ...printerDraft, showCustomerPhone: e.target.checked })}
                />
                HP Pelanggan
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={printerDraft.showCashierName}
                  onChange={(e) => setPrinterDraft({ ...printerDraft, showCashierName: e.target.checked })}
                />
                Nama Kasir
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={printerDraft.showDeadlineEstimate}
                  onChange={(e) => setPrinterDraft({ ...printerDraft, showDeadlineEstimate: e.target.checked })}
                />
                Est. Selesai
              </label>
            </div>

            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold">Koneksi Perangkat Printer Thermal</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {thermalStatus.connected
                      ? `Terhubung ke ${thermalStatus.deviceName} (${thermalStatus.transport})`
                      : 'Belum dipasangkan — klik salah satu metode di bawah atau langsung tekan Cetak.'}
                  </div>
                </div>
                {thermalStatus.connected ? (
                  <button
                    type="button"
                    onClick={() => {
                      void disconnectThermalPrinter().then(() => {
                        showToast('Koneksi printer thermal diputuskan.', 'info');
                      });
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--error)]/40 bg-[var(--error-bg)] px-3 py-1.5 text-[11px] font-bold text-[var(--error)]"
                  >
                    <Unplug className="h-3.5 w-3.5" />
                    Putuskan
                  </button>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { mode: 'BLUETOOTH' as const, label: 'Bluetooth', icon: Bluetooth, supported: thermalStatus.capabilities.bluetooth },
                        { mode: 'USB' as const, label: 'USB', icon: Usb, supported: thermalStatus.capabilities.usb },
                        { mode: 'SERIAL' as const, label: 'Serial/COM', icon: Cable, supported: thermalStatus.capabilities.serial },
                      ]
                    ).map((opt) => {
                      const Icon = opt.icon;
                      return (
                        <button
                          key={opt.mode}
                          type="button"
                          disabled={connectingTransport !== null}
                          onClick={async () => {
                            setConnectingTransport(opt.mode);
                            const res = await connectThermalPrinter(opt.mode);
                            setConnectingTransport(null);
                            if (res.ok) {
                              const nextType: PrinterConnectionType =
                                opt.mode === 'USB'
                                  ? 'USB_ESCPOS'
                                  : opt.mode === 'SERIAL'
                                    ? 'SERIAL_ESCPOS'
                                    : 'BLUETOOTH_ESCPOS';
                              const updated = {
                                ...printerDraft,
                                connectionType: nextType,
                                printerDeviceLabel: res.deviceName || printerDraft.printerDeviceLabel,
                              };
                              setPrinterDraft(updated);
                              savePrinterSettings(updated);
                              showToast(`Printer thermal terhubung: ${res.deviceName}`, 'success');
                            } else if (res.error) {
                              showToast(res.error, 'warning');
                            }
                          }}
                          className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold ${
                            opt.supported
                              ? 'border-[var(--border-strong)] bg-[var(--surface-primary)] text-[var(--text-primary)] hover:border-[var(--primary)]'
                              : 'border-[var(--border-default)] text-[var(--text-muted)] opacity-75'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          {connectingTransport === opt.mode ? 'Menghubungkan...' : opt.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--divider-subtle)] pt-3">
              <button
                type="button"
                onClick={() =>
                  void printDocumentWithThermalSupport({
                    plainText: buildPlainTextReceipt(
                      sampleOrder,
                      sampleShoes,
                      printerDraft,
                      activeMember?.displayName ?? 'Admin'
                    ),
                    printerSettings: printerDraft,
                    forceDirectThermal: true,
                    onStatus: (msg, tone) => showToast(msg, tone),
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-secondary)] px-3.5 py-2 text-xs font-bold"
              >
                <Bluetooth className="h-4 w-4 text-[var(--info)]" />
                Cetak Langsung Thermal
              </button>
              <button
                type="button"
                onClick={() => setTestPrintOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-default)] px-3.5 py-2 text-xs font-bold"
              >
                <Printer className="h-4 w-4" />
                Preview &amp; Test Print
              </button>
              <button
                type="button"
                onClick={() => savePrinterSettings(printerDraft)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--primary)] px-4 py-2 text-xs font-bold text-[var(--text-inverted)]"
              >
                <Save className="h-4 w-4" />
                Simpan Pengaturan
              </button>
            </div>
          </ReShoesCard>

          <ReShoesCard className="flex flex-col items-center justify-center bg-[var(--surface-secondary)]">
            <div className="mb-2 text-xs font-bold text-[var(--text-muted)]">
              Live Preview Kertas Thermal ({printerDraft.paperWidthMm}mm)
            </div>
            <div
              className={`w-full rounded-xl border border-slate-300 bg-white p-4 font-mono text-slate-900 shadow-sm ${
                printerDraft.paperWidthMm >= 80 ? 'max-w-[380px]' : 'max-w-[290px]'
              } ${
                printerDraft.fontSize === 'SMALL'
                  ? 'text-[10px]'
                  : printerDraft.fontSize === 'LARGE'
                    ? 'text-xs'
                    : 'text-[11px]'
              }`}
            >
              {printerDraft.showLogo && (
                <div className="mb-2 flex justify-center">
                  <img src="/images/reshoes-receipt-silhouette.png" alt="Logo" className="h-10 object-contain" />
                </div>
              )}
              <pre className="whitespace-pre-wrap break-words leading-relaxed">
                {buildPlainTextReceipt(
                  sampleOrder,
                  sampleShoes,
                  printerDraft,
                  activeMember?.displayName ?? 'Admin'
                )}
              </pre>
            </div>
          </ReShoesCard>
        </div>
      )}

      {tab === 'WA_TEMPLATES' && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {state.whatsappTemplates.map((tpl) => {
            const meta = WA_TEMPLATE_META[tpl.templateKey];
            return (
              <ReShoesCard key={tpl.templateKey} className="flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold">{meta.label}</span>
                    <StatusBadge label={meta.category} tone={meta.category === 'POS' ? 'gold' : 'info'} />
                  </div>
                  <pre className="mt-2 max-h-36 overflow-y-auto whitespace-pre-wrap rounded-xl bg-[var(--surface-secondary)] p-3 font-sans text-[11px] text-[var(--text-secondary)]">
                    {tpl.body}
                  </pre>
                </div>
                <div className="flex items-center justify-between border-t border-[var(--divider-subtle)] pt-2.5 text-xs">
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {tpl.active ? 'Template Aktif' : 'Nonaktif'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditingTpl({ ...tpl })}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-default)] px-3 py-1.5 font-semibold hover:bg-[var(--surface-secondary)]"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit Template
                  </button>
                </div>
              </ReShoesCard>
            );
          })}
        </div>
      )}

      {tab === 'WA_LOGS' && (
        state.whatsappLogs.length === 0 ? (
          <EmptyStateCard
            icon={<MessageCircle className="h-6 w-6" />}
            title="Belum Ada Riwayat Pesan WhatsApp"
            subtitle="Setiap kwitansi POS atau update tahap pengerjaan yang dikirim ke pelanggan akan tercatat di sini."
          />
        ) : (
          <div className="space-y-3">
            {state.whatsappLogs.map((log) => {
              const badge = getStatusToneAndLabel(log.status);
              const norm = normalizePhoneNumber(log.recipientPhone);
              return (
                <ReShoesCard key={log.id} className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-num text-xs font-extrabold">{log.orderNumber}</span>
                      <StatusBadge label={WA_TEMPLATE_META[log.templateKey]?.label ?? log.templateKey} tone="info" />
                      <StatusBadge label={badge.label} tone={badge.tone} />
                    </div>
                    <span className="text-[11px] text-[var(--text-muted)]">{formatDateTime(log.createdAt)}</span>
                  </div>
                  <div className="text-xs text-[var(--text-secondary)]">
                    Tujuan: <span className="font-mono-num font-semibold">{log.recipientPhone}</span> • Oleh {log.sentByName}
                  </div>
                  <pre className="whitespace-pre-wrap rounded-xl bg-[var(--surface-secondary)] p-2.5 font-sans text-[11px] text-[var(--text-secondary)]">
                    {log.messageBody}
                  </pre>
                  <div className="flex justify-end gap-2">
                    {log.status === 'PENDING_APPROVAL' && (
                      <button
                        type="button"
                        onClick={() => approvePendingWhatsAppLog(log.id)}
                        className="inline-flex items-center gap-1 rounded-xl bg-[var(--primary)] px-3 py-1.5 text-xs font-bold text-[var(--text-inverted)]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Setujui
                      </button>
                    )}
                    {norm && (
                      <a
                        href={buildWaMeUrl(norm, log.messageBody)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-xl bg-[#167942] px-3 py-1.5 text-xs font-bold text-white"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        Kirim Ulang WA
                      </a>
                    )}
                  </div>
                </ReShoesCard>
              );
            })}
          </div>
        )
      )}

      {/* Edit Template Modal */}
      <ModalDialog
        open={Boolean(editingTpl)}
        onClose={() => setEditingTpl(null)}
        title={`Edit Template WA • ${editingTpl ? WA_TEMPLATE_META[editingTpl.templateKey].label : ''}`}
        maxWidthClass="max-w-2xl"
      >
        {editingTpl && (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl bg-[var(--surface-secondary)] p-2.5 text-[11px] text-[var(--text-secondary)]">
              Placeholder tersedia:{' '}
              <span className="font-mono-num">
                {'{{nama_pelanggan}} {{nomor_order}} {{tanggal_order}} {{total_transaksi}} {{status_pembayaran}} {{daftar_layanan}} {{nama_sepatu}} {{nama_layanan}} {{nama_tahap}}'}
              </span>
            </div>
            <textarea
              rows={9}
              value={editingTpl.body}
              onChange={(e) => setEditingTpl({ ...editingTpl, body: e.target.value })}
              className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] p-3 outline-none focus:border-[var(--primary)]"
            />
            <div>
              <div className="mb-1 font-bold text-[var(--text-muted)]">Preview Hasil Render:</div>
              <pre className="whitespace-pre-wrap rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] p-3 font-sans text-[11px]">
                {renderWaTemplate(editingTpl.body, {
                  nama_pelanggan: 'Budi Santoso',
                  nomor_order: 'ORD-0099',
                  tanggal_order: formatDateTime(renderNow),
                  total_transaksi: 'Rp125.000',
                  status_pembayaran: 'Lunas',
                  daftar_layanan: '• SH-0099-01 (Nike AF1) - Reglue Total: Rp125.000',
                  nama_sepatu: 'SH-0099-01 (Nike AF1)',
                  nama_layanan: 'Reglue Total',
                  nama_tahap: 'Bonding',
                })}
              </pre>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingTpl(null)}
                className="rounded-xl border border-[var(--border-default)] px-4 py-2 font-semibold"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!editingTpl.body.trim()) {
                    showToast('Isi template tidak boleh kosong.', 'warning');
                    return;
                  }
                  saveWhatsAppTemplate(editingTpl);
                  setEditingTpl(null);
                }}
                className="rounded-xl bg-[var(--primary)] px-4 py-2 font-bold text-[var(--text-inverted)]"
              >
                Simpan Template
              </button>
            </div>
          </div>
        )}
      </ModalDialog>

      <PrintableDocumentModal
        open={testPrintOpen}
        onClose={() => setTestPrintOpen(false)}
        title="Test Cetak Nota Thermal"
        plainText={buildPlainTextReceipt(
          sampleOrder,
          sampleShoes,
          printerDraft,
          activeMember?.displayName ?? 'Admin'
        )}
        printerSettings={printerDraft}
        onPrintStatus={(msg, tone) => showToast(msg, tone)}
      >
        <div className="mx-auto max-w-[320px] rounded-xl border border-slate-300 bg-white p-4 font-mono text-[11px] text-slate-900">
          <pre className="whitespace-pre-wrap break-words leading-relaxed">
            {buildPlainTextReceipt(
              sampleOrder,
              sampleShoes,
              printerDraft,
              activeMember?.displayName ?? 'Admin'
            )}
          </pre>
        </div>
      </PrintableDocumentModal>
    </div>
  );
};
