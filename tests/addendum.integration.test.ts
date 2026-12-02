import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { ProductionQueueEngine, QueueEngineError } from '../server/queueEngine.ts';
import { createDefaultOwnerTarget } from '../src/data/masterData.ts';
import { buildFinancialCharts, computeFullAnalytics } from '../src/domain/financialEngine.ts';
import { computeOperationalIntelligence } from '../src/domain/operationalEngine.ts';
import type { NewShoeInput, PosOrderBillingInput } from '../src/types/models.ts';
import { formatLiveCountdown } from '../src/utils/formatters.ts';

const SAMPLE_PHOTO =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function makeBilling(amount = 0, overrides: Partial<PosOrderBillingInput> = {}): PosOrderBillingInput {
  return {
    expressFeeRp: 0,
    deliveryFeeRp: 0,
    discountRp: 0,
    amountPaidRp: amount,
    paymentMethod: 'QRIS',
    orderSource: 'POS_COUNTER',
    ...overrides,
  };
}

function makeShoe(serviceCode: NewShoeInput['serviceCode'], posPriceRp = 120_000, brand = 'Nike'): NewShoeInput {
  return {
    brand,
    model: 'Air Force 1',
    color: 'White',
    material: 'Leather',
    serviceCode,
    initialConditionNotes: 'Test addendum',
    serviceCatalogCode: serviceCode === 'REGLUE' ? 'REGLUE_TOTAL' : `${serviceCode}_STD`,
    catalogDisplayName: serviceCode === 'REGLUE' ? 'Reglue Total' : serviceCode,
    financialCategory: serviceCode === 'DEEP_CLEAN' ? 'DEEP_CLEANING' : 'REPAIR_STRUCTURAL',
    posPriceRp,
    directMaterialCostRp: 20_000,
    inventoryUsageQty: 0,
  };
}

function completeWithPhotos(engine: ProductionQueueEngine, actorId: string, assignmentId: string) {
  const snap = engine.getFullSnapshot();
  const asg = snap.assignments.find((a) => a.id === assignmentId)!;
  if (asg.requirePhotoBefore) {
    engine.uploadWorkPhoto({ actorId, assignmentId, photoType: 'BEFORE', imageDataUrl: SAMPLE_PHOTO, fileSizeBytes: 128 });
  }
  if (asg.requirePhotoProcess) {
    engine.uploadWorkPhoto({ actorId, assignmentId, photoType: 'PROCESS', imageDataUrl: SAMPLE_PHOTO, fileSizeBytes: 128 });
  }
  if (asg.requirePhotoAfter) {
    engine.uploadWorkPhoto({ actorId, assignmentId, photoType: 'AFTER', imageDataUrl: SAMPLE_PHOTO, fileSizeBytes: 128 });
  }
  return engine.completeStageTask({ actorId, assignmentId, workNotes: 'Done SOP' });
}

