import React, { useMemo, useState } from 'react';
import {
  Building2,
  Camera,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit3,
  MessageCircle,
  Package,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Search,
  ShoppingBag,
  Trash2,
  UserSquare2,
} from 'lucide-react';
import {
  EmptyStateCard,
  FilterChipRow,
  FullScreenPhotoModal,
  LiveDeadlineBadge,
  ModalDialog,
  PrintableDocumentModal,
  ReShoesCard,
  SectionHeader,
  ShoeQrCodeModal,
  StatusBadge,
  TransitionFlagDot,
  getStatusToneAndLabel,
} from '../components/SharedComponents';
import { defaultCatalogForServiceCode } from '../data/masterData';
import { useReShoes } from '../store/ReShoesContext';
import {
  FINANCIAL_CATEGORY_LABELS,
  MasterServiceItem,
  NewShoeInput,
  ORDER_ENTITY_TYPE_LABELS,
  ORDER_PAYMENT_STATUS_LABELS,
  ORDER_SOURCE_LABELS,
  Order,
  OrderEntityType,
  OrderPhotoDocType,
  OrderSource,
  OrderStatus,
  PAIR_INVENTORY_USAGE_LABELS,
  PAYMENT_TX_TYPE_LABELS,
  PairInventoryUsageStatus,
  Partner,
  SERVICE_CODE_LABELS,
  ServiceCode,
  Shoe,
} from '../types/models';
import {
  buildPlainTextReceipt,
  buildReceiptWhatsAppMessage,
  buildWaMeUrl,
  compressImageFileToDataUrl,
  formatDate,
  formatDateTime,
  formatDateTimeInput,
  formatRupiah,
  normalizePhoneNumber,
  parseDateTimeInput,
  resolveInventoryItemIdForShoe,
} from '../utils/formatters';

interface DraftPhoto {
  id: string;
  dataUrl: string;
  sizeBytes: number;
  docType: OrderPhotoDocType;
  caption: string;
  targetShoeIndex: number;
}

function resolveCatalogPriceForPartner(
  item: MasterServiceItem,
  entityType: OrderEntityType,
  partner?: Partner | null
): number {
  if (entityType !== 'PARTNER' || !partner) return item.defaultPosPriceRp;
  const exactRule = partner.pricingRules.find(
    (r) => r.catalogCode && r.catalogCode === item.catalogCode
  );
  return exactRule ? exactRule.partnerPriceRp : item.defaultPosPriceRp;
}