test('ADDENDUM 1: Customer Retail vs Partner B2B pricing, sequential RSQ-001 queue codes, manual Rp0 DP & Payment Reversal', () => {
  const engine = new ProductionQueueEngine(':memory:');
  try {
    const cust = engine.upsertCustomer('acc_admin', {
      name: 'Rani Retail',
      phone: '081111222333',
      address: 'Banjarbaru',
    }).customer;

    const partner = engine.upsertPartner('acc_admin', {
      partnerName: 'Reseller Shoes Mart',
      contactPerson: 'Hendra B2B',
      phone: '082222333444',
      partnerType: 'RESELLER',
      paymentTerms: 'Tempo 7 Hari',
      pricingRules: [
        {
          id: 'rule_1',
          partnerId: 'mtr_temp',
          catalogCode: 'REGLUE_TOTAL',
          serviceName: 'Reglue Total',
          partnerPriceRp: 95_000,
        },
      ],
    }).partner;

    // Retail order with Rp0 manual DP
    const retailOrder = engine.createOrderWithShoes('acc_admin', {
      customerName: cust.name,
      customerPhone: cust.phone,
      deadlineHours: 48,
      shoes: [makeShoe('REGLUE', 125_000, 'Adidas')],
      billing: makeBilling(0, { entityType: 'CUSTOMER', customerId: cust.id }),
    });
    const retailShoes = retailOrder.snapshot.shoes.filter((s) => s.orderId === retailOrder.order.id);

    assert.equal(retailOrder.order.entityType, 'CUSTOMER');
    assert.equal(retailOrder.order.amountPaidRp, 0);
    assert.equal(retailOrder.order.paymentStatus, 'UNPAID');
    assert.equal(retailShoes[0].queueCode, 'RSQ-001');

    // DP exceeding totalBill must be rejected
    assert.throws(
      () =>
        engine.createOrderWithShoes('acc_admin', {
          customerName: 'Test Overpay',
          deadlineHours: 24,
          shoes: [makeShoe('DEEP_CLEAN', 50_000)],
          billing: makeBilling(75_000, { entityType: 'CUSTOMER' }),
        }),
      (err: unknown) => err instanceof QueueEngineError && err.statusCode === 400
    );

    // Partner order with custom catalog price resolved or verified
    const partnerOrder = engine.createOrderWithShoes('acc_admin', {
      customerName: partner.partnerName,
      deadlineHours: 72,
      shoes: [makeShoe('REGLUE', partner.pricingRules[0].partnerPriceRp, 'Vans')],
      billing: makeBilling(50_000, {
        entityType: 'PARTNER',
        partnerId: partner.id,
        partnerOrderNumber: 'PO-B2B-09',
      }),
    });
    const partnerShoes = partnerOrder.snapshot.shoes.filter((s) => s.orderId === partnerOrder.order.id);

    assert.equal(partnerOrder.order.entityType, 'PARTNER');
    assert.equal(partnerOrder.order.partnerId, partner.id);
    assert.equal(partnerOrder.order.totalBillRp, 95_000);
    assert.equal(partnerShoes[0].queueCode, 'RSQ-002');

    // Add partial payment + reverse payment preserves immutable history
    engine.recordPosPayment('acc_admin', partnerOrder.order.id, 45_000, 'Transfer Bank', 'Pelunasan');
    let snap = engine.getFullSnapshot();
    const updatedPartnerOrder = snap.orders.find((o) => o.id === partnerOrder.order.id)!;
    assert.equal(updatedPartnerOrder.amountPaidRp, 95_000);
    assert.equal(updatedPartnerOrder.paymentStatus, 'PAID');

    const txToReverse = snap.paymentTransactions.find((t) => t.orderId === partnerOrder.order.id && t.amountRp === 45_000)!;
    snap = engine.reverseOrderPayment({
      actorId: 'acc_owner',
      orderId: partnerOrder.order.id,
      transactionId: txToReverse.id,
      reason: 'Salah nominal transfer',
      mode: 'REVERSAL',
    });

    const afterRevOrder = snap.orders.find((o) => o.id === partnerOrder.order.id)!;
    const revTxs = snap.paymentTransactions.filter((t) => t.orderId === partnerOrder.order.id);
    assert.equal(afterRevOrder.amountPaidRp, 50_000);
    assert.equal(afterRevOrder.paymentStatus, 'PARTIAL');
    assert.equal(revTxs.length, 3);
    assert.ok(revTxs.some((t) => t.transactionType === 'REVERSAL' && t.amountRp === -45_000));
  } finally {
    engine.close();
  }
});

test('ADDENDUM 2: Reglue 3 stages + stageTransitionFlag + Pair inventory usage stock/HPP atomicity (no double deduction)', () => {
  const engine = new ProductionQueueEngine(':memory:');
  try {
    const orderRes = engine.createOrderWithShoes('acc_admin', {
      customerName: 'Budi Reglue',
      deadlineHours: 48,
      shoes: [makeShoe('REGLUE', 120_000)],
      billing: makeBilling(120_000),
    });

    let snap = orderRes.snapshot;
    const createdShoe = snap.shoes.find((s) => s.orderId === orderRes.order.id)!;
    const shoeId = createdShoe.id;
    const reglueStages = snap.assignments
      .filter((a) => a.shoeId === shoeId)
      .sort((a, b) => a.stageOrder - b.stageOrder);
    assert.deepEqual(
      reglueStages.map((s) => s.stageCode),
      ['BUFFING', 'BONDING', 'ASSEMBLING']
    );

    // Pair inventory usage lifecycle: RESERVED -> ISSUED -> CONSUMED -> RETURNED
    const invItem = snap.inventoryItems[0];
    const initialStock = invItem.currentStock;
    const initialMatCost = createdShoe.directMaterialCostRp;

    snap = engine.addPairInventoryUsage({
      actorId: 'acc_tek_01',
      shoeId,
      inventoryItemId: invItem.id,
      quantityUsed: 1,
      status: 'RESERVED',
      notes: 'Booking bahan untuk reglue',
    });
    assert.equal(snap.inventoryItems.find((i) => i.id === invItem.id)!.currentStock, initialStock);
    assert.equal(snap.shoes.find((s) => s.id === shoeId)!.directMaterialCostRp, initialMatCost);

    const usageId = snap.pairInventoryUsage[0].id;
    snap = engine.updatePairInventoryUsageStatus({ actorId: 'acc_tek_01', usageId, status: 'ISSUED' });
    assert.equal(snap.inventoryItems.find((i) => i.id === invItem.id)!.currentStock, initialStock - 1);
    assert.equal(snap.shoes.find((s) => s.id === shoeId)!.directMaterialCostRp, initialMatCost);

    // Transition ISSUED -> CONSUMED must NOT deduct stock a second time, and adds to shoe HPP
    snap = engine.updatePairInventoryUsageStatus({ actorId: 'acc_tek_01', usageId, status: 'CONSUMED' });
    assert.equal(snap.inventoryItems.find((i) => i.id === invItem.id)!.currentStock, initialStock - 1);
    assert.equal(
      snap.shoes.find((s) => s.id === shoeId)!.directMaterialCostRp,
      initialMatCost + invItem.unitCostRp
    );

    // Transition CONSUMED -> RETURNED restores stock and removes HPP
    snap = engine.updatePairInventoryUsageStatus({ actorId: 'acc_tek_01', usageId, status: 'RETURNED' });
    assert.equal(snap.inventoryItems.find((i) => i.id === invItem.id)!.currentStock, initialStock);
    assert.equal(snap.shoes.find((s) => s.id === shoeId)!.directMaterialCostRp, initialMatCost);

    // Complete stage 1 (Buffing) & approve QC -> sets stageTransitionFlag for Bonding; claim clears it
    const buffing = reglueStages[0];
    engine.claimStageTask({ actorId: 'acc_tek_01', assignmentId: buffing.id });
    engine.startStageTask({ actorId: 'acc_tek_01', assignmentId: buffing.id });
    const comp = completeWithPhotos(engine, 'acc_tek_01', buffing.id);
    if (!comp.autoApproved) {
      engine.qcDecision({ actorId: 'acc_admin', assignmentId: buffing.id, approved: true });
    }
    snap = engine.getFullSnapshot();
    assert.equal(snap.shoes.find((s) => s.id === shoeId)!.stageTransitionFlag, true);

    const bonding = snap.assignments.find((a) => a.shoeId === shoeId && a.stageCode === 'BONDING')!;
    snap = engine.claimStageTask({ actorId: 'acc_tek_01', assignmentId: bonding.id }).snapshot;
    assert.equal(snap.shoes.find((s) => s.id === shoeId)!.stageTransitionFlag, false);
  } finally {
    engine.close();
  }
});