export const OrdersScreen: React.FC = () => {
  const {
    state,
    activeMember,
    isManager,
    createOrderWithShoes,
    recordOrderPosPayment,
    reverseOrderPayment,
    updateShoeFinancials,
    updateShoeDeadline,
    addPairInventoryUsage,
    updatePairInventoryUsageStatus,
    addPhotosToOrder,
    deleteOrder,
    recordWhatsAppLog,
    showToast,
  } = useReShoes();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | OrderStatus>('ALL');
  const [entityFilter, setEntityFilter] = useState<'ALL' | OrderEntityType>('ALL');
  const [createOpen, setCreateOpen] = useState(false);

  // Create order form state
  const [entityType, setEntityType] = useState<OrderEntityType>('CUSTOMER');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [selectedPartnerId, setSelectedPartnerId] = useState<string>('');
  const [partnerOrderNumber, setPartnerOrderNumber] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [deadlineHours, setDeadlineHours] = useState(48);
  const [draftBaseTimestamp] = useState(() => Date.now());
  const [expressFeeRp, setExpressFeeRp] = useState(0);
  const [deliveryFeeRp, setDeliveryFeeRp] = useState(0);
  const [discountRp, setDiscountRp] = useState(0);
  const [amountPaidRp, setAmountPaidRp] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState('QRIS');
  const [orderSource, setOrderSource] = useState<OrderSource>('POS_COUNTER');
  const [draftShoes, setDraftShoes] = useState<NewShoeInput[]>(() => {
    const def = defaultCatalogForServiceCode('DEEP_CLEAN');
    return [
      {
        brand: '',
        model: '',
        color: '',
        material: '',
        serviceCode: def.workshopServiceCode,
        initialConditionNotes: '',
        serviceCatalogCode: def.catalogCode,
        catalogDisplayName: def.displayName,
        financialCategory: def.financialCategory,
        posPriceRp: def.defaultPosPriceRp,
        directMaterialCostRp: def.defaultDirectMaterialCostRp,
        linkedInventoryItemId: def.linkedInventoryItemId ?? null,
        inventoryUsageQty: def.inventoryUsageQty,
        deadlineMillis: Date.now() + 48 * 3_600_000,
      },
    ];
  });
  const [draftPhotos, setDraftPhotos] = useState<DraftPhoto[]>([]);

  // Detail & Action Modals
  const [paymentModalOrder, setPaymentModalOrder] = useState<Order | null>(null);
  const [paymentAmountInput, setPaymentAmountInput] = useState('');
  const [paymentMethodInput, setPaymentMethodInput] = useState('QRIS');
  const [paymentNotesInput, setPaymentNotesInput] = useState('');
  const [reverseTxId, setReverseTxId] = useState<string | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reverseMode, setReverseMode] = useState<'REVERSAL' | 'REFUND'>('REVERSAL');

  const [editShoeTarget, setEditShoeTarget] = useState<Shoe | null>(null);
  const [editShoePrice, setEditShoePrice] = useState('');
  const [editShoeCost, setEditShoeCost] = useState('');

  const [deadlineTargetShoe, setDeadlineTargetShoe] = useState<Shoe | null>(null);
  const [deadlineInputVal, setDeadlineInputVal] = useState('');
  const [deadlineReason, setDeadlineReason] = useState('');

  const [usageTargetShoe, setUsageTargetShoe] = useState<Shoe | null>(null);
  const [usageItemId, setUsageItemId] = useState('');
  const [usageQty, setUsageQty] = useState(1);
  const [usageStatus, setUsageStatus] = useState<PairInventoryUsageStatus>('CONSUMED');
  const [usageNotes, setUsageNotes] = useState('');

  const [qrShoe, setQrShoe] = useState<Shoe | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
  const [receiptShoesOverride, setReceiptShoesOverride] = useState<Shoe[] | null>(null);
  const [waDraftBody, setWaDraftBody] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Order | null>(null);
  const [lightbox, setLightbox] = useState<{ url: string; caption?: string } | null>(null);

  const selectedPartner = useMemo(
    () => state.partners.find((p) => p.id === selectedPartnerId) ?? null,
    [state.partners, selectedPartnerId]
  );

  const visibleOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.orders.filter((o) => {
      if (o.archived) return false;
      if (statusFilter !== 'ALL' && o.status !== statusFilter) return false;
      if (entityFilter !== 'ALL' && (o.entityType ?? 'CUSTOMER') !== entityFilter) return false;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        (o.partnerName ?? '').toLowerCase().includes(q) ||
        (o.partnerOrderNumber ?? '').toLowerCase().includes(q) ||
        (o.customerPhone ?? '').toLowerCase().includes(q)
      );
    });
  }, [state.orders, search, statusFilter, entityFilter]);

  const subtotalDraft = draftShoes.reduce((a, s) => a + Math.max(0, s.posPriceRp), 0);
  const totalBillDraft = Math.max(0, subtotalDraft + expressFeeRp + deliveryFeeRp - discountRp);

  const applyPartnerPricingToDraftShoes = (nextEntity: OrderEntityType, partner: Partner | null) => {
    setDraftShoes((prev) =>
      prev.map((s) => {
        const cat = state.catalogItems.find((c) => c.catalogCode === s.serviceCatalogCode);
        if (!cat) return s;
        return {
          ...s,
          posPriceRp: resolveCatalogPriceForPartner(cat, nextEntity, partner),
        };
      })
    );
  };

  const resetCreateForm = () => {
    const def = defaultCatalogForServiceCode('DEEP_CLEAN');
    setEntityType('CUSTOMER');
    setSelectedCustomerId('');
    setSelectedPartnerId('');
    setPartnerOrderNumber('');
    setCustomerName('');
    setCustomerPhone('');
    setOrderNotes('');
    setDeadlineHours(48);
    setExpressFeeRp(0);
    setDeliveryFeeRp(0);
    setDiscountRp(0);
    setAmountPaidRp(0);
    setPaymentMethod('QRIS');
    setOrderSource('POS_COUNTER');
    setDraftShoes([
      {
        brand: '',
        model: '',
        color: '',
        material: '',
        serviceCode: def.workshopServiceCode,
        initialConditionNotes: '',
        serviceCatalogCode: def.catalogCode,
        catalogDisplayName: def.displayName,
        financialCategory: def.financialCategory,
        posPriceRp: def.defaultPosPriceRp,
        directMaterialCostRp: def.defaultDirectMaterialCostRp,
        linkedInventoryItemId: def.linkedInventoryItemId ?? null,
        inventoryUsageQty: def.inventoryUsageQty,
        deadlineMillis: Date.now() + 48 * 3_600_000,
      },
    ]);
    setDraftPhotos([]);
  };

  const addDraftShoe = () => {
    const def = defaultCatalogForServiceCode('REGLUE');
    const resolvedPrice = resolveCatalogPriceForPartner(def, entityType, selectedPartner);
    setDraftShoes((prev) => [
      ...prev,
      {
        brand: '',
        model: '',
        color: '',
        material: '',
        serviceCode: def.workshopServiceCode,
        initialConditionNotes: '',
        serviceCatalogCode: def.catalogCode,
        catalogDisplayName: def.displayName,
        financialCategory: def.financialCategory,
        posPriceRp: resolvedPrice,
        directMaterialCostRp: def.defaultDirectMaterialCostRp,
        linkedInventoryItemId: def.linkedInventoryItemId ?? null,
        inventoryUsageQty: def.inventoryUsageQty,
        deadlineMillis: Date.now() + deadlineHours * 3_600_000,
      },
    ]);
  };

  const selectCatalogForShoe = (idx: number, catalogCode: string) => {
    const item = state.catalogItems.find((c) => c.catalogCode === catalogCode);
    if (!item) return;
    const resolvedPrice = resolveCatalogPriceForPartner(item, entityType, selectedPartner);
    setDraftShoes((prev) =>
      prev.map((s, i) =>
        i === idx
          ? {
              ...s,
              serviceCatalogCode: item.catalogCode,
              catalogDisplayName: item.displayName,
              serviceCode: item.workshopServiceCode,
              financialCategory: item.financialCategory,
              posPriceRp: resolvedPrice,
              directMaterialCostRp: item.defaultDirectMaterialCostRp,
              linkedInventoryItemId: item.linkedInventoryItemId ?? null,
              inventoryUsageQty: item.inventoryUsageQty || (item.linkedInventoryItemId ? 1 : 0),
            }
          : s
      )
    );
  };

  const handleDraftPhotoUpload = async (file: File, shoeIndex: number) => {
    try {
      const { dataUrl, sizeBytes } = await compressImageFileToDataUrl(file);
      setDraftPhotos((prev) => [
        ...prev,
        {
          id: `${Date.now()}_${Math.random()}`,
          dataUrl,
          sizeBytes,
          docType: 'INITIAL_CONDITION',
          caption: `Kondisi Awal Sepatu #${shoeIndex + 1}`,
          targetShoeIndex: shoeIndex,
        },
      ]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membaca foto.', 'error');
    }
  };

  const openReceiptModal = (order: Order, overrideShoes?: Shoe[]) => {
    const orderShoes = overrideShoes ?? state.shoes.filter((s) => s.orderId === order.id);
    setReceiptShoesOverride(overrideShoes ?? null);
    const tpl = state.whatsappTemplates.find((t) => t.templateKey === 'RECEIPT_POS');
    setWaDraftBody(buildReceiptWhatsAppMessage(order, orderShoes, tpl));
    setReceiptOrder(order);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (entityType === 'PARTNER' && !selectedPartnerId) {
      showToast('Pilih Mitra B2B terlebih dahulu untuk order mitra.', 'warning');
      return;
    }
    if (entityType === 'CUSTOMER' && !customerName.trim()) {
      showToast('Nama pelanggan retail wajib diisi.', 'warning');
      return;
    }
    if (draftShoes.some((s) => !s.brand.trim())) {
      showToast('Merk setiap pasang sepatu wajib diisi.', 'warning');
      return;
    }
    if (amountPaidRp < 0 || amountPaidRp > totalBillDraft) {
      showToast('Nominal DP tidak boleh negatif atau melebihi total tagihan.', 'warning');
      return;
    }

    const effectiveCustomerName =
      entityType === 'PARTNER'
        ? selectedPartner?.partnerName || customerName || 'Mitra B2B'
        : customerName.trim();
    const effectivePhone =
      entityType === 'PARTNER'
        ? selectedPartner?.phone || customerPhone
        : customerPhone;

    const res = await createOrderWithShoes({
      customerName: effectiveCustomerName,
      customerPhone: effectivePhone,
      notes: orderNotes,
      deadlineHours,
      shoes: draftShoes,
      billing: {
        entityType,
        customerId: entityType === 'CUSTOMER' ? selectedCustomerId || null : null,
        partnerId: entityType === 'PARTNER' ? selectedPartnerId || null : null,
        partnerOrderNumber: entityType === 'PARTNER' ? partnerOrderNumber.trim() : '',
        expressFeeRp,
        deliveryFeeRp,
        discountRp,
        amountPaidRp,
        paymentMethod,
        orderSource: entityType === 'PARTNER' ? (orderSource === 'POS_COUNTER' ? 'B2B' : orderSource) : orderSource,
      },
      initialPhotos: draftPhotos.map((p, idx) => ({
        dataUrl: p.dataUrl,
        sizeBytes: p.sizeBytes,
        docType: p.docType,
        caption: p.caption,
        targetShoeIndex: p.targetShoeIndex,
        isPrimary: idx === 0,
      })),
    });
    if (!res.ok) {
      showToast(res.error || 'Gagal membuat order.', 'error');
      return;
    }
    setCreateOpen(false);
    resetCreateForm();
    if (res.order) {
      openReceiptModal(res.order, res.shoes);
    }
  };

  if (!isManager) {
    return (
      <EmptyStateCard
        icon={<ShoppingBag className="h-6 w-6" />}
        title="Akses Khusus Admin / Owner"
        subtitle="Pembuatan order POS dan manajemen tagihan dikelola oleh Admin atau Owner."
      />
    );
  }

  const activePaymentOrderLive = paymentModalOrder
    ? state.orders.find((o) => o.id === paymentModalOrder.id) ?? paymentModalOrder
    : null;
  const activePaymentTxs = activePaymentOrderLive
    ? state.paymentTransactions.filter((t) => t.orderId === activePaymentOrderLive.id)
    : [];
  const usageTargetRecords = usageTargetShoe
    ? state.pairInventoryUsage.filter((u) => u.shoeId === usageTargetShoe.id)
    : [];

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Order & Point of Sale (POS)"
        subtitle="Pilih klasifikasi Customer Retail / Mitra B2B, DP manual fleksibel (mulai Rp0), deadline per pasang, pemakaian bahan, dan reversal pembayaran"
        action={
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--primary)] px-4 py-2 text-xs font-bold text-[var(--text-inverted)] hover:bg-[var(--primary-hover)]"
          >
            <Plus className="h-4 w-4" />
            Order Baru POS
          </button>
        }
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 lg:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari no. order, mitra, PO mitra, nama pelanggan, HP..."
            className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] py-2 pl-9 pr-3 text-xs outline-none focus:border-[var(--primary)]"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <FilterChipRow
            options={[
              { value: 'ALL' as const, label: 'Semua Tipe' },
              { value: 'CUSTOMER' as const, label: 'Retail' },
              { value: 'PARTNER' as const, label: 'Mitra B2B' },
            ]}
            selected={entityFilter}
            onSelect={setEntityFilter}
          />
          <FilterChipRow
            options={[
              { value: 'ALL' as const, label: 'Semua Status', count: state.orders.filter((o) => !o.archived).length },
              { value: 'OPEN' as const, label: 'Baru Masuk' },
              { value: 'IN_PROGRESS' as const, label: 'Diproses' },
              { value: 'COMPLETED' as const, label: 'Selesai' },
            ]}
            selected={statusFilter}
            onSelect={setStatusFilter}
          />
        </div>
      </div>

      {visibleOrders.length === 0 ? (
        <EmptyStateCard
          icon={<ShoppingBag className="h-6 w-6" />}
          title="Belum Ada Order Aktif"
          subtitle="Klik Order Baru POS untuk mencatat sepatu masuk Customer Retail maupun Mitra B2B."
          action={
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--primary)] px-4 py-2 text-xs font-bold text-[var(--text-inverted)]"
            >
              <Plus className="h-4 w-4" />
              Buat Order Pertama
            </button>
          }
        />
      ) : (
        <div className="space-y-4">
          {visibleOrders.map((order) => {
            const orderShoes = state.shoes.filter((s) => s.orderId === order.id);
            const photos = state.orderPhotos.filter((p) => p.orderId === order.id);
            const stBadge = getStatusToneAndLabel(order.status);
            const payBadge = getStatusToneAndLabel(order.paymentStatus);
            const remaining = Math.max(0, order.totalBillRp - order.amountPaidRp);
            const isPartner = order.entityType === 'PARTNER';

            return (
              <ReShoesCard key={order.id} className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-num text-base font-extrabold">{order.orderNumber}</span>
                      <StatusBadge
                        label={ORDER_ENTITY_TYPE_LABELS[order.entityType ?? 'CUSTOMER']}
                        tone={isPartner ? 'gold' : 'neutral'}
                      />
                      <StatusBadge label={stBadge.label} tone={stBadge.tone} />
                      <StatusBadge label={payBadge.label} tone={payBadge.tone} />
                      <StatusBadge label={ORDER_SOURCE_LABELS[order.orderSource]} tone="neutral" />
                    </div>
                    <div className="mt-1 text-xs font-bold text-[var(--text-primary)]">
                      {isPartner ? (
                        <>
                          Mitra: {order.partnerName || order.customerName}
                          {order.partnerOrderNumber ? ` • Ref PO: ${order.partnerOrderNumber}` : ''}
                        </>
                      ) : (
                        <>
                          {order.customerName} {order.customerPhone ? `• ${order.customerPhone}` : ''}
                        </>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Masuk: {formatDateTime(order.createdAt)} • Est. Jadi: {formatDate(order.deadlineMillis)}
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="font-mono-num text-base font-extrabold">{formatRupiah(order.totalBillRp)}</div>
                    <div className="font-mono-num text-[11px] text-[var(--text-secondary)]">
                      DP Awal: {formatRupiah(order.downPaymentRp)} • Kas Masuk: {formatRupiah(order.amountPaidRp)}
                      {remaining > 0 && (
                        <span className="ml-1 font-bold text-[var(--error)]">
                          (Sisa {formatRupiah(remaining)})
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Shoes Table/List */}
                <div className="space-y-2 rounded-xl bg-[var(--surface-secondary)] p-3">
                  {orderShoes.map((shoe) => {
                    const sBadge = getStatusToneAndLabel(shoe.status);
                    const shoeUsageCount = state.pairInventoryUsage.filter(
                      (u) => u.shoeId === shoe.id && u.status !== 'RETURNED' && u.status !== 'REVERSED'
                    ).length;

                    return (
                      <div
                        key={shoe.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] px-3 py-2.5 text-xs"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {shoe.queueCode && <StatusBadge label={shoe.queueCode} tone="gold" />}
                            <span className="font-mono-num font-extrabold">{shoe.shoeCode}</span>
                            <StatusBadge label={sBadge.label} tone={sBadge.tone} />
                            <TransitionFlagDot active={Boolean(shoe.stageTransitionFlag)} />
                            <LiveDeadlineBadge
                              deadlineMillis={shoe.deadlineMillis}
                              queueStatus={shoe.queueStatus}
                              warningHours={state.settings.deadlineWarningHours}
                              criticalHours={state.settings.deadlineCriticalHours}
                              isCompleted={shoe.status === 'COMPLETED'}
                              slaIncludeHoldTime={state.settings.slaIncludeHoldTime}
                            />
                            <span className="text-[11px] text-[var(--text-muted)]">
                              Tahap {shoe.currentStageIndex}/{shoe.totalStages}
                            </span>
                          </div>
                          <div className="font-semibold">
                            {shoe.brand} {shoe.model} • {shoe.serviceName}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            {FINANCIAL_CATEGORY_LABELS[shoe.financialCategory].shortLabel} • Harga:{' '}
                            <span className="font-mono-num font-bold text-[var(--text-primary)]">
                              {formatRupiah(shoe.posPriceRp)}
                            </span>{' '}
                            • HPP Bahan:{' '}
                            <span className="font-mono-num">{formatRupiah(shoe.directMaterialCostRp)}</span>
                            {shoeUsageCount > 0 && (
                              <span className="ml-2 text-[var(--info)]">• {shoeUsageCount} bahan aktif</span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setUsageTargetShoe(shoe);
                              setUsageItemId(state.inventoryItems.find((i) => i.active)?.id ?? '');
                              setUsageQty(1);
                              setUsageStatus('CONSUMED');
                              setUsageNotes('');
                            }}
                            className="rounded-lg border border-[var(--border-default)] p-1.5 hover:bg-[var(--surface-secondary)]"
                            title="Pemakaian Bahan per Pasang"
                          >
                            <Package className="h-3.5 w-3.5 text-[var(--info)]" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeadlineTargetShoe(shoe);
                              setDeadlineInputVal(formatDateTimeInput(shoe.deadlineMillis));
                              setDeadlineReason('');
                            }}
                            className="rounded-lg border border-[var(--border-default)] p-1.5 hover:bg-[var(--surface-secondary)]"
                            title="Edit Deadline Pasang Ini"
                          >
                            <Clock className="h-3.5 w-3.5 text-[var(--warning)]" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setQrShoe(shoe)}
                            className="rounded-lg border border-[var(--border-default)] p-1.5 hover:bg-[var(--surface-secondary)]"
                            title="QR Tag Sepatu"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditShoeTarget(shoe);
                              setEditShoePrice(String(shoe.posPriceRp));
                              setEditShoeCost(String(shoe.directMaterialCostRp));
                            }}
                            className="rounded-lg border border-[var(--border-default)] p-1.5 hover:bg-[var(--surface-secondary)]"
                            title="Edit Harga & HPP Bahan"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Order Photos Strip */}
                {photos.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {photos.map((ph) => (
                      <button
                        key={ph.id}
                        type="button"
                        onClick={() => setLightbox({ url: ph.imageDataUrl, caption: `${order.orderNumber} • ${ph.caption ?? ''}` })}
                        className="h-14 w-14 overflow-hidden rounded-xl border border-[var(--border-default)]"
                      >
                        <img src={ph.imageDataUrl} alt="Order" className="h-full w-full object-cover" />
                      </button>
                    ))}
                  </div>
                )}

                {/* Order Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--divider-subtle)] pt-3">
                  <div className="flex flex-wrap gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--border-default)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface-secondary)]">
                      <Camera className="h-3.5 w-3.5" />
                      <span>Tambah Foto</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const { dataUrl, sizeBytes } = await compressImageFileToDataUrl(file);
                          await addPhotosToOrder(order.id, [
                            { dataUrl, sizeBytes, docType: 'INITIAL_CONDITION', caption: 'Dokumentasi Tambahan' },
                          ]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => openReceiptModal(order)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-default)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface-secondary)]"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Kwitansi & WA
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentModalOrder(order);
                        setPaymentAmountInput(remaining > 0 ? String(remaining) : '0');
                        setPaymentMethodInput(order.paymentMethod || 'QRIS');
                        setPaymentNotesInput('');
                        setReverseTxId(null);
                        setReverseReason('');
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold ${
                        remaining > 0
                          ? 'bg-[#167942] text-white'
                          : 'border border-[var(--border-default)] bg-[var(--surface-secondary)] text-[var(--text-primary)]'
                      }`}
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      {remaining > 0 ? 'Catat Pelunasan' : 'Riwayat Kas / Reversal'}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setDeleteTarget(order)}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--error)]/30 px-2.5 py-1.5 text-xs font-semibold text-[var(--error)] hover:bg-[var(--error-bg)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Hapus
                  </button>
                </div>
              </ReShoesCard>
            );
          })}
        </div>
      )}

      {/* Create POS Order Modal */}
      <ModalDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Input Order Baru (POS Workshop)"
        subtitle="Pisahkan order Customer Retail & Mitra B2B, atur DP manual fleksibel, dan tentukan deadline per pasang sepatu"
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          {/* Classification Switch */}
          <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-secondary)] p-3">
            <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              1. Klasifikasi Order (Customer vs Mitra) *
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setEntityType('CUSTOMER');
                  setSelectedPartnerId('');
                  setPartnerOrderNumber('');
                  applyPartnerPricingToDraftShoes('CUSTOMER', null);
                }}
                className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold transition-colors ${
                  entityType === 'CUSTOMER'
                    ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--text-inverted)]'
                    : 'border-[var(--border-default)] bg-[var(--surface-primary)] text-[var(--text-secondary)]'
                }`}
              >
                <UserSquare2 className="h-4 w-4" />
                Customer Retail
              </button>
              <button
                type="button"
                onClick={() => {
                  setEntityType('PARTNER');
                  setSelectedCustomerId('');
                  setOrderSource('B2B');
                  applyPartnerPricingToDraftShoes('PARTNER', selectedPartner);
                }}
                className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold transition-colors ${
                  entityType === 'PARTNER'
                    ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--text-inverted)]'
                    : 'border-[var(--border-default)] bg-[var(--surface-primary)] text-[var(--text-secondary)]'
                }`}
              >
                <Building2 className="h-4 w-4" />
                Mitra B2B / Reseller
              </button>
            </div>
          </div>

          {entityType === 'CUSTOMER' ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-bold">Pilih Customer Terdaftar (Opsional)</label>
                <select
                  value={selectedCustomerId}
                  onChange={(e) => {
                    const cid = e.target.value;
                    setSelectedCustomerId(cid);
                    const found = state.customers.find((c) => c.id === cid);
                    if (found) {
                      setCustomerName(found.name);
                      setCustomerPhone(found.phone ?? '');
                    }
                  }}
                  className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2 text-xs outline-none"
                >
                  <option value="">-- Customer Baru / Ketik Manual --</option>
                  {state.customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.phone ? `(${c.phone})` : ''} • {c.segment}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold">Nama Pelanggan *</label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => {
                    setCustomerName(e.target.value);
                    if (selectedCustomerId) setSelectedCustomerId('');
                  }}
                  placeholder="Contoh: Raka Pratama"
                  className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2 text-xs outline-none focus:border-[var(--primary)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold">No. WhatsApp Pelanggan</label>
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="0812xxxxxxxx"
                  className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2 text-xs outline-none focus:border-[var(--primary)]"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--brand-gold)]/40 bg-[var(--primary-tint)]/30 p-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold">Pilih Mitra B2B / Reseller *</label>
                <select
                  required
                  value={selectedPartnerId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setSelectedPartnerId(pid);
                    const p = state.partners.find((x) => x.id === pid) ?? null;
                    applyPartnerPricingToDraftShoes('PARTNER', p);
                  }}
                  className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] px-3 py-2 text-xs outline-none"
                >
                  <option value="">-- Pilih Mitra Aktif --</option>
                  {state.partners
                    .filter((p) => p.status === 'ACTIVE')
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.partnerName} ({p.pricingRules.length} aturan harga)
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold">No. Referensi / Batch Mitra</label>
                <input
                  type="text"
                  value={partnerOrderNumber}
                  onChange={(e) => setPartnerOrderNumber(e.target.value)}
                  placeholder="Contoh: PO-KICKS-014"
                  className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] px-3 py-2 text-xs outline-none"
                />
              </div>
              {selectedPartner && (
                <div className="sm:col-span-2 text-[11px] text-[var(--text-secondary)]">
                  PIC: <strong>{selectedPartner.contactPerson || '-'}</strong> • Telp: {selectedPartner.phone || '-'} • Termin:{' '}
                  <strong>{selectedPartner.paymentTerms || 'Sesuai Kesepakatan'}</strong> • Harga katalog otomatis disesuaikan aturan mitra.
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold">Sumber Order</label>
              <select
                value={orderSource}
                onChange={(e) => setOrderSource(e.target.value as OrderSource)}
                className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2 text-xs outline-none"
              >
                {(Object.keys(ORDER_SOURCE_LABELS) as OrderSource[]).map((src) => (
                  <option key={src} value={src}>
                    {ORDER_SOURCE_LABELS[src]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold">Estimasi Default Order (Jam)</label>
              <input
                type="number"
                min={4}
                max={720}
                value={deadlineHours}
                onChange={(e) => {
                  const hrs = Number(e.target.value) || 48;
                  setDeadlineHours(hrs);
                  const newDl = Date.now() + hrs * 3_600_000;
                  setDraftShoes((prev) => prev.map((s) => ({ ...s, deadlineMillis: newDl })));
                }}
                className="font-mono-num w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2 text-xs outline-none"
              />
            </div>
          </div>

          {/* Shoes List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
                Daftar Sepatu ({draftShoes.length} Pasang)
              </span>
              <button
                type="button"
                onClick={addDraftShoe}
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-strong)] px-3 py-1 text-xs font-bold hover:bg-[var(--surface-secondary)]"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Sepatu
              </button>
            </div>

            {draftShoes.map((shoe, idx) => {
              const linkedInvId = resolveInventoryItemIdForShoe(shoe, state.catalogItems);
              const invItem = linkedInvId ? state.inventoryItems.find((i) => i.id === linkedInvId) : null;
              return (
                <div
                  key={idx}
                  className="space-y-2.5 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-secondary)] p-3.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold">Sepatu #{idx + 1}</span>
                    {draftShoes.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setDraftShoes((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-xs font-semibold text-[var(--error)]"
                      >
                        Hapus
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-bold">Layanan Katalog POS</label>
                      <select
                        value={shoe.serviceCatalogCode}
                        onChange={(e) => selectCatalogForShoe(idx, e.target.value)}
                        className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] px-3 py-2 text-xs outline-none"
                      >
                        {state.catalogItems
                          .filter((c) => c.active)
                          .map((item) => {
                            const price = resolveCatalogPriceForPartner(item, entityType, selectedPartner);
                            return (
                              <option key={item.catalogCode} value={item.catalogCode}>
                                [{item.groupName}] {item.displayName} — {formatRupiah(price)}
                                {price !== item.defaultPosPriceRp ? ' (Harga Mitra)' : ''}
                              </option>
                            );
                          })}
                      </select>
                      {invItem && (
                        <div className="mt-1 flex items-center gap-1.5 text-[11px] font-semibold text-[var(--info)]">
                          <Package className="h-3.5 w-3.5" />
                          <span>
                            Potong otomatis stok: {invItem.name} (Stok saat ini: {invItem.currentStock} {invItem.unit})
                          </span>
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-bold">Merk Sepatu *</label>
                      <input
                        type="text"
                        required
                        value={shoe.brand}
                        onChange={(e) =>
                          setDraftShoes((prev) => prev.map((s, i) => (i === idx ? { ...s, brand: e.target.value } : s)))
                        }
                        placeholder="Nike / Adidas / NB"
                        className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] px-3 py-1.5 text-xs outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold">Model / Seri</label>
                      <input
                        type="text"
                        value={shoe.model}
                        onChange={(e) =>
                          setDraftShoes((prev) => prev.map((s, i) => (i === idx ? { ...s, model: e.target.value } : s)))
                        }
                        placeholder="Air Force 1 / Samba"
                        className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] px-3 py-1.5 text-xs outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold">Warna & Material</label>
                      <input
                        type="text"
                        value={shoe.color}
                        onChange={(e) =>
                          setDraftShoes((prev) => prev.map((s, i) => (i === idx ? { ...s, color: e.target.value } : s)))
                        }
                        placeholder="Putih / Mesh & Suede"
                        className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] px-3 py-1.5 text-xs outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold">Workflow Teknisi</label>
                      <select
                        value={shoe.serviceCode}
                        onChange={(e) =>
                          setDraftShoes((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, serviceCode: e.target.value as ServiceCode } : s))
                          )
                        }
                        className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] px-3 py-1.5 text-xs outline-none"
                      >
                        {(Object.keys(SERVICE_CODE_LABELS) as ServiceCode[]).map((sc) => (
                          <option key={sc} value={sc}>
                            {SERVICE_CODE_LABELS[sc]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold">Harga POS Pasang Ini (Rp)</label>
                      <input
                        type="number"
                        min={0}
                        value={shoe.posPriceRp}
                        onChange={(e) =>
                          setDraftShoes((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, posPriceRp: Number(e.target.value) || 0 } : s))
                          )
                        }
                        className="font-mono-num w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] px-3 py-1.5 text-xs outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold">HPP Bahan Langsung (Rp)</label>
                      <input
                        type="number"
                        min={0}
                        value={shoe.directMaterialCostRp}
                        onChange={(e) =>
                          setDraftShoes((prev) =>
                            prev.map((s, i) =>
                              i === idx ? { ...s, directMaterialCostRp: Number(e.target.value) || 0 } : s
                            )
                          )
                        }
                        className="font-mono-num w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] px-3 py-1.5 text-xs outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-bold">Deadline Pasang Ini</label>
                      <input
                        type="datetime-local"
                        value={formatDateTimeInput(shoe.deadlineMillis ?? draftBaseTimestamp + deadlineHours * 3_600_000)}
                        onChange={(e) => {
                          const parsed = parseDateTimeInput(e.target.value);
                          setDraftShoes((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, deadlineMillis: parsed } : s))
                          );
                        }}
                        className="font-mono-num w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] px-3 py-1.5 text-xs outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] px-3 py-1.5 text-xs font-semibold">
                      <Camera className="h-3.5 w-3.5" />
                      <span>Foto Kondisi Awal</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleDraftPhotoUpload(file, idx);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {draftPhotos.filter((p) => p.targetShoeIndex === idx).length} foto terlampir
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Billing POS */}
          <div className="grid grid-cols-2 gap-3 rounded-2xl border border-[var(--border-default)] p-3.5 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-[11px] font-bold">Express Fee (Rp)</label>
              <input
                type="number"
                min={0}
                value={expressFeeRp}
                onChange={(e) => setExpressFeeRp(Number(e.target.value) || 0)}
                className="font-mono-num w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold">Antar-Jemput (Rp)</label>
              <input
                type="number"
                min={0}
                value={deliveryFeeRp}
                onChange={(e) => setDeliveryFeeRp(Number(e.target.value) || 0)}
                className="font-mono-num w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold">Diskon (Rp)</label>
              <input
                type="number"
                min={0}
                value={discountRp}
                onChange={(e) => setDiscountRp(Number(e.target.value) || 0)}
                className="font-mono-num w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold">Metode Bayar</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-2.5 py-1.5 text-xs"
              >
                <option value="QRIS">QRIS</option>
                <option value="Tunai">Tunai</option>
                <option value="Transfer Bank">Transfer Bank</option>
                <option value="Debit / EDC">Debit / EDC</option>
              </select>
            </div>

            <div className="col-span-2 flex flex-col justify-center sm:col-span-2">
              <span className="text-[11px] text-[var(--text-muted)]">Total Tagihan POS</span>
              <span className="font-mono-num text-lg font-extrabold text-[var(--text-primary)]">
                {formatRupiah(totalBillDraft)}
              </span>
            </div>

            <div className="col-span-2 sm:col-span-2">
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[11px] font-bold">DP Manual / Bayar Awal (Rp)</label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAmountPaidRp(0)}
                    className="text-[11px] font-semibold text-[var(--text-muted)] hover:underline"
                  >
                    Rp0 (Belum Bayar)
                  </button>
                  <button
                    type="button"
                    onClick={() => setAmountPaidRp(totalBillDraft)}
                    className="text-[11px] font-bold text-[var(--primary)] hover:underline"
                  >
                    Set Lunas
                  </button>
                </div>
              </div>
              <input
                type="number"
                min={0}
                max={totalBillDraft}
                value={amountPaidRp}
                onChange={(e) => setAmountPaidRp(Math.max(0, Number(e.target.value) || 0))}
                className="font-mono-num w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-1.5 text-xs font-bold"
              />
              <div className="mt-1 text-[10px] text-[var(--text-muted)]">
                Status:{' '}
                {amountPaidRp <= 0
                  ? 'Belum Bayar (Rp0)'
                  : amountPaidRp >= totalBillDraft
                    ? 'Lunas'
                    : `DP • Sisa ${formatRupiah(Math.max(0, totalBillDraft - amountPaidRp))}`}
              </div>
            </div>
          </div>

          <input
            type="text"
            value={orderNotes}
            onChange={(e) => setOrderNotes(e.target.value)}
            placeholder="Catatan umum order (opsional)..."
            className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2 text-xs outline-none"
          />

          <div className="flex justify-end gap-2 border-t border-[var(--divider-subtle)] pt-3">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-xl border border-[var(--border-default)] px-4 py-2 text-xs font-semibold"
            >
              Batal
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--primary)] px-5 py-2 text-xs font-bold text-[var(--text-inverted)]"
            >
              <CheckCircle2 className="h-4 w-4" />
              Simpan Order & Buat Tiket
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* POS Payment & Transaction Reversal Modal */}
      <ModalDialog
        open={Boolean(activePaymentOrderLive)}
        onClose={() => {
          setPaymentModalOrder(null);
          setReverseTxId(null);
        }}
        title={`Kas POS & Riwayat Transaksi • ${activePaymentOrderLive?.orderNumber ?? ''}`}
        subtitle="Tambahkan pelunasan/cicilan atau lakukan Reversal/Refund dengan audit trail (riwayat tetap tersimpan)"
        maxWidthClass="max-w-lg"
      >
        {activePaymentOrderLive && (
          <div className="space-y-4">
            <div className="rounded-xl bg-[var(--surface-secondary)] p-3 text-xs">
              <div className="flex justify-between">
                <span>Total Tagihan</span>
                <span className="font-mono-num font-bold">{formatRupiah(activePaymentOrderLive.totalBillRp)}</span>
              </div>
              <div className="mt-1 flex justify-between">
                <span>Kas Masuk Bersih</span>
                <span className="font-mono-num font-bold text-[var(--success)]">
                  {formatRupiah(activePaymentOrderLive.amountPaidRp)}
                </span>
              </div>
              <div className="mt-1 flex justify-between font-bold text-[var(--error)]">
                <span>Sisa Tagihan</span>
                <span className="font-mono-num">
                  {formatRupiah(Math.max(0, activePaymentOrderLive.totalBillRp - activePaymentOrderLive.amountPaidRp))}
                </span>
              </div>
            </div>

            {activePaymentOrderLive.totalBillRp - activePaymentOrderLive.amountPaidRp > 0 && (
              <div className="space-y-2.5 rounded-xl border border-[var(--border-default)] p-3">
                <div className="text-xs font-bold">Tambah Pembayaran / Cicilan</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold">Nominal (Rp)</label>
                    <input
                      type="number"
                      min={1}
                      value={paymentAmountInput}
                      onChange={(e) => setPaymentAmountInput(e.target.value)}
                      className="font-mono-num w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold">Metode</label>
                    <select
                      value={paymentMethodInput}
                      onChange={(e) => setPaymentMethodInput(e.target.value)}
                      className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2 text-xs"
                    >
                      <option value="QRIS">QRIS</option>
                      <option value="Tunai">Tunai</option>
                      <option value="Transfer Bank">Transfer Bank</option>
                      <option value="Debit / EDC">Debit / EDC</option>
                    </select>
                  </div>
                </div>
                <input
                  type="text"
                  value={paymentNotesInput}
                  onChange={(e) => setPaymentNotesInput(e.target.value)}
                  placeholder="Catatan kasir (opsional)..."
                  className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const res = await recordOrderPosPayment(
                      activePaymentOrderLive.id,
                      Number(paymentAmountInput) || 0,
                      paymentMethodInput,
                      paymentNotesInput
                    );
                    if (res.ok) {
                      setPaymentAmountInput('0');
                      setPaymentNotesInput('');
                    }
                  }}
                  className="w-full rounded-xl bg-[#167942] py-2 text-xs font-bold text-white"
                >
                  Simpan Pembayaran
                </button>
              </div>
            )}

            {/* Payment Transaction History + Reversal */}
            <div className="space-y-2">
              <div className="text-xs font-bold">
                Riwayat Transaksi Pembayaran ({activePaymentTxs.length})
              </div>
              {activePaymentTxs.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border-default)] py-4 text-center text-xs text-[var(--text-muted)]">
                  Belum ada transaksi pembayaran tercatat (DP Rp0).
                </div>
              ) : (
                activePaymentTxs.map((tx) => {
                  const isNegative = tx.amountRp < 0 || tx.transactionType === 'REFUND' || tx.transactionType === 'REVERSAL';
                  const alreadyReversed = activePaymentTxs.some((other) => other.reversedTransactionId === tx.id);
                  return (
                    <div
                      key={tx.id}
                      className="space-y-2 rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)]/50 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <StatusBadge
                              label={PAYMENT_TX_TYPE_LABELS[tx.transactionType]}
                              tone={isNegative ? 'error' : 'success'}
                            />
                            <span className="font-bold">{tx.method}</span>
                            {alreadyReversed && <StatusBadge label="Sudah Direverse" tone="neutral" />}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            {formatDateTime(tx.createdAt)} • {tx.actorName}
                          </div>
                          {tx.notes && <div className="text-[11px] text-[var(--text-secondary)]">{tx.notes}</div>}
                        </div>
                        <div className="text-right">
                          <div
                            className={`font-mono-num text-sm font-extrabold ${
                              isNegative ? 'text-[var(--error)]' : 'text-[var(--success)]'
                            }`}
                          >
                            {formatRupiah(tx.amountRp)}
                          </div>
                          {!isNegative && !alreadyReversed && (
                            <button
                              type="button"
                              onClick={() => {
                                setReverseTxId(tx.id);
                                setReverseReason('');
                                setReverseMode('REVERSAL');
                              }}
                              className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-[var(--error)] hover:underline"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Reversal / Refund
                            </button>
                          )}
                        </div>
                      </div>

                      {reverseTxId === tx.id && (
                        <div className="space-y-2 rounded-lg border border-[var(--error)]/40 bg-[var(--error-bg)]/40 p-2.5">
                          <div className="flex gap-2">
                            <select
                              value={reverseMode}
                              onChange={(e) => setReverseMode(e.target.value as 'REVERSAL' | 'REFUND')}
                              className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-primary)] px-2 py-1 text-[11px] font-bold"
                            >
                              <option value="REVERSAL">Reversal (Koreksi Salah Input)</option>
                              <option value="REFUND">Refund ke Pelanggan / Mitra</option>
                            </select>
                          </div>
                          <input
                            type="text"
                            value={reverseReason}
                            onChange={(e) => setReverseReason(e.target.value)}
                            placeholder="Alasan wajib reversal/refund..."
                            className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-primary)] px-2.5 py-1.5 text-xs"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setReverseTxId(null)}
                              className="rounded-lg border border-[var(--border-default)] px-2.5 py-1 text-[11px] font-semibold"
                            >
                              Batal
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                if (!reverseReason.trim()) {
                                  showToast('Alasan reversal wajib diisi.', 'warning');
                                  return;
                                }
                                const res = await reverseOrderPayment({
                                  orderId: activePaymentOrderLive.id,
                                  transactionId: tx.id,
                                  reason: reverseReason.trim(),
                                  mode: reverseMode,
                                });
                                if (res.ok) {
                                  setReverseTxId(null);
                                  setReverseReason('');
                                }
                              }}
                              className="rounded-lg bg-[var(--error)] px-3 py-1 text-[11px] font-bold text-white"
                            >
                              Eksekusi {reverseMode}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Edit Shoe Price & Cost Modal */}
      <ModalDialog
        open={Boolean(editShoeTarget)}
        onClose={() => setEditShoeTarget(null)}
        title={`Edit Harga & HPP • ${editShoeTarget?.shoeCode ?? ''}`}
        maxWidthClass="max-w-sm"
      >
        {editShoeTarget && (
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-bold">Harga Layanan POS (Rp)</label>
              <input
                type="number"
                value={editShoePrice}
                onChange={(e) => setEditShoePrice(e.target.value)}
                className="font-mono-num w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold">Biaya Bahan Langsung / HPP (Rp)</label>
              <input
                type="number"
                value={editShoeCost}
                onChange={(e) => setEditShoeCost(e.target.value)}
                className="font-mono-num w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2 text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                void updateShoeFinancials(editShoeTarget.id, Number(editShoePrice) || 0, Number(editShoeCost) || 0);
                setEditShoeTarget(null);
              }}
              className="w-full rounded-xl bg-[var(--primary)] py-2.5 text-xs font-bold text-[var(--text-inverted)]"
            >
              Simpan Perubahan
            </button>
          </div>
        )}
      </ModalDialog>

      {/* Edit Shoe Deadline Modal (Owner/Admin with Audit Trail) */}
      <ModalDialog
        open={Boolean(deadlineTargetShoe)}
        onClose={() => setDeadlineTargetShoe(null)}
        title={`Edit Deadline Pasang • ${deadlineTargetShoe?.queueCode || deadlineTargetShoe?.shoeCode || ''}`}
        subtitle="Perubahan deadline dicatat otomatis ke audit produksi dan memperbarui countdown live."
        maxWidthClass="max-w-sm"
      >
        {deadlineTargetShoe && (
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-bold">Target Deadline Baru</label>
              <input
                type="datetime-local"
                value={deadlineInputVal}
                onChange={(e) => setDeadlineInputVal(e.target.value)}
                className="font-mono-num w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold">Alasan Perubahan</label>
              <input
                type="text"
                value={deadlineReason}
                onChange={(e) => setDeadlineReason(e.target.value)}
                placeholder="Contoh: Tambahan request repaint / konfirmasi pelanggan"
                className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2 text-xs"
              />
            </div>
            <button
              type="button"
              onClick={async () => {
                const res = await updateShoeDeadline({
                  shoeId: deadlineTargetShoe.id,
                  deadlineMillis: parseDateTimeInput(deadlineInputVal),
                  reason: deadlineReason.trim() || 'Penyesuaian deadline oleh admin/owner',
                });
                if (res.ok) setDeadlineTargetShoe(null);
              }}
              className="w-full rounded-xl bg-[var(--primary)] py-2.5 text-xs font-bold text-[var(--text-inverted)]"
            >
              Simpan Deadline Baru
            </button>
          </div>
        )}
      </ModalDialog>

      {/* Pair Inventory Usage Modal */}
      <ModalDialog
        open={Boolean(usageTargetShoe)}
        onClose={() => setUsageTargetShoe(null)}
        title={`Pemakaian Bahan per Pasang • ${usageTargetShoe?.queueCode || usageTargetShoe?.shoeCode || ''}`}
        subtitle="Stok terpotong atomik 1x; perubahan ke RETURNED/REVERSED mengembalikan stok otomatis."
        maxWidthClass="max-w-lg"
      >
        {usageTargetShoe && (
          <div className="space-y-4">
            <div className="space-y-2.5 rounded-xl bg-[var(--surface-secondary)] p-3.5 text-xs">
              <div className="font-bold">Tambah Pemakaian Bahan</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <select
                    value={usageItemId}
                    onChange={(e) => setUsageItemId(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] px-3 py-2 text-xs"
                  >
                    {state.inventoryItems
                      .filter((i) => i.active)
                      .map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} (Stok: {item.currentStock} {item.unit} • {formatRupiah(item.unitCostRp)})
                        </option>
                      ))}
                  </select>
                </div>
                <input
                  type="number"
                  min={0.1}
                  step="0.1"
                  value={usageQty}
                  onChange={(e) => setUsageQty(Number(e.target.value) || 1)}
                  className="font-mono-num rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] px-3 py-2 text-xs"
                />
                <select
                  value={usageStatus}
                  onChange={(e) => setUsageStatus(e.target.value as PairInventoryUsageStatus)}
                  className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] px-3 py-2 text-xs"
                >
                  <option value="CONSUMED">CONSUMED (Masuk HPP)</option>
                  <option value="ISSUED">ISSUED (Diambil Teknisi)</option>
                  <option value="RESERVED">RESERVED (Cadangan)</option>
                </select>
                <input
                  type="text"
                  value={usageNotes}
                  onChange={(e) => setUsageNotes(e.target.value)}
                  placeholder="Catatan bahan..."
                  className="sm:col-span-2 rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] px-3 py-2 text-xs"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    if (!usageItemId) return;
                    void addPairInventoryUsage({
                      shoeId: usageTargetShoe.id,
                      inventoryItemId: usageItemId,
                      quantityUsed: Math.max(0.1, usageQty),
                      status: usageStatus,
                      notes: usageNotes,
                    });
                  }}
                  className="rounded-xl bg-[var(--primary)] px-4 py-2 text-xs font-bold text-[var(--text-inverted)]"
                >
                  Catat Bahan
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {usageTargetRecords.map((u) => (
                <div
                  key={u.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-bold">{u.inventoryItemName}</div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {u.quantityUsed} {u.unit} • HPP {formatRupiah(u.totalCostRp)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <StatusBadge
                      label={PAIR_INVENTORY_USAGE_LABELS[u.status]}
                      tone={u.status === 'CONSUMED' ? 'success' : u.status === 'RETURNED' || u.status === 'REVERSED' ? 'neutral' : 'info'}
                    />
                    {u.status !== 'CONSUMED' && u.status !== 'RETURNED' && u.status !== 'REVERSED' && (
                      <button
                        type="button"
                        onClick={() => void updatePairInventoryUsageStatus({ usageId: u.id, status: 'CONSUMED' })}
                        className="rounded-lg border border-[var(--success)]/40 bg-[var(--success-bg)] px-2 py-1 text-[10px] font-bold text-[var(--success)]"
                      >
                        Consume
                      </button>
                    )}
                    {u.status !== 'RETURNED' && u.status !== 'REVERSED' && (
                      <button
                        type="button"
                        onClick={() => void updatePairInventoryUsageStatus({ usageId: u.id, status: 'RETURNED' })}
                        className="rounded-lg border border-[var(--error)]/40 px-2 py-1 text-[10px] font-bold text-[var(--error)]"
                      >
                        Return/Reverse
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Thermal Receipt & WhatsApp Modal */}
      <PrintableDocumentModal
        open={Boolean(receiptOrder)}
        onClose={() => {
          setReceiptOrder(null);
          setReceiptShoesOverride(null);
        }}
        title={`Kwitansi POS & WhatsApp • ${receiptOrder?.orderNumber ?? ''}`}
      >
        {receiptOrder && (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="mx-auto w-full max-w-[320px] rounded-xl border border-slate-300 bg-white p-4 font-mono text-[11px] text-slate-900 shadow-xs">
              {state.printerSettings.showLogo && (
                <div className="mb-2 flex justify-center">
                  <img
                    src="/images/reshoes-receipt-silhouette.png"
                    alt="ReShoes Banjarbaru"
                    className="h-12 object-contain"
                  />
                </div>
              )}
              <pre className="whitespace-pre-wrap break-words leading-relaxed">
                {buildPlainTextReceipt(
                  receiptOrder,
                  receiptShoesOverride ?? state.shoes.filter((s) => s.orderId === receiptOrder.id),
                  state.printerSettings,
                  activeMember?.displayName ?? 'Kasir'
                )}
              </pre>
            </div>

            <div className="no-print space-y-3">
              <div className="text-xs font-bold text-slate-800">
                Pesan Kwitansi WhatsApp ({ORDER_PAYMENT_STATUS_LABELS[receiptOrder.paymentStatus]})
              </div>
              <textarea
                rows={11}
                value={waDraftBody}
                onChange={(e) => setWaDraftBody(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-xs text-slate-900 outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(waDraftBody);
                    showToast('Kwitansi WA disalin ke clipboard.', 'info');
                  }}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700"
                >
                  Salin Teks
                </button>
                {(() => {
                  const norm = normalizePhoneNumber(receiptOrder.customerPhone);
                  if (!norm) {
                    return (
                      <span className="text-xs font-semibold text-red-600">
                        Nomor HP pelanggan belum diisi / tidak valid.
                      </span>
                    );
                  }
                  return (
                    <a
                      href={buildWaMeUrl(norm, waDraftBody)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        recordWhatsAppLog({
                          eventKey: `${receiptOrder.id}_RECEIPT_POS`,
                          orderId: receiptOrder.id,
                          orderNumber: receiptOrder.orderNumber,
                          templateKey: 'RECEIPT_POS',
                          recipientPhone: norm,
                          messageBody: waDraftBody,
                          status: 'OPENED_IN_WHATSAPP',
                          isResend: false,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#167942] px-4 py-2 text-xs font-bold text-white"
                    >
                      <MessageCircle className="h-4 w-4" />
                      Kirim ke WhatsApp
                    </a>
                  );
                })()}
              </div>
            </div>
          </div>
        )}
      </PrintableDocumentModal>

      {/* Delete Confirmation Modal */}
      <ModalDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={`Hapus Order ${deleteTarget?.orderNumber ?? ''}?`}
        maxWidthClass="max-w-sm"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-xs text-[var(--text-secondary)]">
              Order milik <span className="font-bold">{deleteTarget.partnerName || deleteTarget.customerName}</span> beserta seluruh daftar sepatu dan tahapan kerjanya akan dihapus.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-xl border border-[var(--border-default)] px-3.5 py-2 text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  void deleteOrder(deleteTarget.id);
                  setDeleteTarget(null);
                }}
                className="rounded-xl bg-[var(--error)] px-4 py-2 text-xs font-bold text-white"
              >
                Ya, Hapus Order
              </button>
            </div>
          </div>
        )}
      </ModalDialog>

      <ShoeQrCodeModal shoe={qrShoe} onClose={() => setQrShoe(null)} />
      <FullScreenPhotoModal
        imageUrl={lightbox?.url ?? null}
        caption={lightbox?.caption}
        onClose={() => setLightbox(null)}
      />
    </div>
  );
};