test('ADDENDUM 3: Technician wage policies (TECHNICIAN_BASED, HYBRID), Hold approval RBAC + SLA toggle, Deadline audit, & 10 Financial Charts', () => {
  const engine = new ProductionQueueEngine(':memory:');
  try {
    const snap0 = engine.getFullSnapshot();
    const seniorTech = { ...snap0.technicians[0], level: 'SENIOR' as const, baseWageRateRp: 25_000 };
    const nextSettings = {
      ...snap0.settings,
      wagePolicyMethod: 'HYBRID' as const,
      hybridStageSharePct: 50,
      slaIncludeHoldTime: false,
    };
    engine.syncNonQueueCollections('acc_owner', {
      technicians: [seniorTech, ...snap0.technicians.slice(1)],
      settings: nextSettings,
    });

    const created = engine.createOrderWithShoes('acc_admin', {
      customerName: 'Dina Hybrid',
      deadlineHours: 24,
      shoes: [makeShoe('REGLUE', 150_000)],
      billing: makeBilling(150_000),
    });
    let snap = created.snapshot;
    const shoe = snap.shoes.find((s) => s.orderId === created.order.id)!;
    const buffing = snap.assignments.find((a) => a.shoeId === shoe.id && a.stageCode === 'BUFFING')!;

    // Update deadline creates audit log
    const newDeadline = shoe.deadlineMillis + 12 * 3_600_000;
    snap = engine.updateShoeDeadline({
      actorId: 'acc_admin',
      shoeId: shoe.id,
      deadlineMillis: newDeadline,
      reason: 'Pelanggan setuju perpanjang 12 jam',
    });
    assert.equal(snap.shoes.find((s) => s.id === shoe.id)!.deadlineMillis, newDeadline);
    assert.ok(snap.auditLogs.some((a) => a.action === 'UPDATE_SHOE_DEADLINE' && a.entityId === shoe.id));

    // Hold Request RBAC: technician submits request -> PENDING without setting shoe HOLD
    const holdReq = engine.requestHold({
      actorId: 'acc_tek_01',
      shoeId: shoe.id,
      reason: 'Menunggu stok outsole pengganti',
      requestedDurationMinutes: 120,
    }).request;
    snap = engine.getFullSnapshot();
    assert.equal(holdReq.status, 'PENDING');
    assert.equal(snap.shoes.find((s) => s.id === shoe.id)!.queueStatus, 'ACTIVE');

    // Technician cannot approve/reject hold requests (403)
    assert.throws(
      () => engine.reviewHoldRequest({ actorId: 'acc_tek_01', requestId: holdReq.id, decision: 'APPROVED' }),
      (err: unknown) => err instanceof QueueEngineError && err.statusCode === 403
    );

    // Manager who requested a hold cannot self-approve (403)
    const mgrReq = engine.requestHold({
      actorId: 'acc_admin',
      shoeId: shoe.id,
      reason: 'Self test',
      requestedDurationMinutes: 60,
    }).request;
    assert.throws(
      () => engine.reviewHoldRequest({ actorId: 'acc_admin', requestId: mgrReq.id, decision: 'APPROVED' }),
      (err: unknown) => err instanceof QueueEngineError && err.statusCode === 403
    );

    // Owner approves technician's hold request -> shoe becomes HOLD
    snap = engine.reviewHoldRequest({
      actorId: 'acc_owner',
      requestId: holdReq.id,
      decision: 'APPROVED',
      reviewNotes: 'Disetujui Owner',
    });
    assert.equal(snap.shoes.find((s) => s.id === shoe.id)!.queueStatus, 'HOLD');

    // Release hold via supervisorHoldRelease so stage can finish & check HYBRID wage snapshot
    snap = engine.supervisorHoldRelease({
      actorId: 'acc_owner',
      shoeId: shoe.id,
      queueStatus: 'ACTIVE',
      reason: 'Material siap',
    });
    engine.claimStageTask({ actorId: 'acc_tek_01', assignmentId: buffing.id, technicianId: seniorTech.id });
    engine.startStageTask({ actorId: 'acc_tek_01', assignmentId: buffing.id });
    const comp = completeWithPhotos(engine, 'acc_tek_01', buffing.id);
    if (!comp.autoApproved) {
      engine.qcDecision({ actorId: 'acc_admin', assignmentId: buffing.id, approved: true });
    }
    snap = engine.getFullSnapshot();
    const earning = snap.earnings.find((e) => e.assignmentId === buffing.id)!;
    const expectedBlended = Math.round(buffing.wageSnapshotRp * 0.5 + 25_000 * 0.5);
    assert.equal(earning.wageMethod, 'HYBRID');
    assert.equal(earning.technicianLevel, 'SENIOR');
    assert.equal(earning.amountRp, expectedBlended);

    // Financial analytics & all 10 SVG chart datasets + operational intelligence
    const analytics = computeFullAnalytics({
      orders: snap.orders,
      shoes: snap.shoes,
      earnings: snap.earnings,
      operatingExpenses: snap.operatingExpenses,
      otherEntries: snap.otherFinancialEntries,
      qcInspections: snap.qcInspections,
      inventoryItems: snap.inventoryItems,
      target: createDefaultOwnerTarget(),
      filter: 'THIS_MONTH',
    });
    const charts = buildFinancialCharts({
      analytics,
      operatingExpenses: snap.operatingExpenses,
      otherEntries: snap.otherFinancialEntries,
      paymentTransactions: snap.paymentTransactions,
      payrollPayments: snap.payrollPayments,
    });
    assert.equal(Object.keys(charts).length, 10);
    assert.ok(charts.arAging.length > 0);
    assert.ok(charts.hppComposition.length === 3);

    const opIntel = computeOperationalIntelligence({
      orders: snap.orders,
      shoes: snap.shoes,
      assignments: snap.assignments,
      technicians: snap.technicians,
      qcInspections: snap.qcInspections,
      earnings: snap.earnings,
      holdRequests: snap.holdRequests,
      reworkRecords: snap.reworkRecords,
      pairInventoryUsage: snap.pairInventoryUsage,
      settings: snap.settings,
      window: analytics.window,
    });
    assert.equal(opIntel.slaIncludeHoldTime, false);
    assert.ok(opIntel.narrative.descriptive.length > 10);
  } finally {
    engine.close();
  }
});

test('ADDENDUM 4: PostgreSQL Migration 005 idempotency and multi-workshop RLS on customers/partners/hold_requests', async () => {
  const m004 = fs.readFileSync(
    path.join(process.cwd(), 'supabase', 'migrations', '004_technician_production_queue_workflow.sql'),
    'utf8'
  );
  const m005 = fs.readFileSync(
    path.join(process.cwd(), 'supabase', 'migrations', '005_reshoes_banjarbaru_addendum.sql'),
    'utf8'
  );

  const db = new PGlite();
  try {
    await db.exec(m004);
    await db.exec(m005);
    await db.exec(m005); // verify idempotency

    const ALPHA_UID = '11111111-1111-4111-8111-111111111101';
    const BETA_UID = '22222222-2222-4222-8222-222222222201';
    await db.exec(`
      INSERT INTO public.workshop_members (id, workshop_id, uid, email, display_name, role) VALUES
        ('m_a', 'ws_alpha', '${ALPHA_UID}', 'a@alpha.id', 'Alpha', 'OWNER'),
        ('m_b', 'ws_beta',  '${BETA_UID}',  'b@beta.id',  'Beta',  'OWNER');
      INSERT INTO public.customers (id, workshop_id, customer_code, name, phone) VALUES
        ('c_a', 'ws_alpha', 'CUST-0001', 'Alpha Customer', '08111'),
        ('c_b', 'ws_beta',  'CUST-0001', 'Beta Customer',  '08222');
    `);

    const alphaVisible = await db.transaction(async (tx) => {
      await tx.exec(`SET LOCAL ROLE authenticated;`);
      await tx.query(`SELECT set_config('request.jwt.claim.sub', $1, true);`, [ALPHA_UID]);
      const res = await tx.query(`SELECT id, workshop_id FROM public.customers`);
      return res.rows as Array<{ id: string; workshop_id: string }>;
    });
    assert.equal(alphaVisible.length, 1);
    assert.equal(alphaVisible[0].id, 'c_a');
  } finally {
    await db.close();
  }
});

test('ADDENDUM 5: Day-based deadlines (Hari) and multi-service (2+ layanan) per shoe pair sequential workflow', () => {
  const engine = new ProductionQueueEngine(':memory:');
  try {
    const baseNow = new Date(2026, 5, 10, 10, 0, 0).getTime();
    const multiShoe: NewShoeInput = {
      brand: 'New Balance',
      model: '550',
      color: 'White/Green',
      material: 'Leather',
      serviceCode: 'DEEP_CLEAN',
      initialConditionNotes: 'Kotor + sol lepas',
      serviceCatalogCode: 'DEEP_CLEAN_STD',
      catalogDisplayName: 'Deep Cleaning Standard',
      financialCategory: 'DEEP_CLEANING',
      posPriceRp: 195_000,
      directMaterialCostRp: 35_000,
      inventoryUsageQty: 0,
      services: [
        {
          serviceCatalogCode: 'DEEP_CLEAN_STD',
          catalogDisplayName: 'Deep Cleaning Standard',
          serviceCode: 'DEEP_CLEAN',
          financialCategory: 'DEEP_CLEANING',
          posPriceRp: 75_000,
          directMaterialCostRp: 15_000,
        },
        {
          serviceCatalogCode: 'REGLUE_TOTAL',
          catalogDisplayName: 'Reglue Total',
          serviceCode: 'REGLUE',
          financialCategory: 'REPAIR_STRUCTURAL',
          posPriceRp: 120_000,
          directMaterialCostRp: 20_000,
        },
      ],
    };

    const created = engine.createOrderWithShoes('acc_admin', {
      customerName: 'Sari Multi Layanan',
      customerPhone: '081355667788',
      deadlineDays: 3,
      createdAtOverride: baseNow,
      shoes: [multiShoe],
      billing: makeBilling(100_000),
    });

    let snap = created.snapshot;
    const shoe = snap.shoes.find((s) => s.orderId === created.order.id)!;

    // Day-based deadline checks
    assert.equal(shoe.deadlineMillis, baseNow + 3 * 86_400_000);
    assert.equal(formatLiveCountdown(shoe.deadlineMillis, baseNow, 'ACTIVE').label, 'Sisa 3 hari');
    assert.equal(
      formatLiveCountdown(shoe.deadlineMillis, baseNow + 3 * 86_400_000 - 3_600_000, 'ACTIVE').label,
      'Deadline Hari Ini'
    );
    assert.equal(
      formatLiveCountdown(shoe.deadlineMillis, baseNow + 4 * 86_400_000 + 3_600_000, 'ACTIVE').label,
      'Overdue 1 hari'
    );

    // Multi-service totals & flattened sequential stages
    assert.equal(shoe.serviceName, 'Deep Cleaning Standard + Reglue Total');
    assert.equal(shoe.serviceLines?.length, 2);
    assert.equal(shoe.posPriceRp, 195_000);
    assert.equal(shoe.directMaterialCostRp, 35_000);
    assert.equal(created.order.totalBillRp, 195_000);

    const assignments = snap.assignments
      .filter((a) => a.shoeId === shoe.id)
      .sort((a, b) => a.stageOrder - b.stageOrder);
    assert.ok(assignments.length >= 4, `Expected combined stages >= 4, got ${assignments.length}`);
    assert.deepEqual(
      assignments.map((a) => a.stageOrder),
      assignments.map((_, idx) => idx)
    );
    assert.equal(assignments[0].status, 'READY');
    assert.ok(assignments.slice(1).every((a) => a.status === 'LOCKED'));

    // Walk sequentially through every stage across both services to completion
    for (let i = 0; i < assignments.length; i++) {
      snap = engine.getFullSnapshot();
      const current = snap.assignments
        .filter((a) => a.shoeId === shoe.id)
        .sort((a, b) => a.stageOrder - b.stageOrder)[i];
      assert.equal(current.status, 'READY');
      engine.claimStageTask({ actorId: 'acc_admin', assignmentId: current.id, technicianId: snap.technicians[0].id });
      engine.startStageTask({ actorId: 'acc_admin', assignmentId: current.id });
      const comp = completeWithPhotos(engine, 'acc_admin', current.id);
      if (!comp.autoApproved) {
        engine.qcDecision({ actorId: 'acc_admin', assignmentId: current.id, approved: true });
      }
    }

    snap = engine.getFullSnapshot();
    const doneShoe = snap.shoes.find((s) => s.id === shoe.id)!;
    const doneOrder = snap.orders.find((o) => o.id === created.order.id)!;
    assert.equal(doneShoe.status, 'COMPLETED');
    assert.equal(doneOrder.status, 'COMPLETED');
  } finally {
    engine.close();
  }
});

