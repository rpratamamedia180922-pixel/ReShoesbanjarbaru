import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  createDefaultOwnerTarget,
  createDefaultPrinterSettings,
  createDefaultServiceTemplates,
  createDefaultSystemSettings,
  createDefaultTechnicians,
  createDefaultWhatsAppTemplates,
  createDefaultWorkshopMembers,
  DEFAULT_INVENTORY_ITEMS,
  DEFAULT_TECHNICIAN_LEVEL_RATES_RP,
  RESHOES_MASTER_CATALOG,
} from '../src/data/masterData.ts';
import {
  APP_ROLE_LABELS,
  ArchiveBatch,
  AssignmentStatus,
  AuditLog,
  Customer,
  FinancialAdjustment,
  FinancialPeriodSnapshot,
  GoogleSyncLog,
  HoldRequest,
  InventoryItem,
  InventoryMovement,
  MasterServiceItem,
  NewShoeInput,
  OperatingExpense,
  Order,
  OrderEntityType,
  OrderPaymentStatus,
  OrderPhoto,
  OrderPhotoDocType,
  OrderStatus,
  OtherFinancialEntry,
  OwnerFinancialTarget,
  PairInventoryUsage,
  PairInventoryUsageStatus,
  Partner,
  PaymentTransaction,
  Payroll,
  PayrollPayment,
  PhotoType,
  PosOrderBillingInput,
  PrinterReceiptSettings,
  ProductionAuditLog,
  ProductionNotification,
  ProductionNotificationType,
  ProductionQueueOverride,
  QcInspection,
  ReworkDefectCategory,
  ReworkRecord,
  ServiceTemplate,
  Shoe,
  ShoeQueueStatus,
  ShoeServiceLine,
  ShoeStatus,
  StageProgressHistory,
  SystemSettings,
  Technician,
  TechnicianEarning,
  TechnicianLevelCode,
  WagePolicyMethod,
  WhatsAppMessageLog,
  WhatsAppTemplate,
  WorkAssignment,
  WorkPhoto,
  WorkshopInvite,
  WorkshopMember,
} from '../src/types/models.ts';
import {
  currentPeriodMonth,
  generateId,
  resolveInventoryItemIdForShoe,
} from '../src/utils/formatters.ts';

export interface ServerStateSnapshot {
  settings: SystemSettings;
  members: WorkshopMember[];
  invites: WorkshopInvite[];
  technicians: Technician[];
  templates: ServiceTemplate[];
  catalogItems: MasterServiceItem[];
  inventoryItems: InventoryItem[];
  inventoryMovements: InventoryMovement[];
  customers: Customer[];
  partners: Partner[];
  pairInventoryUsage: PairInventoryUsage[];
  paymentTransactions: PaymentTransaction[];
  holdRequests: HoldRequest[];
  reworkRecords: ReworkRecord[];
  googleSyncLogs: GoogleSyncLog[];
  orders: Order[];
  shoes: Shoe[];
  assignments: WorkAssignment[];
  workPhotos: WorkPhoto[];
  orderPhotos: OrderPhoto[];
  qcInspections: QcInspection[];
  earnings: TechnicianEarning[];
  payrolls: Payroll[];
  payrollPayments: PayrollPayment[];
  adjustments: FinancialAdjustment[];
  archiveBatches: ArchiveBatch[];
  auditLogs: AuditLog[];
  operatingExpenses: OperatingExpense[];
  otherFinancialEntries: OtherFinancialEntry[];
  ownerTarget: OwnerFinancialTarget;
  financialSnapshots: FinancialPeriodSnapshot[];
  printerSettings: PrinterReceiptSettings;
  whatsappTemplates: WhatsAppTemplate[];
  whatsappLogs: WhatsAppMessageLog[];
  stageHistory: StageProgressHistory[];
  notifications: ProductionNotification[];
  queueOverrides: ProductionQueueOverride[];
  productionAuditLogs: ProductionAuditLog[];
  serverTimestamp: number;
}

export class QueueEngineError extends Error {
  statusCode: number;
  code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

const MANAGER_ROLES = new Set(['OWNER', 'ADMIN', 'QC_INSPECTOR']);

export class ProductionQueueEngine {
  private db: DatabaseSync;

  constructor(dbFilePath?: string) {
    const targetPath =
      dbFilePath ??
      (process.env.RESHOES_DB_PATH || path.join(process.cwd(), 'data', 'reshoes_production.db'));
    if (targetPath !== ':memory:') {
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    }
    this.db = new DatabaseSync(targetPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
    this.seedDefaultsIfEmpty();
  }

  close(): void {
    this.db.close();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS app_kv (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        order_number TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL,
        status TEXT NOT NULL,
        archived INTEGER NOT NULL DEFAULT 0,
        data_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS shoes (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        shoe_code TEXT NOT NULL UNIQUE,
        service_code TEXT NOT NULL,
        global_queue_seq INTEGER NOT NULL,
        queue_status TEXT NOT NULL DEFAULT 'ACTIVE',
        archived INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        data_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_shoes_global_seq ON shoes(global_queue_seq ASC, created_at ASC);

      CREATE TABLE IF NOT EXISTS work_assignments (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        shoe_id TEXT NOT NULL REFERENCES shoes(id) ON DELETE CASCADE,
        service_code TEXT NOT NULL,
        stage_code TEXT NOT NULL,
        stage_queue_key TEXT NOT NULL,
        stage_order INTEGER NOT NULL,
        queue_number INTEGER NOT NULL,
        status TEXT NOT NULL,
        technician_id TEXT,
        archived INTEGER NOT NULL DEFAULT 0,
        deadline_millis INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        data_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_assignments_stage_fifo
        ON work_assignments(stage_queue_key, status, queue_number ASC, created_at ASC);
      CREATE INDEX IF NOT EXISTS idx_assignments_shoe_seq
        ON work_assignments(shoe_id, stage_order ASC);

      CREATE TABLE IF NOT EXISTS production_stage_history (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        shoe_id TEXT NOT NULL,
        assignment_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        data_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS production_queue_overrides (
        id TEXT PRIMARY KEY,
        work_order_id TEXT NOT NULL,
        stage_id TEXT NOT NULL,
        old_queue_number INTEGER NOT NULL,
        new_queue_number INTEGER NOT NULL,
        supervisor_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        data_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        work_order_id TEXT NOT NULL,
        notification_type TEXT NOT NULL,
        is_read INTEGER NOT NULL DEFAULT 0,
        idempotency_key TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        data_json TEXT NOT NULL,
        UNIQUE(user_id, idempotency_key)
      );
      CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at DESC);

      CREATE TABLE IF NOT EXISTS production_audit_logs (
        id TEXT PRIMARY KEY,
        actor_id TEXT NOT NULL,
        action TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        data_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS qc_inspections (
        id TEXT PRIMARY KEY,
        assignment_id TEXT NOT NULL,
        shoe_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        data_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS technician_earnings (
        id TEXT PRIMARY KEY,
        assignment_id TEXT NOT NULL UNIQUE,
        technician_id TEXT NOT NULL,
        period_month TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        data_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS idempotency_keys (
        key TEXT PRIMARY KEY,
        action TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        response_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);
  }

  private getKv<T>(key: string, fallback: T): T {
    const row = this.db.prepare('SELECT value_json FROM app_kv WHERE key = ?').get(key) as
      | { value_json: string }
      | undefined;
    if (!row) return fallback;
    try {
      return JSON.parse(row.value_json) as T;
    } catch {
      return fallback;
    }
  }

  private setKv(key: string, value: unknown, now = Date.now()): void {
    this.db
      .prepare(
        `INSERT INTO app_kv (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
      )
      .run(key, JSON.stringify(value), now);
  }

  private seedDefaultsIfEmpty(): void {
    const existing = this.db.prepare('SELECT value_json FROM app_kv WHERE key = ?').get('settings');
    if (existing) return;

    const now = Date.now();
    this.runTx(() => {
      this.setKv('settings', createDefaultSystemSettings(now), now);
      this.setKv('members', createDefaultWorkshopMembers(now), now);
      this.setKv('invites', [], now);
      this.setKv('technicians', createDefaultTechnicians(now), now);
      this.setKv('templates', createDefaultServiceTemplates(now), now);
      this.setKv('catalogItems', [...RESHOES_MASTER_CATALOG], now);
      this.setKv('inventoryItems', [...DEFAULT_INVENTORY_ITEMS], now);
      this.setKv('inventoryMovements', [], now);
      this.setKv('customers', [], now);
      this.setKv('partners', [], now);
      this.setKv('pairInventoryUsage', [], now);
      this.setKv('paymentTransactions', [], now);
      this.setKv('holdRequests', [], now);
      this.setKv('reworkRecords', [], now);
      this.setKv('googleSyncLogs', [], now);
      this.setKv('workPhotos', [], now);
      this.setKv('orderPhotos', [], now);
      this.setKv('payrolls', [], now);
      this.setKv('payrollPayments', [], now);
      this.setKv('adjustments', [], now);
      this.setKv('archiveBatches', [], now);
      this.setKv('auditLogs', [], now);
      this.setKv('operatingExpenses', [], now);
      this.setKv('otherFinancialEntries', [], now);
      this.setKv('ownerTarget', createDefaultOwnerTarget(now), now);
      this.setKv('financialSnapshots', [], now);
      this.setKv('printerSettings', createDefaultPrinterSettings(now), now);
      this.setKv('whatsappTemplates', createDefaultWhatsAppTemplates(now), now);
      this.setKv('whatsappLogs', [], now);
    });
  }

  private runTx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure
      }
      throw err;
    }
  }

  private requireActor(actorId?: string): WorkshopMember {
    if (!actorId) {
      throw new QueueEngineError(401, 'UNAUTHORIZED', 'Identitas pengguna aktif diperlukan.');
    }
    const members = this.getKv<WorkshopMember[]>('members', []);
    const actor = members.find((m) => m.id === actorId && m.active);
    if (!actor) {
      throw new QueueEngineError(403, 'FORBIDDEN', 'Akun tidak aktif atau tidak terdaftar di workshop.');
    }
    return actor;
  }

  private requireManager(actorId?: string): WorkshopMember {
    const actor = this.requireActor(actorId);
    if (!MANAGER_ROLES.has(actor.role)) {
      throw new QueueEngineError(403, 'FORBIDDEN_SUPERVISOR_ONLY', 'Aksi ini hanya diizinkan untuk Owner / Admin / QC Supervisor.');
    }
    return actor;
  }

  private requireAdminOrOwner(actorId?: string): WorkshopMember {
    const actor = this.requireActor(actorId);
    if (actor.role !== 'OWNER' && actor.role !== 'ADMIN') {
      throw new QueueEngineError(403, 'FORBIDDEN_OWNER_ADMIN_ONLY', 'Aksi ini hanya diizinkan untuk Owner atau Admin.');
    }
    return actor;
  }

  private getAllShoes(): Shoe[] {
    const rows = this.db
      .prepare('SELECT data_json FROM shoes ORDER BY global_queue_seq ASC, created_at ASC')
      .all() as Array<{ data_json: string }>;
    return rows.map((r) => JSON.parse(r.data_json) as Shoe);
  }

  private getAllAssignments(): WorkAssignment[] {
    const rows = this.db
      .prepare('SELECT data_json FROM work_assignments ORDER BY queue_number ASC, stage_order ASC, created_at ASC')
      .all() as Array<{ data_json: string }>;
    return rows.map((r) => JSON.parse(r.data_json) as WorkAssignment);
  }

  private saveOrder(order: Order): void {
    this.db
      .prepare(
        `INSERT INTO orders (id, order_number, created_at, status, archived, data_json)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           status = excluded.status,
           archived = excluded.archived,
           data_json = excluded.data_json`
      )
      .run(order.id, order.orderNumber, order.createdAt, order.status, order.archived ? 1 : 0, JSON.stringify(order));
  }

  private saveShoe(shoe: Shoe): void {
    this.db
      .prepare(
        `INSERT INTO shoes (id, order_id, shoe_code, service_code, global_queue_seq, queue_status, archived, created_at, data_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           global_queue_seq = excluded.global_queue_seq,
           queue_status = excluded.queue_status,
           archived = excluded.archived,
           data_json = excluded.data_json`
      )
      .run(
        shoe.id,
        shoe.orderId,
        shoe.shoeCode,
        shoe.serviceCode,
        shoe.globalQueueSeq ?? 1,
        shoe.queueStatus ?? 'ACTIVE',
        shoe.archived ? 1 : 0,
        shoe.createdAt,
        JSON.stringify(shoe)
      );
  }

  private saveAssignment(asg: WorkAssignment): void {
    const stageQueueKey = asg.stageQueueKey ?? `${asg.serviceCode}:${asg.stageCode}`;
    const enriched: WorkAssignment = {
      ...asg,
      stageQueueKey,
      queueNumber: asg.queueNumber ?? 1,
    };
    this.db
      .prepare(
        `INSERT INTO work_assignments (
           id, order_id, shoe_id, service_code, stage_code, stage_queue_key,
           stage_order, queue_number, status, technician_id, archived, deadline_millis, created_at, data_json
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           queue_number = excluded.queue_number,
           status = excluded.status,
           technician_id = excluded.technician_id,
           archived = excluded.archived,
           data_json = excluded.data_json`
      )
      .run(
        enriched.id,
        enriched.orderId,
        enriched.shoeId,
        enriched.serviceCode,
        enriched.stageCode,
        stageQueueKey,
        enriched.stageOrder,
        enriched.queueNumber ?? 1,
        enriched.status,
        enriched.technicianId ?? null,
        enriched.archived ? 1 : 0,
        enriched.deadlineMillis,
        enriched.createdAt,
        JSON.stringify(enriched)
      );
  }

  private insertStageHistory(entry: StageProgressHistory): void {
    this.db
      .prepare(
        `INSERT INTO production_stage_history (id, order_id, shoe_id, assignment_id, created_at, data_json)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(entry.id, entry.orderId, entry.shoeId, entry.assignmentId, entry.createdAt, JSON.stringify(entry));
  }

  private insertAuditLog(actor: WorkshopMember, action: string, entityType: string, entityId: string, details: string, extra?: {
    workOrderCode?: string | null;
    stageName?: string | null;
    oldValue?: string | null;
    newValue?: string | null;
    reason?: string | null;
  }): void {
    const now = Date.now();
    const pLog: ProductionAuditLog = {
      id: generateId('paud'),
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: actor.role,
      action,
      entityType,
      entityId,
      workOrderCode: extra?.workOrderCode ?? null,
      stageName: extra?.stageName ?? null,
      oldValue: extra?.oldValue ?? null,
      newValue: extra?.newValue ?? null,
      reason: extra?.reason ?? details,
      createdAt: now,
    };
    this.db
      .prepare(
        `INSERT INTO production_audit_logs (id, actor_id, action, entity_id, created_at, data_json)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(pLog.id, pLog.actorId, pLog.action, pLog.entityId, pLog.createdAt, JSON.stringify(pLog));

    const existing = this.getKv<AuditLog[]>('auditLogs', []);
    const legacyLog: AuditLog = {
      id: generateId('audit'),
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: actor.role,
      action,
      entityType,
      entityId,
      details,
      createdAt: now,
    };
    this.setKv('auditLogs', [legacyLog, ...existing].slice(0, 500), now);
  }

  private emitNotification(params: {
    userId: string;
    workOrderId: string;
    shoeCode: string;
    type: ProductionNotificationType;
    title: string;
    message: string;
    idempotencyKey: string;
    deepLinkScreen?: 'production_queue' | 'production_control_center' | 'qc' | 'tasks';
  }): void {
    const now = Date.now();
    const notif: ProductionNotification = {
      id: generateId('notif'),
      userId: params.userId,
      workOrderId: params.workOrderId,
      shoeCode: params.shoeCode,
      notificationType: params.type,
      title: params.title,
      message: params.message,
      isRead: false,
      idempotencyKey: params.idempotencyKey,
      deepLinkScreen: params.deepLinkScreen ?? 'production_queue',
      createdAt: now,
    };
    this.db
      .prepare(
        `INSERT OR IGNORE INTO notifications (id, user_id, work_order_id, notification_type, is_read, idempotency_key, created_at, data_json)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?)`
      )
      .run(notif.id, notif.userId, notif.workOrderId, notif.notificationType, notif.idempotencyKey, notif.createdAt, JSON.stringify(notif));
  }

  private notifyManagers(params: Omit<Parameters<ProductionQueueEngine['emitNotification']>[0], 'userId' | 'idempotencyKey'> & { keyPrefix: string }): void {
    const members = this.getKv<WorkshopMember[]>('members', []);
    members
      .filter((m) => m.active && MANAGER_ROLES.has(m.role))
      .forEach((m) => {
        this.emitNotification({
          ...params,
          userId: m.id,
          idempotencyKey: `${params.keyPrefix}:${m.id}`,
        });
      });
  }

  private notifyEligibleTechnicians(
    requiredSkill: string,
    params: Omit<Parameters<ProductionQueueEngine['emitNotification']>[0], 'userId' | 'idempotencyKey'> & { keyPrefix: string }
  ): void {
    const members = this.getKv<WorkshopMember[]>('members', []);
    const technicians = this.getKv<Technician[]>('technicians', []);
    const eligibleTechIds = new Set(
      technicians.filter((t) => t.active && t.skills.includes(requiredSkill as Technician['skills'][number])).map((t) => t.id)
    );
    members
      .filter((m) => m.active && m.role === 'TECHNICIAN' && (!m.linkedTechnicianId || eligibleTechIds.has(m.linkedTechnicianId)))
      .forEach((m) => {
        this.emitNotification({
          ...params,
          userId: m.id,
          idempotencyKey: `${params.keyPrefix}:${m.id}`,
        });
      });
  }

  /**
   * Core server-side FIFO Stage Queue recomputation.
   * For each independent Stage Queue (serviceCode:stageCode):
   * - Orders all unassigned tasks whose prior stage is APPROVED (status WAITING or READY)
   *   and whose parent Shoe is ACTIVE (not HOLD or BLOCKED) by (queueNumber ASC, createdAt ASC, shoeCode ASC).
   * - Strictly marks ONLY the head-of-line unassigned eligible item as READY ("AMBIL ANTREAN")
   *   and every subsequent unassigned eligible item behind it as WAITING ("Menunggu Giliran").
   * - Sends an idempotent TECHNICIAN_TURN notification when a task newly becomes READY.
   */
  private recomputeAllStageQueues(targetStageQueueKey?: string): void {
    const now = Date.now();
    const shoes = this.getAllShoes();
    const shoeMap = new Map(shoes.map((s) => [s.id, s]));
    const assignments = this.getAllAssignments();

    const byShoe = new Map<string, WorkAssignment[]>();
    assignments.forEach((a) => {
      const list = byShoe.get(a.shoeId) ?? [];
      list.push(a);
      byShoe.set(a.shoeId, list);
    });

    const stageGroups = new Map<string, WorkAssignment[]>();
    assignments.forEach((a) => {
      if (a.archived) return;
      const key = a.stageQueueKey ?? `${a.serviceCode}:${a.stageCode}`;
      if (targetStageQueueKey && key !== targetStageQueueKey) return;
      const list = stageGroups.get(key) ?? [];
      list.push(a);
      stageGroups.set(key, list);
    });

    stageGroups.forEach((groupTasks, queueKey) => {
      const eligibleUnassigned: WorkAssignment[] = [];

      for (const task of groupTasks) {
        if (task.status !== 'WAITING' && task.status !== 'READY') continue;
        const shoe = shoeMap.get(task.shoeId);
        if (!shoe || shoe.archived) continue;
        const qStatus: ShoeQueueStatus = shoe.queueStatus ?? 'ACTIVE';
        if (qStatus !== 'ACTIVE') {
          if (task.status === 'READY') {
            this.saveAssignment({ ...task, status: 'WAITING', updatedAt: now });
          }
          continue;
        }
        const shoeTasks = (byShoe.get(task.shoeId) ?? []).sort((x, y) => x.stageOrder - y.stageOrder);
        const priorIncomplete = shoeTasks.some((p) => p.stageOrder < task.stageOrder && p.status !== 'APPROVED');
        if (priorIncomplete) {
          this.saveAssignment({ ...task, status: 'LOCKED', updatedAt: now });
          continue;
        }
        eligibleUnassigned.push(task);
      }

      eligibleUnassigned.sort((a, b) => {
        const qa = a.queueNumber ?? 999999;
        const qb = b.queueNumber ?? 999999;
        if (qa !== qb) return qa - qb;
        const sa = shoeMap.get(a.shoeId)?.globalQueueSeq ?? 999999;
        const sb = shoeMap.get(b.shoeId)?.globalQueueSeq ?? 999999;
        if (sa !== sb) return sa - sb;
        if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
        return a.shoeCode.localeCompare(b.shoeCode);
      });

      eligibleUnassigned.forEach((task, idx) => {
        const desiredStatus: AssignmentStatus = idx === 0 ? 'READY' : 'WAITING';
        if (task.status !== desiredStatus) {
          const updated: WorkAssignment = { ...task, status: desiredStatus, updatedAt: now };
          this.saveAssignment(updated);
          if (desiredStatus === 'READY') {
            this.notifyEligibleTechnicians(task.requiredSkill, {
              workOrderId: task.shoeId,
              shoeCode: task.shoeCode,
              type: 'TECHNICIAN_TURN',
              title: 'Giliran Antrean Tersedia',
              message: `Order berikutnya sudah tersedia untuk Anda: ${task.shoeCode} (${task.stageName} · ${task.serviceName}).`,
              keyPrefix: `turn:${queueKey}:${task.id}:${task.queueNumber ?? 1}`,
              deepLinkScreen: 'production_queue',
            });
          }
        }
      });
    });
  }

  getFullSnapshot(): ServerStateSnapshot {
    const orders = (this.db.prepare('SELECT data_json FROM orders ORDER BY created_at DESC').all() as Array<{ data_json: string }>).map(
      (r) => JSON.parse(r.data_json) as Order
    );
    const shoes = this.getAllShoes();
    const assignments = this.getAllAssignments();
    const stageHistory = (
      this.db.prepare('SELECT data_json FROM production_stage_history ORDER BY created_at DESC LIMIT 400').all() as Array<{ data_json: string }>
    ).map((r) => JSON.parse(r.data_json) as StageProgressHistory);
    const queueOverrides = (
      this.db.prepare('SELECT data_json FROM production_queue_overrides ORDER BY created_at DESC LIMIT 200').all() as Array<{ data_json: string }>
    ).map((r) => JSON.parse(r.data_json) as ProductionQueueOverride);
    const notifications = (
      this.db.prepare('SELECT data_json FROM notifications ORDER BY created_at DESC LIMIT 300').all() as Array<{ data_json: string }>
    ).map((r) => JSON.parse(r.data_json) as ProductionNotification);
    const productionAuditLogs = (
      this.db.prepare('SELECT data_json FROM production_audit_logs ORDER BY created_at DESC LIMIT 300').all() as Array<{ data_json: string }>
    ).map((r) => JSON.parse(r.data_json) as ProductionAuditLog);
    const qcInspections = (
      this.db.prepare('SELECT data_json FROM qc_inspections ORDER BY created_at DESC LIMIT 400').all() as Array<{ data_json: string }>
    ).map((r) => JSON.parse(r.data_json) as QcInspection);
    const earnings = (
      this.db.prepare('SELECT data_json FROM technician_earnings ORDER BY created_at DESC').all() as Array<{ data_json: string }>
    ).map((r) => JSON.parse(r.data_json) as TechnicianEarning);

    const now = Date.now();
    return {
      settings: this.getKv('settings', createDefaultSystemSettings(now)),
      members: this.getKv('members', createDefaultWorkshopMembers(now)),
      invites: this.getKv('invites', []),
      technicians: this.getKv('technicians', createDefaultTechnicians(now)),
      templates: this.getKv('templates', createDefaultServiceTemplates(now)),
      catalogItems: this.getKv('catalogItems', [...RESHOES_MASTER_CATALOG]),
      inventoryItems: this.getKv('inventoryItems', [...DEFAULT_INVENTORY_ITEMS]),
      inventoryMovements: this.getKv('inventoryMovements', []),
      customers: this.getKv('customers', []),
      partners: this.getKv('partners', []),
      pairInventoryUsage: this.getKv('pairInventoryUsage', []),
      paymentTransactions: this.getKv('paymentTransactions', []),
      holdRequests: this.getKv('holdRequests', []),
      reworkRecords: this.getKv('reworkRecords', []),
      googleSyncLogs: this.getKv('googleSyncLogs', []),
      orders,
      shoes,
      assignments,
      workPhotos: this.getKv('workPhotos', []),
      orderPhotos: this.getKv('orderPhotos', []),
      qcInspections,
      earnings,
      payrolls: this.getKv('payrolls', []),
      payrollPayments: this.getKv('payrollPayments', []),
      adjustments: this.getKv('adjustments', []),
      archiveBatches: this.getKv('archiveBatches', []),
      auditLogs: this.getKv('auditLogs', []),
      operatingExpenses: this.getKv('operatingExpenses', []),
      otherFinancialEntries: this.getKv('otherFinancialEntries', []),
      ownerTarget: this.getKv('ownerTarget', createDefaultOwnerTarget(now)),
      financialSnapshots: this.getKv('financialSnapshots', []),
      printerSettings: this.getKv('printerSettings', createDefaultPrinterSettings(now)),
      whatsappTemplates: this.getKv('whatsappTemplates', createDefaultWhatsAppTemplates(now)),
      whatsappLogs: this.getKv('whatsappLogs', []),
      stageHistory,
      notifications,
      queueOverrides,
      productionAuditLogs,
      serverTimestamp: now,
    };
  }

  /**
   * Synchronizes non-queue KV collections (inventory, payrolls, opex, templates, catalog, settings, members)
   * without overwriting server-authoritative queue/production tables.
   */
  syncNonQueueCollections(
    actorId: string | undefined,
    patch: Partial<ServerStateSnapshot>,
    auditEntry?: { action: string; entityType: string; entityId: string; details: string }
  ): ServerStateSnapshot {
    const actor = this.requireActor(actorId);
    const kvKeys: Array<keyof ServerStateSnapshot> = [
      'settings',
      'members',
      'invites',
      'technicians',
      'templates',
      'catalogItems',
      'inventoryItems',
      'inventoryMovements',
      'customers',
      'partners',
      'pairInventoryUsage',
      'paymentTransactions',
      'holdRequests',
      'reworkRecords',
      'googleSyncLogs',
      'workPhotos',
      'orderPhotos',
      'payrolls',
      'payrollPayments',
      'adjustments',
      'archiveBatches',
      'auditLogs',
      'operatingExpenses',
      'otherFinancialEntries',
      'ownerTarget',
      'financialSnapshots',
      'printerSettings',
      'whatsappTemplates',
      'whatsappLogs',
    ];
    this.runTx(() => {
      const now = Date.now();
      kvKeys.forEach((k) => {
        if (patch[k] !== undefined) {
          this.setKv(k, patch[k], now);
        }
      });
      if (auditEntry && auditEntry.action && auditEntry.entityType) {
        this.insertAuditLog(actor, auditEntry.action, auditEntry.entityType, auditEntry.entityId, auditEntry.details);
      }
    });
    return this.getFullSnapshot();
  }

  createOrderWithShoes(
    actorId: string | undefined,
    params: {
      customerName: string;
      customerPhone?: string;
      notes?: string;
      deadlineHours?: number;
      deadlineDays?: number;
      deadlineMillis?: number;
      createdAtOverride?: number;
      shoes: NewShoeInput[];
      billing: PosOrderBillingInput;
      initialPhotos?: Array<{
        dataUrl: string;
        sizeBytes: number;
        docType: OrderPhotoDocType;
        caption?: string;
        targetShoeIndex?: number | null;
        isPrimary?: boolean;
      }>;
    }
  ): { order: Order; snapshot: ServerStateSnapshot } {
    const actor = this.requireManager(actorId);
    if (!params.customerName.trim() || params.shoes.length === 0) {
      throw new QueueEngineError(400, 'INVALID_ORDER', 'Nama pelanggan / mitra dan minimal 1 pasang sepatu wajib diisi.');
    }

    const normalizedShoeLines = (shoeInput: NewShoeInput): ShoeServiceLine[] => {
      if (shoeInput.services && shoeInput.services.length > 0) {
        return shoeInput.services.map((line) => ({
          id: line.id,
          serviceCatalogCode: line.serviceCatalogCode,
          catalogDisplayName: line.catalogDisplayName,
          serviceCode: line.serviceCode,
          financialCategory: line.financialCategory,
          posPriceRp: Math.max(0, Number(line.posPriceRp) || 0),
          directMaterialCostRp: Math.max(0, Number(line.directMaterialCostRp) || 0),
          otherDirectCostRp: Math.max(0, Number(line.otherDirectCostRp) || 0),
          linkedInventoryItemId: line.linkedInventoryItemId ?? null,
          inventoryUsageQty: Math.max(0, Number(line.inventoryUsageQty) || 0),
        }));
      }
      return [
        {
          serviceCatalogCode: shoeInput.serviceCatalogCode,
          catalogDisplayName: shoeInput.catalogDisplayName,
          serviceCode: shoeInput.serviceCode,
          financialCategory: shoeInput.financialCategory,
          posPriceRp: Math.max(0, Number(shoeInput.posPriceRp) || 0),
          directMaterialCostRp: Math.max(0, Number(shoeInput.directMaterialCostRp) || 0),
          otherDirectCostRp: Math.max(0, Number(shoeInput.otherDirectCostRp) || 0),
          linkedInventoryItemId: shoeInput.linkedInventoryItemId ?? null,
          inventoryUsageQty: Math.max(0, Number(shoeInput.inventoryUsageQty) || 0),
        },
      ];
    };

    return this.runTx(() => {
      const now = params.createdAtOverride ?? Date.now();
      const settings = this.getKv<SystemSettings>('settings', createDefaultSystemSettings(now));
      const templates = this.getKv<ServiceTemplate[]>('templates', createDefaultServiceTemplates(now));
      const catalogItems = this.getKv<MasterServiceItem[]>('catalogItems', [...RESHOES_MASTER_CATALOG]);
      const inventoryItems = this.getKv<InventoryItem[]>('inventoryItems', [...DEFAULT_INVENTORY_ITEMS]);
      const inventoryMovements = this.getKv<InventoryMovement[]>('inventoryMovements', []);
      const orderPhotos = this.getKv<OrderPhoto[]>('orderPhotos', []);
      const customers = this.getKv<Customer[]>('customers', []);
      const partners = this.getKv<Partner[]>('partners', []);
      const pairUsages = this.getKv<PairInventoryUsage[]>('pairInventoryUsage', []);
      const paymentTxs = this.getKv<PaymentTransaction[]>('paymentTransactions', []);

      const entityType: OrderEntityType = params.billing.entityType === 'PARTNER' ? 'PARTNER' : 'CUSTOMER';
      let resolvedPartner: Partner | undefined;
      let resolvedCustomerId: string | null = params.billing.customerId ?? null;
      let resolvedPartnerId: string | null = params.billing.partnerId ?? null;

      if (entityType === 'PARTNER') {
        resolvedPartner =
          partners.find((p) => p.id === resolvedPartnerId) ??
          partners.find((p) => p.partnerName.toLowerCase() === params.customerName.trim().toLowerCase());
        resolvedPartnerId = resolvedPartner?.id ?? resolvedPartnerId;
        resolvedCustomerId = null; // Strict Customer vs Partner isolation
      }

      const nextSeq = settings.orderSequence + 1;
      const orderNumber = `ORD-${String(nextSeq).padStart(4, '0')}`;
      const orderId = generateId('ord');
      const effectiveHours =
        params.deadlineDays && params.deadlineDays > 0
          ? params.deadlineDays * 24
          : Math.max(1, params.deadlineHours ?? 48);
      const deadlineMillis = params.deadlineMillis ?? now + effectiveHours * 3_600_000;

      const subtotal = params.shoes.reduce(
        (a, s) => a + normalizedShoeLines(s).reduce((sum, l) => sum + Math.max(0, l.posPriceRp), 0),
        0
      );
      const totalBill = Math.max(
        0,
        subtotal + Math.max(0, params.billing.expressFeeRp) + Math.max(0, params.billing.deliveryFeeRp) - Math.max(0, params.billing.discountRp)
      );
      const paid = Math.max(0, params.billing.amountPaidRp);
      if (paid > totalBill && totalBill > 0) {
        throw new QueueEngineError(400, 'PAYMENT_EXCEEDS_BALANCE', 'Nominal DP / pembayaran tidak boleh melebihi total tagihan.');
      }
      const paymentStatus: OrderPaymentStatus = paid <= 0 ? 'UNPAID' : paid >= totalBill ? 'PAID' : 'DP';
      const displayName = resolvedPartner?.partnerName ?? params.customerName.trim();
      const displayPhone = params.customerPhone?.trim() || resolvedPartner?.phone || null;

      // Update Customer DB (only when entityType === 'CUSTOMER')
      let nextCustomers = [...customers];
      if (entityType === 'CUSTOMER') {
        const cleanPhone = (params.customerPhone ?? '').trim();
        const existingIdx = nextCustomers.findIndex(
          (c) =>
            (resolvedCustomerId && c.id === resolvedCustomerId) ||
            (cleanPhone && c.phone === cleanPhone && c.name.toLowerCase() === displayName.toLowerCase()) ||
            (!cleanPhone && c.name.toLowerCase() === displayName.toLowerCase())
        );
        if (existingIdx >= 0) {
          const cur = nextCustomers[existingIdx];
          const totalOrders = cur.totalOrders + 1;
          const totalPairs = cur.totalPairs + params.shoes.length;
          const totalSpentRp = cur.totalSpentRp + totalBill;
          const nextSeg =
            cur.segment === 'VIP' || totalSpentRp >= 1_500_000 ? 'VIP' : totalOrders >= 2 ? 'REPEAT' : cur.segment;
          nextCustomers[existingIdx] = {
            ...cur,
            phone: cleanPhone || cur.phone,
            firstTxAt: cur.firstTxAt ?? now,
            lastTxAt: now,
            totalOrders,
            totalPairs,
            totalSpentRp,
            segment: nextSeg,
            updatedAt: now,
          };
          resolvedCustomerId = cur.id;
        } else {
          const newCustId = resolvedCustomerId || generateId('cust');
          const custCode = `CUST-${String(nextCustomers.length + 1).padStart(4, '0')}`;
          nextCustomers = [
            {
              id: newCustId,
              customerCode: custCode,
              name: displayName,
              phone: cleanPhone,
              address: null,
              firstTxAt: now,
              lastTxAt: now,
              totalOrders: 1,
              totalPairs: params.shoes.length,
              totalSpentRp: totalBill,
              segment: totalBill >= 1_500_000 ? 'VIP' : 'NEW',
              notes: null,
              createdAt: now,
              updatedAt: now,
            },
            ...nextCustomers,
          ];
          resolvedCustomerId = newCustId;
        }
      }

      const newOrder: Order = {
        id: orderId,
        orderNumber,
        entityType,
        customerId: resolvedCustomerId,
        partnerId: resolvedPartnerId,
        partnerName: resolvedPartner?.partnerName ?? (entityType === 'PARTNER' ? displayName : null),
        partnerOrderNumber: params.billing.partnerOrderNumber?.trim() || (entityType === 'PARTNER' ? `MTR-${orderNumber}` : null),
        customerName: displayName,
        customerPhone: displayPhone,
        notes: params.notes?.trim() || null,
        status: 'OPEN',
        totalShoes: params.shoes.length,
        archived: false,
        archiveBatchId: null,
        deadlineMillis,
        createdAt: now,
        updatedAt: now,
        posSubtotalRp: subtotal,
        expressFeeRp: Math.max(0, params.billing.expressFeeRp),
        deliveryFeeRp: Math.max(0, params.billing.deliveryFeeRp),
        discountRp: Math.max(0, params.billing.discountRp),
        otherDirectCostRp: Math.max(0, params.billing.otherDirectCostRp ?? 0),
        totalBillRp: totalBill,
        downPaymentRp: paid,
        amountPaidRp: paid,
        paymentStatus,
        paymentMethod: params.billing.paymentMethod,
        orderSource:
          entityType === 'PARTNER' && params.billing.orderSource === 'POS_COUNTER'
            ? 'B2B'
            : params.billing.orderSource,
        recognizedAtMillis: null,
      };
      this.saveOrder(newOrder);

      const nextPaymentTxs = [...paymentTxs];
      if (paid > 0) {
        nextPaymentTxs.unshift({
          id: generateId('ptx'),
          orderId,
          orderNumber,
          entityType,
          customerId: resolvedCustomerId,
          partnerId: resolvedPartnerId,
          transactionType: paid >= totalBill ? 'PAYMENT' : 'DP',
          amountRp: paid,
          method: params.billing.paymentMethod || 'Tunai',
          paymentDateMillis: now,
          notes: params.billing.paymentNotes?.trim() || (paid >= totalBill ? 'Pelunasan saat order masuk' : 'DP awal manual'),
          reversedTransactionId: null,
          actorId: actor.id,
          actorName: actor.displayName,
          createdAt: now,
        });
      }

      const maxGlobalRow = this.db.prepare('SELECT COALESCE(MAX(global_queue_seq), 0) AS max_seq FROM shoes').get() as {
        max_seq: number;
      };
      let nextGlobalSeq = maxGlobalRow.max_seq;
      let nextQueueCounter = Math.max(settings.queueSequenceCounter ?? 0, nextGlobalSeq);

      const createdShoes: Shoe[] = [];
      const newMovements: InventoryMovement[] = [];
      const newPairUsages: PairInventoryUsage[] = [];
      const updatedInventory = [...inventoryItems];
      const stageQueueKeysToRecompute = new Set<string>();

      params.shoes.forEach((shoeInput, idx) => {
        nextGlobalSeq += 1;
        nextQueueCounter += 1;
        const shoeId = generateId('shoe');
        const shoeCode = `SH-${String(nextSeq).padStart(4, '0')}-${String(idx + 1).padStart(2, '0')}`;
        const queueCode = `RSQ-${String(nextQueueCounter).padStart(3, '0')}`;
        const shoeDeadlineMillis =
          shoeInput.deadlineMillis ??
          (shoeInput.deadlineDays && shoeInput.deadlineDays > 0
            ? now + shoeInput.deadlineDays * 86_400_000
            : deadlineMillis);

        const serviceLines = normalizedShoeLines(shoeInput);
        const primaryLine = serviceLines[0];
        const primaryTpl =
          templates.find((t) => t.code === primaryLine.serviceCode && t.active) ??
          templates.find((t) => t.code === primaryLine.serviceCode) ??
          templates[0];

        const flattenedStages: Array<{
          line: ShoeServiceLine;
          displayServiceName: string;
          stg: ServiceTemplate['stageConfigs'][number];
        }> = [];
        const lineNames: string[] = [];

        serviceLines.forEach((line) => {
          const tpl =
            templates.find((t) => t.code === line.serviceCode && t.active) ??
            templates.find((t) => t.code === line.serviceCode) ??
            templates[0];
          const displayServiceName = line.catalogDisplayName?.trim() || tpl.name;
          lineNames.push(displayServiceName);
          const activeStages = [...tpl.stageConfigs]
            .filter((s) => s.active)
            .sort((a, b) => a.orderIndex - b.orderIndex);
          activeStages.forEach((stg) => {
            flattenedStages.push({ line, displayServiceName, stg });
          });
        });

        const combinedServiceName = lineNames.join(' + ');
        const shoePosPriceRp = serviceLines.reduce((sum, l) => sum + Math.max(0, l.posPriceRp), 0);
        const shoeMaterialCostRp = serviceLines.reduce((sum, l) => sum + Math.max(0, l.directMaterialCostRp), 0);
        const shoeOtherCostRp = serviceLines.reduce((sum, l) => sum + Math.max(0, l.otherDirectCostRp ?? 0), 0);

        const shoe: Shoe = {
          id: shoeId,
          orderId,
          orderNumber,
          shoeCode,
          queueCode,
          entityType,
          customerId: resolvedCustomerId,
          partnerId: resolvedPartnerId,
          partnerName: newOrder.partnerName ?? null,
          customerName: newOrder.customerName,
          brand: shoeInput.brand.trim(),
          model: shoeInput.model.trim() || null,
          color: shoeInput.color.trim() || null,
          material: shoeInput.material.trim() || null,
          serviceCode: primaryLine.serviceCode,
          serviceName: combinedServiceName,
          serviceLines,
          templateId: primaryTpl.id,
          templateVersion: primaryTpl.version,
          initialConditionNotes: shoeInput.initialConditionNotes.trim() || null,
          qrPayload: `RESHOES|${orderNumber}|${shoeCode}|${queueCode}|${shoeId}`,
          status: 'WAITING',
          currentStageIndex: 0,
          totalStages: Math.max(1, flattenedStages.length),
          archived: false,
          archiveBatchId: null,
          deadlineMillis: shoeDeadlineMillis,
          createdAt: now,
          updatedAt: now,
          serviceCatalogCode: primaryLine.serviceCatalogCode,
          financialCategory: primaryLine.financialCategory,
          posPriceRp: shoePosPriceRp,
          directMaterialCostRp: shoeMaterialCostRp,
          otherDirectCostRp: shoeOtherCostRp,
          recognizedRevenueAtMillis: null,
          globalQueueSeq: nextGlobalSeq,
          queueStatus: 'ACTIVE',
          holdReason: null,
          heldById: null,
          heldAtMillis: null,
          stageTransitionFlag: false,
          lastStageTransitionAtMillis: null,
          isExpressPriority: params.billing.expressFeeRp > 0,
          priorityReason: params.billing.expressFeeRp > 0 ? 'Express Order' : null,
        };
        this.saveShoe(shoe);
        createdShoes.push(shoe);

        flattenedStages.forEach(({ line, displayServiceName, stg }, flatIdx) => {
          const stageQueueKey = `${line.serviceCode}:${stg.stageCode}`;
          stageQueueKeysToRecompute.add(stageQueueKey);

          const maxQRow = this.db
            .prepare('SELECT COALESCE(MAX(queue_number), 0) AS max_q FROM work_assignments WHERE stage_queue_key = ? AND archived = 0')
            .get(stageQueueKey) as { max_q: number };
          const queueNumber = maxQRow.max_q + 1;

          const asg: WorkAssignment = {
            id: generateId('asg'),
            orderId,
            orderNumber,
            shoeId,
            shoeCode,
            shoeSummary: `${shoe.brand}${shoe.model ? ` ${shoe.model}` : ''} (${shoe.color || '-'})`,
            serviceCode: line.serviceCode,
            serviceName: displayServiceName,
            stageCode: stg.stageCode,
            stageName: serviceLines.length > 1 ? `${stg.name} (${displayServiceName})` : stg.name,
            stageOrder: flatIdx,
            requiredSkill: stg.requiredSkill,
            estimatedMinutes: stg.estimatedMinutes,
            wageSnapshotRp: stg.tariffRp,
            requireQc: stg.requireQc,
            requirePhotoBefore: stg.requirePhotoBefore,
            requirePhotoProcess: stg.requirePhotoProcess,
            requirePhotoAfter: stg.requirePhotoAfter,
            status: flatIdx === 0 ? 'WAITING' : 'LOCKED',
            technicianId: null,
            technicianName: null,
            assignedToAccountId: null,
            workNotes: null,
            qcRejectionReason: null,
            reworkCount: 0,
            photoCount: 0,
            archived: false,
            archiveBatchId: null,
            deadlineMillis: shoeDeadlineMillis,
            queueNumber,
            stageQueueKey,
            claimedAtMillis: null,
            startedAtMillis: null,
            completedAtMillis: null,
            approvedAtMillis: null,
            createdAt: now,
            updatedAt: now,
          };
          this.saveAssignment(asg);
        });

        this.notifyManagers({
          workOrderId: shoe.id,
          shoeCode: shoe.shoeCode,
          type: 'NEW_ORDER',
          title: 'Order Baru Masuk Antrean',
          message: `Antrean ${queueCode} (${shoe.shoeCode} · ${shoe.serviceName}) masuk ke antrean produksi.`,
          keyPrefix: `new_order:${shoe.id}`,
          deepLinkScreen: 'production_control_center',
        });

        serviceLines.forEach((line) => {
          const invId = resolveInventoryItemIdForShoe(line, catalogItems);
          if (invId) {
            const qty = Math.max(1, line.inventoryUsageQty || 1);
            const itemIdx = updatedInventory.findIndex((i) => i.id === invId);
            if (itemIdx >= 0) {
              const target = updatedInventory[itemIdx];
              const before = target.currentStock;
              const after = before - qty;
              updatedInventory[itemIdx] = { ...target, currentStock: after, updatedAt: now };
              newMovements.push({
                id: generateId('mov'),
                itemId: target.id,
                itemName: target.name,
                movementType: 'STOCK_OUT_ORDER',
                quantityDelta: -qty,
                stockBefore: before,
                stockAfter: after,
                unitCostRp: target.unitCostRp,
                referenceOrderId: orderId,
                referenceOrderNumber: orderNumber,
                referenceShoeCode: shoeCode,
                notes: `Pemakaian otomatis order ${orderNumber} (${shoeCode} - ${line.catalogDisplayName})`,
                actorUid: actor.id,
                actorName: actor.displayName,
                createdAt: now,
              });
              newPairUsages.push({
                id: generateId('piu'),
                orderId,
                orderNumber,
                shoeId,
                shoeCode,
                inventoryItemId: target.id,
                inventoryItemName: target.name,
                unit: target.unit,
                quantityUsed: qty,
                unitCostRp: target.unitCostRp,
                totalCostRp: qty * target.unitCostRp,
                stockBefore: before,
                stockAfter: after,
                status: 'CONSUMED',
                notes: `Otomatis dari layanan ${line.catalogDisplayName}`,
                actorId: actor.id,
                actorName: actor.displayName,
                createdAt: now,
                updatedAt: now,
              });
            }
          }
        });
      });

      const createdOrderPhotos: OrderPhoto[] = [];
      if (params.initialPhotos?.length) {
        params.initialPhotos.forEach((p, idx) => {
          const targetShoe =
            p.targetShoeIndex !== null && p.targetShoeIndex !== undefined ? createdShoes[p.targetShoeIndex] : createdShoes[0];
          createdOrderPhotos.push({
            id: generateId('oph'),
            orderId,
            shoeId: targetShoe?.id ?? null,
            docType: p.docType,
            imageDataUrl: p.dataUrl,
            isPrimary: p.isPrimary ?? idx === 0,
            caption: p.caption ?? 'Kondisi Awal Sepatu',
            uploadedById: actor.id,
            uploadedByName: actor.displayName,
            fileSizeBytes: p.sizeBytes,
            createdAt: now,
          });
        });
      }

      this.setKv(
        'settings',
        { ...settings, orderSequence: nextSeq, queueSequenceCounter: nextQueueCounter, updatedAt: now },
        now
      );
      this.setKv('customers', nextCustomers, now);
      this.setKv('inventoryItems', updatedInventory, now);
      this.setKv('inventoryMovements', [...newMovements, ...inventoryMovements], now);
      this.setKv('pairInventoryUsage', [...newPairUsages, ...pairUsages], now);
      this.setKv('paymentTransactions', nextPaymentTxs, now);
      this.setKv('orderPhotos', [...createdOrderPhotos, ...orderPhotos], now);

      stageQueueKeysToRecompute.forEach((k) => this.recomputeAllStageQueues(k));
      this.insertAuditLog(
        actor,
        'CREATE_ORDER',
        'Order',
        orderId,
        `Order ${orderNumber} [${entityType}] masuk antrean (${createdShoes.length} pair, total Rp${totalBill.toLocaleString('id-ID')})`
      );

      return { order: newOrder, snapshot: this.getFullSnapshot() };
    });
  }

  /**
   * Atomic server-side claim with strict FIFO, skill, concurrency & idempotency enforcement.
   */
  claimStageTask(params: {
    actorId: string;
    assignmentId: string;
    technicianId?: string;
    idempotencyKey?: string;
  }): { assignment: WorkAssignment; snapshot: ServerStateSnapshot } {
    const actor = this.requireActor(params.actorId);
    const technicians = this.getKv<Technician[]>('technicians', []);
    const settings = this.getKv<SystemSettings>('settings', createDefaultSystemSettings());

    return this.runTx(() => {
      if (params.idempotencyKey) {
        const dup = this.db
          .prepare('SELECT response_json FROM idempotency_keys WHERE key = ?')
          .get(params.idempotencyKey) as { response_json: string } | undefined;
        if (dup) {
          const prevAsg = JSON.parse(dup.response_json) as WorkAssignment;
          return { assignment: prevAsg, snapshot: this.getFullSnapshot() };
        }
      }

      const row = this.db.prepare('SELECT data_json FROM work_assignments WHERE id = ?').get(params.assignmentId) as
        | { data_json: string }
        | undefined;
      if (!row) {
        throw new QueueEngineError(404, 'TASK_NOT_FOUND', 'Tahapan pekerjaan tidak ditemukan.');
      }
      const target = JSON.parse(row.data_json) as WorkAssignment;

      const shoeRow = this.db.prepare('SELECT data_json FROM shoes WHERE id = ?').get(target.shoeId) as
        | { data_json: string }
        | undefined;
      if (!shoeRow) {
        throw new QueueEngineError(404, 'WORK_ORDER_NOT_FOUND', 'Work Order sepatu tidak ditemukan.');
      }
      const shoe = JSON.parse(shoeRow.data_json) as Shoe;

      if ((shoe.queueStatus ?? 'ACTIVE') !== 'ACTIVE') {
        throw new QueueEngineError(
          409,
          'ORDER_HELD_OR_BLOCKED',
          `Work Order ${shoe.shoeCode} berstatus ${shoe.queueStatus} (${shoe.holdReason || 'ditahan supervisor'}).`
        );
      }

      if (target.status === 'CLAIMED' || target.status === 'IN_PROGRESS' || target.status === 'PENDING_QC' || target.status === 'APPROVED') {
        throw new QueueEngineError(
          409,
          'ALREADY_CLAIMED',
          `Pekerjaan sudah diambil oleh ${target.technicianName || 'teknisi lain'}.`
        );
      }

      if (target.status === 'LOCKED') {
        throw new QueueEngineError(
          409,
          'PREVIOUS_STAGE_INCOMPLETE',
          `Tahapan ${target.stageName} untuk ${target.shoeCode} belum dapat dimulai karena tahap sebelumnya belum selesai/disetujui.`
        );
      }

      // Always recompute FIFO right inside the write lock before evaluating eligibility
      const stageQueueKey = target.stageQueueKey ?? `${target.serviceCode}:${target.stageCode}`;
      this.recomputeAllStageQueues(stageQueueKey);

      const refreshedRow = this.db.prepare('SELECT data_json FROM work_assignments WHERE id = ?').get(params.assignmentId) as {
        data_json: string;
      };
      const refreshed = JSON.parse(refreshedRow.data_json) as WorkAssignment;

      if (refreshed.status !== 'READY') {
        // Find exact head-of-line blocker for informative error
        const headRow = this.db
          .prepare(
            `SELECT a.data_json FROM work_assignments a
             JOIN shoes s ON s.id = a.shoe_id
             WHERE a.stage_queue_key = ? AND a.status = 'READY' AND s.queue_status = 'ACTIVE' AND a.archived = 0
             ORDER BY a.queue_number ASC LIMIT 1`
          )
          .get(stageQueueKey) as { data_json: string } | undefined;
        const head = headRow ? (JSON.parse(headRow.data_json) as WorkAssignment) : null;
        throw new QueueEngineError(
          409,
          'FIFO_VIOLATION',
          head
            ? `Antrean terkunci (FIFO): ${head.shoeCode} (Urutan #${head.queueNumber ?? 1}) lebih dulu antre di tahap ${target.stageName}.`
            : `Tahapan ${target.stageName} belum mendapatkan giliran antrean.`
        );
      }

      const actorLinkedTech = actor.linkedTechnicianId
        ? technicians.find((t) => t.id === actor.linkedTechnicianId && t.active)
        : technicians.find((t) => t.linkedAccountId === actor.id && t.active);

      let assignee: Technician | undefined;
      if (MANAGER_ROLES.has(actor.role) && params.technicianId) {
        assignee = technicians.find((t) => t.id === params.technicianId && t.active);
      } else if (actorLinkedTech) {
        assignee = actorLinkedTech;
      } else if (MANAGER_ROLES.has(actor.role)) {
        assignee = technicians.find((t) => t.active && t.skills.includes(refreshed.requiredSkill)) ?? technicians.find((t) => t.active);
      }

      if (!assignee) {
        throw new QueueEngineError(400, 'NO_TECHNICIAN_PROFILE', 'Akun ini belum tertaut ke profil teknisi aktif.');
      }
      if (!MANAGER_ROLES.has(actor.role) && !assignee.skills.includes(refreshed.requiredSkill)) {
        throw new QueueEngineError(403, 'SKILL_MISMATCH', `Tahap ${refreshed.stageName} memerlukan keahlian ${refreshed.requiredSkill}.`);
      }

      const activeLoadRow = this.db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM work_assignments
           WHERE technician_id = ? AND archived = 0 AND status IN ('CLAIMED', 'IN_PROGRESS', 'REWORK')`
        )
        .get(assignee.id) as { cnt: number };
      const maxCap = Math.max(1, assignee.maxActiveTasks || settings.maxActiveTasksPerTech);
      if (activeLoadRow.cnt >= maxCap) {
        throw new QueueEngineError(
          409,
          'TECH_CAPACITY_FULL',
          `Kapasitas teknisi ${assignee.name} penuh (${activeLoadRow.cnt}/${maxCap} tugas aktif).`
        );
      }

      const now = Date.now();
      const claimed: WorkAssignment = {
        ...refreshed,
        status: 'CLAIMED',
        technicianId: assignee.id,
        technicianName: assignee.name,
        assignedToAccountId: actor.id,
        claimedAtMillis: now,
        updatedAt: now,
      };
      this.saveAssignment(claimed);

      if (shoe.status === 'WAITING' || shoe.stageTransitionFlag) {
        this.saveShoe({
          ...shoe,
          status: shoe.status === 'WAITING' ? 'IN_PROGRESS' : shoe.status,
          stageTransitionFlag: false,
          updatedAt: now,
        });
      }
      const orderRow = this.db.prepare('SELECT data_json FROM orders WHERE id = ?').get(shoe.orderId) as { data_json: string } | undefined;
      if (orderRow) {
        const order = JSON.parse(orderRow.data_json) as Order;
        if (order.status === 'OPEN') {
          this.saveOrder({ ...order, status: 'IN_PROGRESS', updatedAt: now });
        }
      }

      this.insertStageHistory({
        id: generateId('hist'),
        orderId: claimed.orderId,
        orderNumber: claimed.orderNumber,
        shoeId: claimed.shoeId,
        shoeCode: claimed.shoeCode,
        assignmentId: claimed.id,
        stageCode: claimed.stageCode,
        stageName: claimed.stageName,
        previousStatus: 'READY',
        newStatus: 'CLAIMED',
        actorId: actor.id,
        actorName: actor.displayName,
        notes: `Antrean #${claimed.queueNumber ?? 1} diambil oleh ${assignee.name}`,
        createdAt: now,
      });

      this.insertAuditLog(
        actor,
        'CLAIM_STAGE',
        'WorkAssignment',
        claimed.id,
        `${assignee.name} mengambil antrean ${claimed.shoeCode} - ${claimed.stageName}`,
        {
          workOrderCode: claimed.shoeCode,
          stageName: claimed.stageName,
          oldValue: 'READY',
          newValue: 'CLAIMED',
        }
      );

      this.recomputeAllStageQueues(stageQueueKey);

      if (params.idempotencyKey) {
        this.db
          .prepare('INSERT OR IGNORE INTO idempotency_keys (key, action, actor_id, response_json, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(params.idempotencyKey, 'CLAIM', actor.id, JSON.stringify(claimed), now);
      }

      return { assignment: claimed, snapshot: this.getFullSnapshot() };
    });
  }

  startStageTask(params: {
    actorId: string;
    assignmentId: string;
  }): { assignment: WorkAssignment; snapshot: ServerStateSnapshot } {
    const actor = this.requireActor(params.actorId);
    return this.runTx(() => {
      const row = this.db.prepare('SELECT data_json FROM work_assignments WHERE id = ?').get(params.assignmentId) as
        | { data_json: string }
        | undefined;
      if (!row) throw new QueueEngineError(404, 'TASK_NOT_FOUND', 'Tahapan tidak ditemukan.');
      const task = JSON.parse(row.data_json) as WorkAssignment;

      if (task.status !== 'CLAIMED' && task.status !== 'REWORK') {
        throw new QueueEngineError(409, 'INVALID_TRANSITION', `Status tahap (${task.status}) harus CLAIMED atau REWORK untuk memulai.`);
      }
      if (!MANAGER_ROLES.has(actor.role) && actor.linkedTechnicianId && task.technicianId !== actor.linkedTechnicianId) {
        throw new QueueEngineError(403, 'NOT_ASSIGNED_TECH', 'Pekerjaan ini sedang diklaim oleh teknisi lain.');
      }

      const now = Date.now();
      const prevStatus = task.status;
      const started: WorkAssignment = {
        ...task,
        status: 'IN_PROGRESS',
        startedAtMillis: task.startedAtMillis ?? now,
        updatedAt: now,
      };
      this.saveAssignment(started);

      const shoeRow = this.db.prepare('SELECT data_json FROM shoes WHERE id = ?').get(task.shoeId) as { data_json: string } | undefined;
      if (shoeRow) {
        const shoe = JSON.parse(shoeRow.data_json) as Shoe;
        if ((shoe.queueStatus ?? 'ACTIVE') !== 'ACTIVE') {
          throw new QueueEngineError(
            409,
            'ORDER_HELD_OR_BLOCKED',
            `Work Order ${shoe.shoeCode} berstatus ${shoe.queueStatus} (${shoe.holdReason || 'ditahan supervisor'}).`
          );
        }
        this.saveShoe({ ...shoe, status: 'IN_PROGRESS', updatedAt: now });
      }

      this.insertStageHistory({
        id: generateId('hist'),
        orderId: started.orderId,
        orderNumber: started.orderNumber,
        shoeId: started.shoeId,
        shoeCode: started.shoeCode,
        assignmentId: started.id,
        stageCode: started.stageCode,
        stageName: started.stageName,
        previousStatus: prevStatus,
        newStatus: 'IN_PROGRESS',
        actorId: actor.id,
        actorName: actor.displayName,
        notes: 'Pengerjaan dimulai teknisi',
        createdAt: now,
      });

      return { assignment: started, snapshot: this.getFullSnapshot() };
    });
  }

  uploadWorkPhoto(params: {
    actorId: string;
    assignmentId: string;
    photoType: PhotoType;
    imageDataUrl: string;
    fileSizeBytes: number;
    caption?: string;
  }): ServerStateSnapshot {
    const actor = this.requireActor(params.actorId);
    return this.runTx(() => {
      const row = this.db.prepare('SELECT data_json FROM work_assignments WHERE id = ?').get(params.assignmentId) as
        | { data_json: string }
        | undefined;
      if (!row) throw new QueueEngineError(404, 'TASK_NOT_FOUND', 'Tahapan tidak ditemukan.');
      const task = JSON.parse(row.data_json) as WorkAssignment;
      const now = Date.now();

      const photo: WorkPhoto = {
        id: generateId('wph'),
        assignmentId: task.id,
        shoeId: task.shoeId,
        shoeCode: task.shoeCode,
        photoType: params.photoType,
        imageDataUrl: params.imageDataUrl,
        caption: params.caption ?? null,
        uploadedById: actor.id,
        uploadedByName: actor.displayName,
        fileSizeBytes: params.fileSizeBytes,
        createdAt: now,
      };
      const workPhotos = this.getKv<WorkPhoto[]>('workPhotos', []);
      this.setKv('workPhotos', [photo, ...workPhotos], now);
      this.saveAssignment({ ...task, photoCount: task.photoCount + 1, updatedAt: now });

      return this.getFullSnapshot();
    });
  }

  completeStageTask(params: {
    actorId: string;
    assignmentId: string;
    workNotes: string;
    idempotencyKey?: string;
  }): { autoApproved: boolean; assignment: WorkAssignment; snapshot: ServerStateSnapshot } {
    const actor = this.requireActor(params.actorId);

    return this.runTx(() => {
      if (params.idempotencyKey) {
        const dup = this.db
          .prepare('SELECT response_json FROM idempotency_keys WHERE key = ?')
          .get(params.idempotencyKey) as { response_json: string } | undefined;
        if (dup) {
          const parsed = JSON.parse(dup.response_json) as { autoApproved: boolean; assignment: WorkAssignment };
          return { ...parsed, snapshot: this.getFullSnapshot() };
        }
      }

      const row = this.db.prepare('SELECT data_json FROM work_assignments WHERE id = ?').get(params.assignmentId) as
        | { data_json: string }
        | undefined;
      if (!row) throw new QueueEngineError(404, 'TASK_NOT_FOUND', 'Tahapan tidak ditemukan.');
      const task = JSON.parse(row.data_json) as WorkAssignment;

      const shoeCheckRow = this.db.prepare('SELECT data_json FROM shoes WHERE id = ?').get(task.shoeId) as { data_json: string } | undefined;
      if (shoeCheckRow) {
        const shoeCheck = JSON.parse(shoeCheckRow.data_json) as Shoe;
        if ((shoeCheck.queueStatus ?? 'ACTIVE') !== 'ACTIVE') {
          throw new QueueEngineError(
            409,
            'ORDER_HELD_OR_BLOCKED',
            `Work Order ${shoeCheck.shoeCode} berstatus ${shoeCheck.queueStatus} (${shoeCheck.holdReason || 'ditahan supervisor'}).`
          );
        }
      }

      if (task.status !== 'IN_PROGRESS' && task.status !== 'REWORK') {
        throw new QueueEngineError(
          409,
          'MUST_START_FIRST',
          'Klik "MULAI PENGERJAAN" terlebih dahulu sebelum menyelesaikan tahapan.'
        );
      }
      if (!MANAGER_ROLES.has(actor.role) && actor.linkedTechnicianId && task.technicianId !== actor.linkedTechnicianId) {
        throw new QueueEngineError(403, 'NOT_ASSIGNED_TECH', 'Anda bukan teknisi yang ditugaskan pada tahap ini.');
      }

      const cleanedNotes = (params.workNotes || '').trim();
      if (!cleanedNotes) {
        throw new QueueEngineError(400, 'WORK_NOTES_REQUIRED', 'Hasil pekerjaan / catatan teknis wajib diisi sebelum menyelesaikan tahapan.');
      }

      const workPhotos = this.getKv<WorkPhoto[]>('workPhotos', []).filter((p) => p.assignmentId === task.id);
      if (task.requirePhotoBefore && !workPhotos.some((p) => p.photoType === 'BEFORE')) {
        throw new QueueEngineError(400, 'PHOTO_BEFORE_REQUIRED', 'Foto BEFORE wajib diunggah sesuai SOP sebelum menyelesaikan tahapan.');
      }
      if (task.requirePhotoProcess && !workPhotos.some((p) => p.photoType === 'PROCESS')) {
        throw new QueueEngineError(400, 'PHOTO_PROCESS_REQUIRED', 'Foto PROSES wajib diunggah sesuai SOP sebelum menyelesaikan tahapan.');
      }
      if (task.requirePhotoAfter && !workPhotos.some((p) => p.photoType === 'AFTER')) {
        throw new QueueEngineError(400, 'PHOTO_AFTER_REQUIRED', 'Foto AFTER wajib diunggah sesuai SOP sebelum menyelesaikan tahapan.');
      }

      const now = Date.now();
      const updatedTask: WorkAssignment = {
        ...task,
        workNotes: cleanedNotes,
        completedAtMillis: now,
        status: task.requireQc ? 'PENDING_QC' : 'IN_PROGRESS',
        updatedAt: now,
      };
      this.saveAssignment(updatedTask);

      let finalAsg = updatedTask;
      let autoApproved = false;

      if (task.requireQc) {
        const shoeRow = this.db.prepare('SELECT data_json FROM shoes WHERE id = ?').get(task.shoeId) as { data_json: string } | undefined;
        if (shoeRow) {
          const shoe = JSON.parse(shoeRow.data_json) as Shoe;
          this.saveShoe({ ...shoe, status: 'PENDING_QC', updatedAt: now });
        }

        this.insertStageHistory({
          id: generateId('hist'),
          orderId: task.orderId,
          orderNumber: task.orderNumber,
          shoeId: task.shoeId,
          shoeCode: task.shoeCode,
          assignmentId: task.id,
          stageCode: task.stageCode,
          stageName: task.stageName,
          previousStatus: task.status,
          newStatus: 'PENDING_QC',
          actorId: actor.id,
          actorName: actor.displayName,
          notes: cleanedNotes,
          createdAt: now,
        });

        this.notifyManagers({
          workOrderId: task.shoeId,
          shoeCode: task.shoeCode,
          type: 'STAGE_COMPLETED',
          title: 'Tahapan Selesai — Menunggu QC',
          message: `Order ${task.shoeCode} telah menyelesaikan tahap ${task.stageName} oleh ${task.technicianName || actor.displayName}.`,
          keyPrefix: `submitted:${task.id}:${now}`,
          deepLinkScreen: 'qc',
        });
      } else {
        finalAsg = this.applyApprovalInternal(updatedTask, actor, cleanedNotes, true, now);
        autoApproved = true;
      }

      if (params.idempotencyKey) {
        this.db
          .prepare('INSERT OR IGNORE INTO idempotency_keys (key, action, actor_id, response_json, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(params.idempotencyKey, 'COMPLETE', actor.id, JSON.stringify({ autoApproved, assignment: finalAsg }), now);
      }

      return { autoApproved, assignment: finalAsg, snapshot: this.getFullSnapshot() };
    });
  }

  private computeTaskWage(asg: WorkAssignment, technician?: Technician): {
    amountRp: number;
    level: TechnicianLevelCode;
    method: WagePolicyMethod;
    rateSnapshotRp: number;
  } {
    const settings = this.getKv<SystemSettings>('settings', createDefaultSystemSettings());
    const method: WagePolicyMethod = settings.wagePolicyMethod ?? 'STAGE_BASED';
    const level: TechnicianLevelCode = technician?.level ?? 'INTERMEDIATE';
    const levelRates = settings.levelRatesRp ?? DEFAULT_TECHNICIAN_LEVEL_RATES_RP;
    const techRate = technician?.baseWageRateRp ?? levelRates[level] ?? DEFAULT_TECHNICIAN_LEVEL_RATES_RP[level];
    const stageRate = Math.max(0, asg.wageSnapshotRp);

    if (method === 'TECHNICIAN_BASED') {
      return { amountRp: techRate, level, method, rateSnapshotRp: techRate };
    }
    if (method === 'HYBRID') {
      const share = Math.max(0, Math.min(100, settings.hybridStageSharePct ?? 50)) / 100;
      const blended = Math.round(stageRate * share + techRate * (1 - share));
      return { amountRp: blended, level, method, rateSnapshotRp: blended };
    }
    return { amountRp: stageRate, level, method: 'STAGE_BASED', rateSnapshotRp: stageRate };
  }

  private applyApprovalInternal(
    asg: WorkAssignment,
    inspector: WorkshopMember,
    notes: string,
    isAuto: boolean,
    now = Date.now()
  ): WorkAssignment {
    const technicians = this.getKv<Technician[]>('technicians', []);
    const techId = asg.technicianId ?? technicians[0]?.id ?? 'tech_01';
    const techObj = technicians.find((t) => t.id === techId);
    const techName = asg.technicianName ?? techObj?.name ?? 'Teknisi';
    const wageInfo = this.computeTaskWage(asg, techObj);

    const qcRecord: QcInspection = {
      id: generateId('qc'),
      assignmentId: asg.id,
      shoeId: asg.shoeId,
      shoeCode: asg.shoeCode,
      serviceName: asg.serviceName,
      stageName: asg.stageName,
      technicianId: techId,
      technicianName: techName,
      inspectorId: inspector.id,
      inspectorName: isAuto ? 'Auto QC SOP' : inspector.displayName,
      result: 'APPROVED',
      notes: notes.trim() || (isAuto ? 'Auto-approved (tahap non-QC)' : 'QC disetujui sesuai standar ReShoes Banjarbaru'),
      rejectionReason: null,
      createdAt: now,
    };
    this.db
      .prepare('INSERT INTO qc_inspections (id, assignment_id, shoe_id, created_at, data_json) VALUES (?, ?, ?, ?, ?)')
      .run(qcRecord.id, qcRecord.assignmentId, qcRecord.shoeId, qcRecord.createdAt, JSON.stringify(qcRecord));

    // TEST 11: Single earning per assignment_id enforced by UNIQUE constraint (zero double counting)
    const earningRecord: TechnicianEarning = {
      id: generateId('earn'),
      technicianId: techId,
      technicianName: techName,
      technicianLevel: wageInfo.level,
      wageMethod: wageInfo.method,
      wageRateSnapshotRp: wageInfo.rateSnapshotRp,
      approvalStatus: 'APPROVED',
      assignmentId: asg.id,
      shoeId: asg.shoeId,
      shoeCode: asg.shoeCode,
      serviceName: asg.serviceName,
      stageName: asg.stageName,
      amountRp: wageInfo.amountRp,
      periodMonth: currentPeriodMonth(now),
      payrollId: null,
      paidStatus: 'UNPAID',
      earnedAtMillis: now,
      createdAt: now,
    };
    this.db
      .prepare(
        `INSERT OR IGNORE INTO technician_earnings (id, assignment_id, technician_id, period_month, created_at, data_json)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        earningRecord.id,
        earningRecord.assignmentId,
        earningRecord.technicianId,
        earningRecord.periodMonth,
        earningRecord.createdAt,
        JSON.stringify(earningRecord)
      );

    const approvedAsg: WorkAssignment = {
      ...asg,
      status: 'APPROVED',
      wageSnapshotRp: wageInfo.amountRp,
      completedAtMillis: asg.completedAtMillis ?? now,
      approvedAtMillis: now,
      qcRejectionReason: null,
      updatedAt: now,
    };
    this.saveAssignment(approvedAsg);

    const shoeAssignments = (
      this.db
        .prepare('SELECT data_json FROM work_assignments WHERE shoe_id = ? ORDER BY stage_order ASC')
        .all(asg.shoeId) as Array<{ data_json: string }>
    ).map((r) => JSON.parse(r.data_json) as WorkAssignment);

    const nextStage = shoeAssignments.find((s) => s.stageOrder > asg.stageOrder && s.status === 'LOCKED');
    if (nextStage) {
      this.saveAssignment({ ...nextStage, status: 'WAITING', updatedAt: now });
      this.recomputeAllStageQueues(nextStage.stageQueueKey ?? `${nextStage.serviceCode}:${nextStage.stageCode}`);
    }

    const allStagesApproved = shoeAssignments.every((s) => (s.id === approvedAsg.id ? true : s.status === 'APPROVED'));
    const shoeRow = this.db.prepare('SELECT data_json FROM shoes WHERE id = ?').get(asg.shoeId) as { data_json: string } | undefined;
    if (shoeRow) {
      const shoe = JSON.parse(shoeRow.data_json) as Shoe;
      const updatedShoe: Shoe = {
        ...shoe,
        status: (allStagesApproved ? 'COMPLETED' : 'WAITING') as ShoeStatus,
        queueStatus: allStagesApproved ? 'COMPLETED' : shoe.queueStatus ?? 'ACTIVE',
        currentStageIndex: allStagesApproved ? shoe.totalStages : asg.stageOrder + 1,
        recognizedRevenueAtMillis: allStagesApproved ? (shoe.recognizedRevenueAtMillis ?? now) : shoe.recognizedRevenueAtMillis,
        stageTransitionFlag: !allStagesApproved && Boolean(nextStage),
        lastStageTransitionAtMillis: !allStagesApproved && Boolean(nextStage) ? now : shoe.lastStageTransitionAtMillis,
        updatedAt: now,
      };
      this.saveShoe(updatedShoe);
    }

    const orderShoes = (
      this.db.prepare('SELECT data_json FROM shoes WHERE order_id = ?').all(asg.orderId) as Array<{ data_json: string }>
    ).map((r) => JSON.parse(r.data_json) as Shoe);
    const isOrderCompleted = orderShoes.length > 0 && orderShoes.every((s) => s.status === 'COMPLETED' || s.status === 'ARCHIVED');

    const orderRow = this.db.prepare('SELECT data_json FROM orders WHERE id = ?').get(asg.orderId) as { data_json: string } | undefined;
    if (orderRow) {
      const order = JSON.parse(orderRow.data_json) as Order;
      this.saveOrder({
        ...order,
        status: (isOrderCompleted ? 'COMPLETED' : 'IN_PROGRESS') as OrderStatus,
        recognizedAtMillis: isOrderCompleted ? (order.recognizedAtMillis ?? now) : order.recognizedAtMillis,
        updatedAt: now,
      });
    }

    this.insertStageHistory({
      id: generateId('hist'),
      orderId: asg.orderId,
      orderNumber: asg.orderNumber,
      shoeId: asg.shoeId,
      shoeCode: asg.shoeCode,
      assignmentId: asg.id,
      stageCode: asg.stageCode,
      stageName: asg.stageName,
      previousStageName: asg.stageName,
      nextStageName: nextStage?.stageName ?? null,
      previousStatus: asg.status,
      newStatus: 'APPROVED',
      actorId: inspector.id,
      actorName: isAuto ? 'Auto QC SOP' : inspector.displayName,
      notes: qcRecord.notes,
      createdAt: now,
    });

    this.insertAuditLog(
      inspector,
      isAuto ? 'STAGE_AUTO_APPROVE' : 'QC_APPROVE',
      'WorkAssignment',
      asg.id,
      `${asg.shoeCode} ${asg.stageName} disetujui -> Upah ${wageInfo.method} Rp${wageInfo.amountRp.toLocaleString('id-ID')} (${techName})`,
      {
        workOrderCode: asg.shoeCode,
        stageName: asg.stageName,
        oldValue: asg.status,
        newValue: 'APPROVED',
      }
    );

    if (asg.assignedToAccountId) {
      this.emitNotification({
        userId: asg.assignedToAccountId,
        workOrderId: asg.shoeId,
        shoeCode: asg.shoeCode,
        type: 'QC_APPROVED',
        title: 'QC Disetujui',
        message: `Order ${asg.shoeCode} (${asg.stageName}) berhasil melewati pemeriksaan QC. Upah Rp${wageInfo.amountRp.toLocaleString('id-ID')} tercatat.`,
        idempotencyKey: `qc_approved:${asg.id}`,
        deepLinkScreen: 'production_queue',
      });
    }

    this.recomputeAllStageQueues(asg.stageQueueKey ?? `${asg.serviceCode}:${asg.stageCode}`);
    return approvedAsg;
  }

  qcDecision(params: {
    actorId: string;
    assignmentId: string;
    approved: boolean;
    notes?: string;
    rejectionReason?: string;
    targetStageId?: string;
    defectCategory?: ReworkDefectCategory;
    additionalMaterialCostRp?: number;
    additionalLaborCostRp?: number;
  }): ServerStateSnapshot {
    const inspector = this.requireManager(params.actorId);
    return this.runTx(() => {
      const row = this.db.prepare('SELECT data_json FROM work_assignments WHERE id = ?').get(params.assignmentId) as
        | { data_json: string }
        | undefined;
      if (!row) throw new QueueEngineError(404, 'TASK_NOT_FOUND', 'Tahapan tidak ditemukan.');
      const target = JSON.parse(row.data_json) as WorkAssignment;
      const now = Date.now();

      if (params.approved) {
        if (target.status === 'APPROVED') {
          return this.getFullSnapshot();
        }
        this.applyApprovalInternal(target, inspector, params.notes ?? '', false, now);
        return this.getFullSnapshot();
      }

      const reason = params.rejectionReason?.trim() || 'Hasil belum memenuhi standar QC ReShoes Banjarbaru.';
      const qcRecord: QcInspection = {
        id: generateId('qc'),
        assignmentId: target.id,
        shoeId: target.shoeId,
        shoeCode: target.shoeCode,
        serviceName: target.serviceName,
        stageName: target.stageName,
        technicianId: target.technicianId ?? 'tech_01',
        technicianName: target.technicianName ?? 'Teknisi',
        inspectorId: inspector.id,
        inspectorName: inspector.displayName,
        result: 'REJECTED',
        notes: params.notes?.trim() || null,
        rejectionReason: reason,
        createdAt: now,
      };
      this.db
        .prepare('INSERT INTO qc_inspections (id, assignment_id, shoe_id, created_at, data_json) VALUES (?, ?, ?, ?, ?)')
        .run(qcRecord.id, qcRecord.assignmentId, qcRecord.shoeId, qcRecord.createdAt, JSON.stringify(qcRecord));

      const reworkTargetId = params.targetStageId || target.id;
      const shoeAssignments = (
        this.db.prepare('SELECT data_json FROM work_assignments WHERE shoe_id = ? ORDER BY stage_order ASC').all(target.shoeId) as Array<{
          data_json: string;
        }>
      ).map((r) => JSON.parse(r.data_json) as WorkAssignment);

      const reworkTarget = shoeAssignments.find((s) => s.id === reworkTargetId) ?? target;

      shoeAssignments.forEach((s) => {
        if (s.id === reworkTarget.id) {
          this.saveAssignment({
            ...s,
            status: 'REWORK',
            qcRejectionReason: reason,
            reworkCount: s.reworkCount + 1,
            updatedAt: now,
          });
        } else if (s.stageOrder > reworkTarget.stageOrder) {
          this.saveAssignment({ ...s, status: 'LOCKED', updatedAt: now });
        }
      });

      const shoeRow = this.db.prepare('SELECT data_json FROM shoes WHERE id = ?').get(target.shoeId) as { data_json: string } | undefined;
      if (shoeRow) {
        const shoe = JSON.parse(shoeRow.data_json) as Shoe;
        this.saveShoe({
          ...shoe,
          status: 'REWORK',
          queueStatus: 'ACTIVE',
          currentStageIndex: reworkTarget.stageOrder,
          stageTransitionFlag: false,
          updatedAt: now,
        });
      }

      const reworkRecords = this.getKv<ReworkRecord[]>('reworkRecords', []);
      const newRework: ReworkRecord = {
        id: generateId('rwk'),
        shoeId: target.shoeId,
        shoeCode: target.shoeCode,
        orderId: target.orderId,
        originalServiceName: target.serviceName,
        originalTechnicianId: reworkTarget.technicianId ?? target.technicianId ?? null,
        originalTechnicianName: reworkTarget.technicianName ?? target.technicianName ?? null,
        reworkReason: reason,
        defectCategory: params.defectCategory ?? 'WORKMANSHIP',
        responsibleTechnicianId: reworkTarget.technicianId ?? target.technicianId ?? null,
        responsibleTechnicianName: reworkTarget.technicianName ?? target.technicianName ?? null,
        additionalMaterialCostRp: Math.max(0, Number(params.additionalMaterialCostRp) || 0),
        additionalLaborCostRp: Math.max(0, Number(params.additionalLaborCostRp) || 0),
        reworkDateMillis: now,
        inspectorId: inspector.id,
        inspectorName: inspector.displayName,
        createdAt: now,
      };
      this.setKv('reworkRecords', [newRework, ...reworkRecords], now);

      this.insertStageHistory({
        id: generateId('hist'),
        orderId: reworkTarget.orderId,
        orderNumber: reworkTarget.orderNumber,
        shoeId: reworkTarget.shoeId,
        shoeCode: reworkTarget.shoeCode,
        assignmentId: reworkTarget.id,
        stageCode: reworkTarget.stageCode,
        stageName: reworkTarget.stageName,
        previousStatus: target.status,
        newStatus: 'REWORK',
        actorId: inspector.id,
        actorName: inspector.displayName,
        notes: reason,
        createdAt: now,
      });

      this.insertAuditLog(
        inspector,
        'QC_REJECT_REWORK',
        'WorkAssignment',
        reworkTarget.id,
        `Rework ${reworkTarget.shoeCode} (${reworkTarget.stageName}): ${reason}`,
        {
          workOrderCode: reworkTarget.shoeCode,
          stageName: reworkTarget.stageName,
          oldValue: target.status,
          newValue: 'REWORK',
          reason,
        }
      );

      if (reworkTarget.assignedToAccountId) {
        this.emitNotification({
          userId: reworkTarget.assignedToAccountId,
          workOrderId: reworkTarget.shoeId,
          shoeCode: reworkTarget.shoeCode,
          type: 'REWORK',
          title: 'Perlu Perbaikan (Rework)',
          message: `Order ${reworkTarget.shoeCode} (${reworkTarget.stageName}) membutuhkan pengerjaan ulang: ${reason}`,
          idempotencyKey: `rework:${reworkTarget.id}:${reworkTarget.reworkCount + 1}`,
          deepLinkScreen: 'production_queue',
        });
      }

      return this.getFullSnapshot();
    });
  }

  supervisorOverrideQueue(params: {
    actorId: string;
    assignmentId: string;
    newQueueNumber: number;
    reason: string;
  }): ServerStateSnapshot {
    const supervisor = this.requireManager(params.actorId);
    const reason = (params.reason || '').trim();
    if (!reason) {
      throw new QueueEngineError(400, 'REASON_REQUIRED', 'Alasan override antrean wajib diisi oleh supervisor.');
    }

    return this.runTx(() => {
      const row = this.db.prepare('SELECT data_json FROM work_assignments WHERE id = ?').get(params.assignmentId) as
        | { data_json: string }
        | undefined;
      if (!row) throw new QueueEngineError(404, 'TASK_NOT_FOUND', 'Tahapan tidak ditemukan.');
      const target = JSON.parse(row.data_json) as WorkAssignment;
      const oldNum = target.queueNumber ?? 1;
      const desired = Math.max(1, Math.round(params.newQueueNumber));
      const stageQueueKey = target.stageQueueKey ?? `${target.serviceCode}:${target.stageCode}`;
      const now = Date.now();

      // Re-index stage queue cleanly so moving an item to #1 shifts others deterministically
      const peerRows = (
        this.db
          .prepare('SELECT data_json FROM work_assignments WHERE stage_queue_key = ? AND archived = 0 ORDER BY queue_number ASC, created_at ASC')
          .all(stageQueueKey) as Array<{ data_json: string }>
      ).map((r) => JSON.parse(r.data_json) as WorkAssignment);

      const others = peerRows.filter((p) => p.id !== target.id);
      const insertAt = Math.min(others.length, Math.max(0, desired - 1));
      others.splice(insertAt, 0, target);
      others.forEach((item, idx) => {
        this.saveAssignment({ ...item, queueNumber: idx + 1, updatedAt: now });
      });

      const overrideRecord: ProductionQueueOverride = {
        id: generateId('ovr'),
        workOrderId: target.shoeId,
        shoeCode: target.shoeCode,
        stageId: target.stageCode,
        stageName: target.stageName,
        oldQueueNumber: oldNum,
        newQueueNumber: desired,
        supervisorId: supervisor.id,
        supervisorName: supervisor.displayName,
        reason,
        createdAt: now,
      };
      this.db
        .prepare(
          `INSERT INTO production_queue_overrides (id, work_order_id, stage_id, old_queue_number, new_queue_number, supervisor_id, reason, created_at, data_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          overrideRecord.id,
          overrideRecord.workOrderId,
          overrideRecord.stageId,
          overrideRecord.oldQueueNumber,
          overrideRecord.newQueueNumber,
          overrideRecord.supervisorId,
          overrideRecord.reason,
          overrideRecord.createdAt,
          JSON.stringify(overrideRecord)
        );

      this.insertAuditLog(
        supervisor,
        'SUPERVISOR_QUEUE_OVERRIDE',
        'WorkAssignment',
        target.id,
        `Override antrean ${target.shoeCode} (${target.stageName}): #${oldNum} -> #${desired} (${reason})`,
        {
          workOrderCode: target.shoeCode,
          stageName: target.stageName,
          oldValue: `Antrean #${oldNum}`,
          newValue: `Antrean #${desired}`,
          reason,
        }
      );

      this.recomputeAllStageQueues(stageQueueKey);
      return this.getFullSnapshot();
    });
  }

  supervisorHoldRelease(params: {
    actorId: string;
    shoeId: string;
    queueStatus: ShoeQueueStatus;
    reason: string;
  }): ServerStateSnapshot {
    const supervisor = this.requireManager(params.actorId);
    const reason = (params.reason || '').trim();
    if (!reason) {
      throw new QueueEngineError(400, 'REASON_REQUIRED', 'Alasan HOLD / RELEASE wajib diisi.');
    }

    return this.runTx(() => {
      const shoeRow = this.db.prepare('SELECT data_json FROM shoes WHERE id = ?').get(params.shoeId) as { data_json: string } | undefined;
      if (!shoeRow) throw new QueueEngineError(404, 'WORK_ORDER_NOT_FOUND', 'Work Order tidak ditemukan.');
      const shoe = JSON.parse(shoeRow.data_json) as Shoe;
      const now = Date.now();
      const oldStatus = shoe.queueStatus ?? 'ACTIVE';

      const updated: Shoe = {
        ...shoe,
        queueStatus: params.queueStatus,
        holdReason: params.queueStatus === 'ACTIVE' ? null : reason,
        heldById: params.queueStatus === 'ACTIVE' ? null : supervisor.id,
        heldAtMillis: params.queueStatus === 'ACTIVE' ? null : now,
        updatedAt: now,
      };
      this.saveShoe(updated);

      this.insertAuditLog(
        supervisor,
        params.queueStatus === 'ACTIVE' ? 'SUPERVISOR_RELEASE_HOLD' : 'SUPERVISOR_HOLD_ORDER',
        'Shoe',
        shoe.id,
        `${shoe.shoeCode}: ${oldStatus} -> ${params.queueStatus} (${reason})`,
        {
          workOrderCode: shoe.shoeCode,
          oldValue: oldStatus,
          newValue: params.queueStatus,
          reason,
        }
      );

      if (params.queueStatus === 'HOLD' || params.queueStatus === 'BLOCKED') {
        this.notifyManagers({
          workOrderId: shoe.id,
          shoeCode: shoe.shoeCode,
          type: 'HOLD',
          title: `Order Ditahan (${params.queueStatus})`,
          message: `Order ${shoe.shoeCode} ditahan karena membutuhkan pemeriksaan: ${reason}`,
          keyPrefix: `hold:${shoe.id}:${now}`,
          deepLinkScreen: 'production_control_center',
        });
      }

      this.recomputeAllStageQueues();
      return this.getFullSnapshot();
    });
  }

  supervisorReassign(params: {
    actorId: string;
    assignmentId: string;
    technicianId: string;
    reason?: string;
  }): ServerStateSnapshot {
    const supervisor = this.requireManager(params.actorId);
    const technicians = this.getKv<Technician[]>('technicians', []);
    const tech = technicians.find((t) => t.id === params.technicianId && t.active);
    if (!tech) throw new QueueEngineError(404, 'TECH_NOT_FOUND', 'Teknisi aktif tidak ditemukan.');

    return this.runTx(() => {
      const row = this.db.prepare('SELECT data_json FROM work_assignments WHERE id = ?').get(params.assignmentId) as
        | { data_json: string }
        | undefined;
      if (!row) throw new QueueEngineError(404, 'TASK_NOT_FOUND', 'Tahapan tidak ditemukan.');
      const task = JSON.parse(row.data_json) as WorkAssignment;
      const now = Date.now();
      const oldTech = task.technicianName || 'Belum ditugaskan';
      const prevStatus = task.status;
      const nextStatus: AssignmentStatus = task.status === 'WAITING' || task.status === 'READY' ? 'CLAIMED' : task.status;

      const updated: WorkAssignment = {
        ...task,
        technicianId: tech.id,
        technicianName: tech.name,
        assignedToAccountId: tech.linkedAccountId ?? null,
        status: nextStatus,
        claimedAtMillis: task.claimedAtMillis ?? now,
        updatedAt: now,
      };
      this.saveAssignment(updated);

      this.insertAuditLog(
        supervisor,
        'SUPERVISOR_REASSIGN',
        'WorkAssignment',
        task.id,
        `PIC ${task.shoeCode} (${task.stageName}) dialihkan: ${oldTech} -> ${tech.name}`,
        {
          workOrderCode: task.shoeCode,
          stageName: task.stageName,
          oldValue: `${oldTech} (${prevStatus})`,
          newValue: `${tech.name} (${nextStatus})`,
          reason: params.reason ?? 'Pengalihan PIC oleh supervisor',
        }
      );

      this.recomputeAllStageQueues(task.stageQueueKey ?? `${task.serviceCode}:${task.stageCode}`);
      return this.getFullSnapshot();
    });
  }

  markNotificationsRead(actorId: string | undefined, notificationIds?: string[]): ServerStateSnapshot {
    const actor = this.requireActor(actorId);
    this.runTx(() => {
      if (notificationIds && notificationIds.length > 0) {
        const placeholders = notificationIds.map(() => '?').join(',');
        const rows = this.db
          .prepare(`SELECT id, data_json FROM notifications WHERE user_id = ? AND id IN (${placeholders})`)
          .all(actor.id, ...notificationIds) as Array<{ id: string; data_json: string }>;
        rows.forEach((r) => {
          const n = JSON.parse(r.data_json) as ProductionNotification;
          this.db
            .prepare('UPDATE notifications SET is_read = 1, data_json = ? WHERE id = ?')
            .run(JSON.stringify({ ...n, isRead: true }), r.id);
        });
      } else {
        const rows = this.db
          .prepare('SELECT id, data_json FROM notifications WHERE user_id = ? AND is_read = 0')
          .all(actor.id) as Array<{ id: string; data_json: string }>;
        rows.forEach((r) => {
          const n = JSON.parse(r.data_json) as ProductionNotification;
          this.db
            .prepare('UPDATE notifications SET is_read = 1, data_json = ? WHERE id = ?')
            .run(JSON.stringify({ ...n, isRead: true }), r.id);
        });
      }
    });
    return this.getFullSnapshot();
  }

  scanOverdueAndReminders(): { createdCount: number; snapshot: ServerStateSnapshot } {
    const now = Date.now();
    let createdCount = 0;
    this.runTx(() => {
      const assignments = this.getAllAssignments();
      const hourBucket = Math.floor(now / 3_600_000);
      assignments.forEach((asg) => {
        if (asg.archived || asg.status === 'APPROVED' || asg.status === 'LOCKED') return;

        // D. PENGINGAT: Claimed >= 30 minutes without pressing Start
        if (asg.status === 'CLAIMED' && asg.claimedAtMillis && now - asg.claimedAtMillis >= 30 * 60_000 && asg.assignedToAccountId) {
          const before = (this.db.prepare('SELECT COUNT(*) AS c FROM notifications').get() as { c: number }).c;
          this.emitNotification({
            userId: asg.assignedToAccountId,
            workOrderId: asg.shoeId,
            shoeCode: asg.shoeCode,
            type: 'REMINDER',
            title: 'Pengingat Pekerjaan',
            message: `Anda masih memiliki pekerjaan yang belum dimulai: ${asg.shoeCode} (${asg.stageName}).`,
            idempotencyKey: `reminder:${asg.id}:${hourBucket}`,
            deepLinkScreen: 'production_queue',
          });
          const after = (this.db.prepare('SELECT COUNT(*) AS c FROM notifications').get() as { c: number }).c;
          if (after > before) createdCount += 1;
        }

        // E. KETERLAMBATAN: Passed estimated deadline
        if (asg.deadlineMillis > 0 && now > asg.deadlineMillis) {
          const before = (this.db.prepare('SELECT COUNT(*) AS c FROM notifications').get() as { c: number }).c;
          this.notifyManagers({
            workOrderId: asg.shoeId,
            shoeCode: asg.shoeCode,
            type: 'OVERDUE',
            title: 'Order Melewati Batas Waktu',
            message: `Order ${asg.shoeCode} (${asg.stageName}) melewati batas estimasi waktu pengerjaan.`,
            keyPrefix: `overdue:${asg.shoeId}:${hourBucket}`,
            deepLinkScreen: 'production_control_center',
          });
          const after = (this.db.prepare('SELECT COUNT(*) AS c FROM notifications').get() as { c: number }).c;
          if (after > before) createdCount += 1;
        }
      });
    });
    return { createdCount, snapshot: this.getFullSnapshot() };
  }

  recordPosPayment(
    actorId: string | undefined,
    orderId: string,
    additionalPaidRp: number,
    method: string,
    notes?: string
  ): ServerStateSnapshot {
    const actor = this.requireManager(actorId);
    const amount = Math.max(0, Number(additionalPaidRp) || 0);
    if (amount <= 0) return this.getFullSnapshot();
    return this.runTx(() => {
      const row = this.db.prepare('SELECT data_json FROM orders WHERE id = ?').get(orderId) as { data_json: string } | undefined;
      if (!row) throw new QueueEngineError(404, 'ORDER_NOT_FOUND', 'Order tidak ditemukan.');
      const order = JSON.parse(row.data_json) as Order;
      const remaining = Math.max(0, order.totalBillRp - order.amountPaidRp);
      if (amount > remaining) {
        throw new QueueEngineError(
          400,
          'PAYMENT_EXCEEDS_BALANCE',
          `Nominal pembayaran (Rp${amount.toLocaleString('id-ID')}) melebihi sisa tagihan (Rp${remaining.toLocaleString('id-ID')}).`
        );
      }
      const now = Date.now();
      const nextPaid = order.amountPaidRp + amount;
      const nextStatus: OrderPaymentStatus =
        nextPaid <= 0 ? 'UNPAID' : nextPaid >= order.totalBillRp ? 'PAID' : order.amountPaidRp > 0 ? 'PARTIAL' : 'DP';
      this.saveOrder({ ...order, amountPaidRp: nextPaid, paymentStatus: nextStatus, paymentMethod: method, updatedAt: now });

      const txs = this.getKv<PaymentTransaction[]>('paymentTransactions', []);
      const newTx: PaymentTransaction = {
        id: generateId('ptx'),
        orderId: order.id,
        orderNumber: order.orderNumber,
        entityType: order.entityType ?? 'CUSTOMER',
        customerId: order.customerId ?? null,
        partnerId: order.partnerId ?? null,
        transactionType: order.amountPaidRp <= 0 && nextPaid < order.totalBillRp ? 'DP' : 'PAYMENT',
        amountRp: amount,
        method: method || 'Tunai',
        paymentDateMillis: now,
        notes: notes?.trim() || 'Pembayaran bertahap / pelunasan',
        reversedTransactionId: null,
        actorId: actor.id,
        actorName: actor.displayName,
        createdAt: now,
      };
      this.setKv('paymentTransactions', [newTx, ...txs], now);

      this.insertAuditLog(
        actor,
        'RECORD_POS_PAYMENT',
        'Order',
        order.id,
        `Pembayaran ${order.orderNumber} +Rp${amount.toLocaleString('id-ID')} (${method})`
      );
      return this.getFullSnapshot();
    });
  }

  reverseOrderPayment(params: {
    actorId?: string;
    orderId: string;
    transactionId: string;
    reason: string;
    mode?: 'REFUND' | 'REVERSAL';
  }): ServerStateSnapshot {
    const actor = this.requireAdminOrOwner(params.actorId);
    const reason = (params.reason || '').trim();
    if (!reason) {
      throw new QueueEngineError(400, 'REASON_REQUIRED', 'Alasan reversal / refund wajib diisi.');
    }
    return this.runTx(() => {
      const row = this.db.prepare('SELECT data_json FROM orders WHERE id = ?').get(params.orderId) as { data_json: string } | undefined;
      if (!row) throw new QueueEngineError(404, 'ORDER_NOT_FOUND', 'Order tidak ditemukan.');
      const order = JSON.parse(row.data_json) as Order;

      const txs = this.getKv<PaymentTransaction[]>('paymentTransactions', []);
      const orig = txs.find((t) => t.id === params.transactionId && t.orderId === order.id);
      if (!orig || orig.amountRp <= 0) {
        throw new QueueEngineError(404, 'PAYMENT_TX_NOT_FOUND', 'Transaksi pembayaran sumber tidak ditemukan.');
      }
      const alreadyReversed = txs.some((t) => t.reversedTransactionId === orig.id);
      if (alreadyReversed) {
        throw new QueueEngineError(409, 'ALREADY_REVERSED', 'Transaksi pembayaran ini sudah di-reversal sebelumnya.');
      }

      const now = Date.now();
      const reversalTx: PaymentTransaction = {
        id: generateId('ptx'),
        orderId: order.id,
        orderNumber: order.orderNumber,
        entityType: order.entityType ?? 'CUSTOMER',
        customerId: order.customerId ?? null,
        partnerId: order.partnerId ?? null,
        transactionType: params.mode === 'REFUND' ? 'REFUND' : 'REVERSAL',
        amountRp: -Math.abs(orig.amountRp),
        method: orig.method,
        paymentDateMillis: now,
        notes: `${params.mode === 'REFUND' ? 'Refund' : 'Reversal'}: ${reason}`,
        reversedTransactionId: orig.id,
        actorId: actor.id,
        actorName: actor.displayName,
        createdAt: now,
      };
      this.setKv('paymentTransactions', [reversalTx, ...txs], now);

      const nextPaid = Math.max(0, order.amountPaidRp - Math.abs(orig.amountRp));
      const nextStatus: OrderPaymentStatus =
        params.mode === 'REFUND' && nextPaid === 0
          ? 'REFUNDED'
          : nextPaid <= 0
            ? 'UNPAID'
            : nextPaid >= order.totalBillRp
              ? 'PAID'
              : 'PARTIAL';

      this.saveOrder({
        ...order,
        amountPaidRp: nextPaid,
        downPaymentRp: Math.min(order.downPaymentRp, nextPaid),
        paymentStatus: nextStatus,
        updatedAt: now,
      });

      this.insertAuditLog(
        actor,
        'REVERSE_PAYMENT',
        'Order',
        order.id,
        `Reversal pembayaran ${order.orderNumber} -Rp${Math.abs(orig.amountRp).toLocaleString('id-ID')} (${reason})`
      );
      return this.getFullSnapshot();
    });
  }

  updateShoeDeadline(params: {
    actorId?: string;
    shoeId: string;
    deadlineMillis: number;
    reason?: string;
  }): ServerStateSnapshot {
    const actor = this.requireAdminOrOwner(params.actorId);
    return this.runTx(() => {
      const sRow = this.db.prepare('SELECT data_json FROM shoes WHERE id = ?').get(params.shoeId) as { data_json: string } | undefined;
      if (!sRow) throw new QueueEngineError(404, 'SHOE_NOT_FOUND', 'Sepatu tidak ditemukan.');
      const shoe = JSON.parse(sRow.data_json) as Shoe;
      const now = Date.now();
      const oldDeadline = shoe.deadlineMillis;
      const nextDeadline = Number(params.deadlineMillis);
      if (!Number.isFinite(nextDeadline) || nextDeadline <= 0) {
        throw new QueueEngineError(400, 'INVALID_DEADLINE', 'Timestamp deadline tidak valid.');
      }

      this.saveShoe({ ...shoe, deadlineMillis: nextDeadline, updatedAt: now });
      const shoeAssignments = (
        this.db.prepare('SELECT data_json FROM work_assignments WHERE shoe_id = ?').all(shoe.id) as Array<{ data_json: string }>
      ).map((r) => JSON.parse(r.data_json) as WorkAssignment);
      shoeAssignments.forEach((a) => {
        if (a.status !== 'APPROVED' && a.status !== 'ARCHIVED') {
          this.saveAssignment({ ...a, deadlineMillis: nextDeadline, updatedAt: now });
        }
      });

      this.insertAuditLog(
        actor,
        'UPDATE_SHOE_DEADLINE',
        'Shoe',
        shoe.id,
        `Deadline ${shoe.queueCode || shoe.shoeCode} diubah (${new Date(oldDeadline).toISOString()} -> ${new Date(nextDeadline).toISOString()})`,
        {
          workOrderCode: shoe.shoeCode,
          oldValue: String(oldDeadline),
          newValue: String(nextDeadline),
          reason: params.reason?.trim() || 'Penyesuaian deadline operasional',
        }
      );
      return this.getFullSnapshot();
    });
  }

  upsertCustomer(actorId: string | undefined, input: Partial<Customer> & { name: string }): { customer: Customer; snapshot: ServerStateSnapshot } {
    const actor = this.requireManager(actorId);
    if (!input.name || !input.name.trim()) {
      throw new QueueEngineError(400, 'INVALID_CUSTOMER', 'Nama customer wajib diisi.');
    }
    return this.runTx(() => {
      const now = Date.now();
      const customers = this.getKv<Customer[]>('customers', []);
      const idx = input.id ? customers.findIndex((c) => c.id === input.id) : -1;
      let saved: Customer;
      let nextCustomers: Customer[];

      if (idx >= 0) {
        saved = {
          ...customers[idx],
          name: input.name.trim(),
          phone: (input.phone ?? customers[idx].phone).trim(),
          address: input.address !== undefined ? input.address : customers[idx].address,
          notes: input.notes !== undefined ? input.notes : customers[idx].notes,
          segment: input.segment ?? customers[idx].segment,
          updatedAt: now,
        };
        nextCustomers = customers.map((c, i) => (i === idx ? saved : c));
      } else {
        const id = input.id || generateId('cust');
        const customerCode = input.customerCode || `CUST-${String(customers.length + 1).padStart(4, '0')}`;
        saved = {
          id,
          customerCode,
          name: input.name.trim(),
          phone: (input.phone ?? '').trim(),
          address: input.address ?? null,
          firstTxAt: null,
          lastTxAt: null,
          totalOrders: 0,
          totalPairs: 0,
          totalSpentRp: 0,
          segment: input.segment ?? 'NEW',
          notes: input.notes ?? null,
          createdAt: now,
          updatedAt: now,
        };
        nextCustomers = [saved, ...customers];
      }
      this.setKv('customers', nextCustomers, now);
      this.insertAuditLog(actor, idx >= 0 ? 'UPDATE_CUSTOMER' : 'CREATE_CUSTOMER', 'Customer', saved.id, `${saved.customerCode} • ${saved.name}`);
      return { customer: saved, snapshot: this.getFullSnapshot() };
    });
  }

  deleteCustomer(actorId: string | undefined, customerId: string): ServerStateSnapshot {
    const actor = this.requireAdminOrOwner(actorId);
    return this.runTx(() => {
      const now = Date.now();
      const customers = this.getKv<Customer[]>('customers', []);
      const target = customers.find((c) => c.id === customerId);
      if (!target) throw new QueueEngineError(404, 'CUSTOMER_NOT_FOUND', 'Customer tidak ditemukan.');
      this.setKv('customers', customers.filter((c) => c.id !== customerId), now);
      this.insertAuditLog(actor, 'DELETE_CUSTOMER', 'Customer', customerId, `Hapus customer ${target.name}`);
      return this.getFullSnapshot();
    });
  }

  upsertPartner(actorId: string | undefined, input: Partial<Partner> & { partnerName: string }): { partner: Partner; snapshot: ServerStateSnapshot } {
    const actor = this.requireManager(actorId);
    if (!input.partnerName || !input.partnerName.trim()) {
      throw new QueueEngineError(400, 'INVALID_PARTNER', 'Nama mitra wajib diisi.');
    }
    return this.runTx(() => {
      const now = Date.now();
      const partners = this.getKv<Partner[]>('partners', []);
      const idx = input.id ? partners.findIndex((p) => p.id === input.id) : -1;
      let saved: Partner;
      let nextPartners: Partner[];

      if (idx >= 0) {
        const cur = partners[idx];
        saved = {
          ...cur,
          partnerName: input.partnerName.trim(),
          contactPerson: (input.contactPerson ?? cur.contactPerson).trim(),
          phone: (input.phone ?? cur.phone).trim(),
          address: input.address !== undefined ? input.address : cur.address,
          partnerType: input.partnerType ?? cur.partnerType,
          paymentTerms: (input.paymentTerms ?? cur.paymentTerms).trim() || 'Tempo 7 Hari',
          status: input.status ?? cur.status,
          notes: input.notes !== undefined ? input.notes : cur.notes,
          pricingRules: input.pricingRules ?? cur.pricingRules,
          updatedAt: now,
        };
        nextPartners = partners.map((p, i) => (i === idx ? saved : p));
      } else {
        const id = input.id || generateId('mtr');
        const partnerCode = input.partnerCode || `MTR-${String(partners.length + 1).padStart(3, '0')}`;
        saved = {
          id,
          partnerCode,
          partnerName: input.partnerName.trim(),
          contactPerson: (input.contactPerson ?? '').trim(),
          phone: (input.phone ?? '').trim(),
          address: input.address ?? null,
          partnerType: input.partnerType ?? 'RESELLER',
          paymentTerms: (input.paymentTerms ?? 'Tempo 7 Hari').trim(),
          status: input.status ?? 'ACTIVE',
          notes: input.notes ?? null,
          pricingRules: input.pricingRules ?? [],
          createdAt: now,
          updatedAt: now,
        };
        nextPartners = [saved, ...partners];
      }
      this.setKv('partners', nextPartners, now);
      this.insertAuditLog(actor, idx >= 0 ? 'UPDATE_PARTNER' : 'CREATE_PARTNER', 'Partner', saved.id, `${saved.partnerCode} • ${saved.partnerName}`);
      return { partner: saved, snapshot: this.getFullSnapshot() };
    });
  }

  deletePartner(actorId: string | undefined, partnerId: string): ServerStateSnapshot {
    const actor = this.requireAdminOrOwner(actorId);
    return this.runTx(() => {
      const now = Date.now();
      const partners = this.getKv<Partner[]>('partners', []);
      const target = partners.find((p) => p.id === partnerId);
      if (!target) throw new QueueEngineError(404, 'PARTNER_NOT_FOUND', 'Mitra tidak ditemukan.');
      this.setKv('partners', partners.filter((p) => p.id !== partnerId), now);
      this.insertAuditLog(actor, 'DELETE_PARTNER', 'Partner', partnerId, `Hapus mitra ${target.partnerName}`);
      return this.getFullSnapshot();
    });
  }

  addPairInventoryUsage(params: {
    actorId?: string;
    shoeId: string;
    inventoryItemId: string;
    quantityUsed: number;
    unit?: string;
    status?: PairInventoryUsageStatus;
    notes?: string;
  }): ServerStateSnapshot {
    const actor = this.requireActor(params.actorId);
    const qty = Number(params.quantityUsed) || 0;
    if (qty <= 0) {
      throw new QueueEngineError(400, 'INVALID_QUANTITY', 'Jumlah pemakaian barang harus lebih dari 0.');
    }

    return this.runTx(() => {
      const sRow = this.db.prepare('SELECT data_json FROM shoes WHERE id = ?').get(params.shoeId) as { data_json: string } | undefined;
      if (!sRow) throw new QueueEngineError(404, 'SHOE_NOT_FOUND', 'Pair sepatu tidak ditemukan.');
      const shoe = JSON.parse(sRow.data_json) as Shoe;

      const items = this.getKv<InventoryItem[]>('inventoryItems', []);
      const itemIdx = items.findIndex((i) => i.id === params.inventoryItemId);
      if (itemIdx < 0) throw new QueueEngineError(404, 'INVENTORY_NOT_FOUND', 'Barang inventory tidak ditemukan.');
      const item = items[itemIdx];

      const status: PairInventoryUsageStatus = params.status ?? 'CONSUMED';
      const deductsStock = status === 'ISSUED' || status === 'CONSUMED';
      const countsAsHpp = status === 'CONSUMED';

      const now = Date.now();
      const stockBefore = item.currentStock;
      if (deductsStock && stockBefore < qty) {
        throw new QueueEngineError(
          409,
          'INSUFFICIENT_STOCK',
          `Stok ${item.name} tidak mencukupi (tersedia ${stockBefore} ${item.unit}, diminta ${qty}).`
        );
      }

      const stockAfter = deductsStock ? stockBefore - qty : stockBefore;
      const totalCostRp = Math.round(qty * item.unitCostRp);
      const updatedItems = [...items];
      if (deductsStock) {
        updatedItems[itemIdx] = { ...item, currentStock: stockAfter, updatedAt: now };
        this.setKv('inventoryItems', updatedItems, now);

        const movements = this.getKv<InventoryMovement[]>('inventoryMovements', []);
        this.setKv(
          'inventoryMovements',
          [
            {
              id: generateId('mov'),
              itemId: item.id,
              itemName: item.name,
              movementType: 'STOCK_OUT_ORDER',
              quantityDelta: -qty,
              stockBefore,
              stockAfter,
              unitCostRp: item.unitCostRp,
              referenceOrderId: shoe.orderId,
              referenceOrderNumber: shoe.orderNumber,
              referenceShoeCode: shoe.shoeCode,
              notes: params.notes?.trim() || `Pemakaian ${status} pada pair ${shoe.queueCode || shoe.shoeCode}`,
              actorUid: actor.id,
              actorName: actor.displayName,
              createdAt: now,
            },
            ...movements,
          ],
          now
        );
      }

      const usage: PairInventoryUsage = {
        id: generateId('piu'),
        orderId: shoe.orderId,
        orderNumber: shoe.orderNumber,
        shoeId: shoe.id,
        shoeCode: shoe.shoeCode,
        inventoryItemId: item.id,
        inventoryItemName: item.name,
        unit: params.unit?.trim() || item.unit,
        quantityUsed: qty,
        unitCostRp: item.unitCostRp,
        totalCostRp,
        stockBefore,
        stockAfter,
        status,
        notes: params.notes?.trim() || null,
        actorId: actor.id,
        actorName: actor.displayName,
        createdAt: now,
        updatedAt: now,
      };
      const usages = this.getKv<PairInventoryUsage[]>('pairInventoryUsage', []);
      this.setKv('pairInventoryUsage', [usage, ...usages], now);

      if (countsAsHpp) {
        this.saveShoe({
          ...shoe,
          directMaterialCostRp: Math.max(0, shoe.directMaterialCostRp + totalCostRp),
          updatedAt: now,
        });
      }

      this.insertAuditLog(
        actor,
        'PAIR_INVENTORY_USAGE',
        'Shoe',
        shoe.id,
        `Pair ${shoe.shoeCode} memakai ${qty} ${usage.unit} ${item.name} (${status}) -> ${totalCostRp.toLocaleString('id-ID')}`
      );
      return this.getFullSnapshot();
    });
  }

  updatePairInventoryUsageStatus(params: {
    actorId?: string;
    usageId: string;
    status: PairInventoryUsageStatus;
    notes?: string;
  }): ServerStateSnapshot {
    const actor = this.requireActor(params.actorId);
    return this.runTx(() => {
      const usages = this.getKv<PairInventoryUsage[]>('pairInventoryUsage', []);
      const uIdx = usages.findIndex((u) => u.id === params.usageId);
      if (uIdx < 0) throw new QueueEngineError(404, 'USAGE_NOT_FOUND', 'Catatan pemakaian bahan tidak ditemukan.');
      const cur = usages[uIdx];
      if (cur.status === params.status) return this.getFullSnapshot();

      const wasDeducted = cur.status === 'ISSUED' || cur.status === 'CONSUMED';
      const willDeduct = params.status === 'ISSUED' || params.status === 'CONSUMED';
      const wasConsumed = cur.status === 'CONSUMED';
      const willConsume = params.status === 'CONSUMED';

      const now = Date.now();
      const items = this.getKv<InventoryItem[]>('inventoryItems', []);
      const itemIdx = items.findIndex((i) => i.id === cur.inventoryItemId);
      let stockBefore = cur.stockBefore;
      let stockAfter = cur.stockAfter;

      if (itemIdx >= 0) {
        const item = items[itemIdx];
        if (!wasDeducted && willDeduct) {
          if (item.currentStock < cur.quantityUsed) {
            throw new QueueEngineError(409, 'INSUFFICIENT_STOCK', `Stok ${item.name} tidak mencukupi.`);
          }
          stockBefore = item.currentStock;
          stockAfter = stockBefore - cur.quantityUsed;
          const nextItems = [...items];
          nextItems[itemIdx] = { ...item, currentStock: stockAfter, updatedAt: now };
          this.setKv('inventoryItems', nextItems, now);
          const movements = this.getKv<InventoryMovement[]>('inventoryMovements', []);
          this.setKv(
            'inventoryMovements',
            [
              {
                id: generateId('mov'),
                itemId: item.id,
                itemName: item.name,
                movementType: 'STOCK_OUT_ORDER',
                quantityDelta: -cur.quantityUsed,
                stockBefore,
                stockAfter,
                unitCostRp: cur.unitCostRp,
                referenceOrderId: cur.orderId,
                referenceOrderNumber: cur.orderNumber,
                referenceShoeCode: cur.shoeCode,
                notes: params.notes?.trim() || `Konfirmasi ${params.status} pada ${cur.shoeCode}`,
                actorUid: actor.id,
                actorName: actor.displayName,
                createdAt: now,
              },
              ...movements,
            ],
            now
          );
        } else if (wasDeducted && !willDeduct) {
          stockBefore = item.currentStock;
          stockAfter = stockBefore + cur.quantityUsed;
          const nextItems = [...items];
          nextItems[itemIdx] = { ...item, currentStock: stockAfter, updatedAt: now };
          this.setKv('inventoryItems', nextItems, now);
          const movements = this.getKv<InventoryMovement[]>('inventoryMovements', []);
          this.setKv(
            'inventoryMovements',
            [
              {
                id: generateId('mov'),
                itemId: item.id,
                itemName: item.name,
                movementType: 'ADJUSTMENT',
                quantityDelta: cur.quantityUsed,
                stockBefore,
                stockAfter,
                unitCostRp: cur.unitCostRp,
                referenceOrderId: cur.orderId,
                referenceOrderNumber: cur.orderNumber,
                referenceShoeCode: cur.shoeCode,
                notes: params.notes?.trim() || `Reversal / pengembalian stok (${params.status}) dari ${cur.shoeCode}`,
                actorUid: actor.id,
                actorName: actor.displayName,
                createdAt: now,
              },
              ...movements,
            ],
            now
          );
        }
      }

      const sRow = this.db.prepare('SELECT data_json FROM shoes WHERE id = ?').get(cur.shoeId) as { data_json: string } | undefined;
      if (sRow) {
        const shoe = JSON.parse(sRow.data_json) as Shoe;
        let nextMatCost = shoe.directMaterialCostRp;
        if (!wasConsumed && willConsume) nextMatCost += cur.totalCostRp;
        if (wasConsumed && !willConsume) nextMatCost = Math.max(0, nextMatCost - cur.totalCostRp);
        if (nextMatCost !== shoe.directMaterialCostRp) {
          this.saveShoe({ ...shoe, directMaterialCostRp: nextMatCost, updatedAt: now });
        }
      }

      const nextUsages = usages.map((u, i) =>
        i === uIdx
          ? {
              ...u,
              status: params.status,
              stockBefore,
              stockAfter,
              notes: params.notes?.trim() || u.notes,
              updatedAt: now,
            }
          : u
      );
      this.setKv('pairInventoryUsage', nextUsages, now);
      this.insertAuditLog(
        actor,
        'UPDATE_PAIR_INVENTORY_STATUS',
        'Shoe',
        cur.shoeId,
        `${cur.shoeCode} ${cur.inventoryItemName}: ${cur.status} -> ${params.status}`
      );
      return this.getFullSnapshot();
    });
  }

  requestHold(params: {
    actorId?: string;
    shoeId: string;
    reason: string;
    requestedDurationMinutes: number;
  }): { request: HoldRequest; snapshot: ServerStateSnapshot } {
    const actor = this.requireActor(params.actorId);
    const reason = (params.reason || '').trim();
    if (!reason) {
      throw new QueueEngineError(400, 'REASON_REQUIRED', 'Alasan pengajuan Hold wajib diisi.');
    }
    const duration = Math.max(15, Number(params.requestedDurationMinutes) || 60);

    return this.runTx(() => {
      const sRow = this.db.prepare('SELECT data_json FROM shoes WHERE id = ?').get(params.shoeId) as { data_json: string } | undefined;
      if (!sRow) throw new QueueEngineError(404, 'SHOE_NOT_FOUND', 'Pair sepatu tidak ditemukan.');
      const shoe = JSON.parse(sRow.data_json) as Shoe;

      const technicians = this.getKv<Technician[]>('technicians', []);
      const tech = technicians.find((t) => t.id === actor.linkedTechnicianId || t.linkedAccountId === actor.id);

      const now = Date.now();
      const reqRecord: HoldRequest = {
        id: generateId('hreq'),
        shoeId: shoe.id,
        shoeCode: shoe.shoeCode,
        orderId: shoe.orderId,
        orderNumber: shoe.orderNumber,
        technicianId: tech?.id ?? actor.id,
        technicianName: tech?.name ?? actor.displayName,
        requestedByAccountId: actor.id,
        reason,
        requestedDurationMinutes: duration,
        status: 'PENDING',
        reviewedById: null,
        reviewedByName: null,
        reviewNotes: null,
        reviewedAt: null,
        releasedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      const existing = this.getKv<HoldRequest[]>('holdRequests', []);
      this.setKv('holdRequests', [reqRecord, ...existing], now);

      this.notifyManagers({
        workOrderId: shoe.id,
        shoeCode: shoe.shoeCode,
        type: 'HOLD',
        title: 'Pengajuan Hold Baru',
        message: `${reqRecord.technicianName} mengajukan Hold untuk ${shoe.queueCode || shoe.shoeCode} (${duration} mnt): ${reason}`,
        keyPrefix: `hold_req:${reqRecord.id}`,
        deepLinkScreen: 'production_control_center',
      });

      this.insertAuditLog(
        actor,
        'REQUEST_HOLD',
        'HoldRequest',
        reqRecord.id,
        `${reqRecord.technicianName} mengajukan Hold ${shoe.shoeCode} (${duration} mnt): ${reason}`
      );
      return { request: reqRecord, snapshot: this.getFullSnapshot() };
    });
  }

  reviewHoldRequest(params: {
    actorId?: string;
    requestId: string;
    decision: 'APPROVED' | 'REJECTED';
    reviewNotes?: string;
  }): ServerStateSnapshot {
    const reviewer = this.requireAdminOrOwner(params.actorId);
    return this.runTx(() => {
      const requests = this.getKv<HoldRequest[]>('holdRequests', []);
      const idx = requests.findIndex((r) => r.id === params.requestId);
      if (idx < 0) throw new QueueEngineError(404, 'HOLD_REQUEST_NOT_FOUND', 'Pengajuan Hold tidak ditemukan.');
      const req = requests[idx];

      if (req.requestedByAccountId === reviewer.id) {
        throw new QueueEngineError(403, 'FORBIDDEN_SELF_APPROVAL', 'Pengaju Hold tidak diizinkan menyetujui pengajuannya sendiri.');
      }
      if (req.status !== 'PENDING') {
        throw new QueueEngineError(409, 'HOLD_REQUEST_ALREADY_REVIEWED', 'Pengajuan Hold ini sudah ditinjau.');
      }

      const now = Date.now();
      const notes = params.reviewNotes?.trim() || req.reason;
      const updatedReq: HoldRequest = {
        ...req,
        status: params.decision,
        reviewedById: reviewer.id,
        reviewedByName: reviewer.displayName,
        reviewNotes: notes,
        reviewedAt: now,
        updatedAt: now,
      };
      this.setKv(
        'holdRequests',
        requests.map((r, i) => (i === idx ? updatedReq : r)),
        now
      );

      if (params.decision === 'APPROVED') {
        const sRow = this.db.prepare('SELECT data_json FROM shoes WHERE id = ?').get(req.shoeId) as { data_json: string } | undefined;
        if (sRow) {
          const shoe = JSON.parse(sRow.data_json) as Shoe;
          this.saveShoe({
            ...shoe,
            queueStatus: 'HOLD',
            holdReason: req.reason,
            heldById: reviewer.id,
            heldAtMillis: now,
            updatedAt: now,
          });
        }
        this.recomputeAllStageQueues();
      }

      this.emitNotification({
        userId: req.requestedByAccountId,
        workOrderId: req.shoeId,
        shoeCode: req.shoeCode,
        type: params.decision === 'APPROVED' ? 'HOLD_APPROVED' : 'HOLD_REJECTED',
        title: params.decision === 'APPROVED' ? 'Pengajuan Hold Disetujui' : 'Pengajuan Hold Ditolak',
        message: `${req.shoeCode}: ${params.decision === 'APPROVED' ? 'Disetujui masuk status HOLD' : 'Ditolak'} oleh ${reviewer.displayName} (${notes}).`,
        idempotencyKey: `hold_decision:${req.id}:${params.decision}`,
        deepLinkScreen: 'production_queue',
      });

      this.insertAuditLog(
        reviewer,
        params.decision === 'APPROVED' ? 'APPROVE_HOLD_REQUEST' : 'REJECT_HOLD_REQUEST',
        'HoldRequest',
        req.id,
        `${reviewer.displayName} ${params.decision} Hold ${req.shoeCode}: ${notes}`
      );
      return this.getFullSnapshot();
    });
  }

  addGoogleSyncLog(
    actorId: string | undefined,
    entry: Omit<GoogleSyncLog, 'id' | 'actorId' | 'actorName' | 'createdAt'>
  ): ServerStateSnapshot {
    const actor = this.requireManager(actorId);
    return this.runTx(() => {
      const now = Date.now();
      const logs = this.getKv<GoogleSyncLog[]>('googleSyncLogs', []);
      const nextLog: GoogleSyncLog = {
        ...entry,
        id: generateId('gsync'),
        actorId: actor.id,
        actorName: actor.displayName,
        createdAt: now,
      };
      this.setKv('googleSyncLogs', [nextLog, ...logs].slice(0, 100), now);
      this.insertAuditLog(actor, 'GOOGLE_WORKSPACE_SYNC', 'GoogleSyncLog', nextLog.id, `${nextLog.syncType}: ${nextLog.message}`);
      return this.getFullSnapshot();
    });
  }

  updateShoeFinancials(actorId: string | undefined, shoeId: string, posPriceRp: number, directMaterialCostRp: number): ServerStateSnapshot {
    const actor = this.requireManager(actorId);
    return this.runTx(() => {
      const sRow = this.db.prepare('SELECT data_json FROM shoes WHERE id = ?').get(shoeId) as { data_json: string } | undefined;
      if (!sRow) throw new QueueEngineError(404, 'SHOE_NOT_FOUND', 'Sepatu tidak ditemukan.');
      const targetShoe = JSON.parse(sRow.data_json) as Shoe;
      const now = Date.now();
      const updatedShoe: Shoe = {
        ...targetShoe,
        posPriceRp: Math.max(0, posPriceRp),
        directMaterialCostRp: Math.max(0, directMaterialCostRp),
        updatedAt: now,
      };
      this.saveShoe(updatedShoe);

      const orderShoes = (
        this.db.prepare('SELECT data_json FROM shoes WHERE order_id = ?').all(targetShoe.orderId) as Array<{ data_json: string }>
      ).map((r) => JSON.parse(r.data_json) as Shoe);
      const newSubtotal = orderShoes.reduce((a, s) => a + s.posPriceRp, 0);

      const oRow = this.db.prepare('SELECT data_json FROM orders WHERE id = ?').get(targetShoe.orderId) as { data_json: string } | undefined;
      if (oRow) {
        const o = JSON.parse(oRow.data_json) as Order;
        const totalBill = Math.max(0, newSubtotal + o.expressFeeRp + o.deliveryFeeRp - o.discountRp);
        const paymentStatus: OrderPaymentStatus = o.amountPaidRp <= 0 ? 'UNPAID' : o.amountPaidRp >= totalBill ? 'PAID' : 'DP';
        this.saveOrder({ ...o, posSubtotalRp: newSubtotal, totalBillRp: totalBill, paymentStatus, updatedAt: now });
      }
      this.insertAuditLog(actor, 'UPDATE_SHOE_FINANCIALS', 'Shoe', shoeId, `Update harga/HPP ${targetShoe.shoeCode}`);
      return this.getFullSnapshot();
    });
  }

  deleteOrder(actorId: string | undefined, orderId: string): ServerStateSnapshot {
    const actor = this.requireManager(actorId);
    return this.runTx(() => {
      const oRow = this.db.prepare('SELECT data_json FROM orders WHERE id = ?').get(orderId) as { data_json: string } | undefined;
      const order = oRow ? (JSON.parse(oRow.data_json) as Order) : null;
      this.db.prepare('DELETE FROM orders WHERE id = ?').run(orderId);
      this.recomputeAllStageQueues();
      this.insertAuditLog(actor, 'DELETE_ORDER', 'Order', orderId, `Hapus order ${order?.orderNumber ?? orderId}`);
      return this.getFullSnapshot();
    });
  }

  updateOrderStatus(actorId: string | undefined, orderId: string, status: OrderStatus): ServerStateSnapshot {
    const actor = this.requireManager(actorId);
    return this.runTx(() => {
      const row = this.db.prepare('SELECT data_json FROM orders WHERE id = ?').get(orderId) as { data_json: string } | undefined;
      if (!row) throw new QueueEngineError(404, 'ORDER_NOT_FOUND', 'Order tidak ditemukan.');
      const order = JSON.parse(row.data_json) as Order;
      const now = Date.now();
      this.saveOrder({ ...order, status, updatedAt: now });
      this.insertAuditLog(actor, 'UPDATE_ORDER_STATUS', 'Order', orderId, `${order.orderNumber}: ${order.status} -> ${status}`);
      return this.getFullSnapshot();
    });
  }

  addOrderPhotos(
    actorId: string | undefined,
    orderId: string,
    photos: Array<{ dataUrl: string; sizeBytes: number; docType: OrderPhotoDocType; caption?: string; shoeId?: string | null }>
  ): ServerStateSnapshot {
    const actor = this.requireActor(actorId);
    return this.runTx(() => {
      const now = Date.now();
      const existing = this.getKv<OrderPhoto[]>('orderPhotos', []);
      const items: OrderPhoto[] = photos.map((p, i) => ({
        id: generateId('oph'),
        orderId,
        shoeId: p.shoeId ?? null,
        docType: p.docType,
        imageDataUrl: p.dataUrl,
        isPrimary: i === 0,
        caption: p.caption ?? 'Dokumentasi Order',
        uploadedById: actor.id,
        uploadedByName: actor.displayName,
        fileSizeBytes: p.sizeBytes,
        createdAt: now,
      }));
      this.setKv('orderPhotos', [...items, ...existing], now);
      return this.getFullSnapshot();
    });
  }

  loadDemoWorkshopData(actorId: string | undefined): ServerStateSnapshot {
    const actor = this.requireManager(actorId);
    this.runTx(() => {
      this.db.exec(`
        DELETE FROM qc_inspections;
        DELETE FROM technician_earnings;
        DELETE FROM production_stage_history;
        DELETE FROM production_queue_overrides;
        DELETE FROM notifications;
        DELETE FROM work_assignments;
        DELETE FROM shoes;
        DELETE FROM orders;
        DELETE FROM idempotency_keys;
      `);
      const now = Date.now();
      const settings = this.getKv<SystemSettings>('settings', createDefaultSystemSettings(now));
      this.setKv('settings', { ...settings, orderSequence: 0, updatedAt: now }, now);
      this.setKv('workPhotos', [], now);
      this.setKv('orderPhotos', [], now);
    });

    const now = Date.now();
    const hour = 3_600_000;
    const day = 86_400_000;

    // 1. Order pertama (ORD-0001): 2 pasang Reglue + Deep Clean (masuk lebih awal -> Antrean #1)
    const o1 = this.createOrderWithShoes(actor.id, {
      customerName: 'Raka Pratama',
      customerPhone: '081234509876',
      notes: 'Sepatu lari & sneaker harian, sol depan renggang',
      deadlineHours: 36,
      createdAtOverride: now - 5 * hour,
      shoes: [
        {
          brand: 'Adidas',
          model: 'Samba OG',
          color: 'Hitam/Gum',
          material: 'Suede & Leather',
          serviceCode: 'REGLUE',
          initialConditionNotes: 'Outsole depan renggang perlu buffing & bonding',
          serviceCatalogCode: 'REGLUE_TOTAL',
          catalogDisplayName: 'Reglue Total',
          financialCategory: 'REPAIR_STRUCTURAL',
          posPriceRp: 125_000,
          directMaterialCostRp: 26_000,
          inventoryUsageQty: 0,
        },
        {
          brand: 'Nike',
          model: 'Pegasus 40',
          color: 'Putih/Biru',
          material: 'Mesh',
          serviceCode: 'DEEP_CLEAN',
          initialConditionNotes: 'Noda lumpur di toebox & midsole',
          serviceCatalogCode: 'DEEP_CLEAN_WHITE_MESH',
          catalogDisplayName: 'Deep Clean - White Mesh',
          financialCategory: 'DEEP_CLEANING',
          posPriceRp: 80_000,
          directMaterialCostRp: 14_000,
          inventoryUsageQty: 0,
        },
      ],
      billing: {
        expressFeeRp: 0,
        deliveryFeeRp: 0,
        discountRp: 0,
        amountPaidRp: 205_000,
        paymentMethod: 'QRIS',
        orderSource: 'POS_COUNTER',
      },
    });

    // 2. Order kedua (ORD-0002): 1 pasang Reglue masuk belakangan -> Antrean #2 (terkunci FIFO di Buffing sampai RS-001 claim/selesai)
    this.createOrderWithShoes(actor.id, {
      customerName: 'Nadia Kusuma',
      customerPhone: '081998877665',
      notes: 'Reglue minor sisi kanan & kiri',
      deadlineHours: 48,
      createdAtOverride: now - 3 * hour,
      shoes: [
        {
          brand: 'Vans',
          model: 'Old Skool',
          color: 'Hitam/Putih',
          material: 'Canvas & Suede',
          serviceCode: 'REGLUE',
          initialConditionNotes: 'Foxing tape samping terlepas',
          serviceCatalogCode: 'REGLUE_VULCANIZED',
          catalogDisplayName: 'Reglue Vulcanized',
          financialCategory: 'REPAIR_STRUCTURAL',
          posPriceRp: 110_000,
          directMaterialCostRp: 22_000,
          inventoryUsageQty: 0,
        },
      ],
      billing: {
        expressFeeRp: 0,
        deliveryFeeRp: 20_000,
        discountRp: 0,
        amountPaidRp: 100_000,
        paymentMethod: 'Transfer Bank',
        orderSource: 'WHATSAPP',
      },
    });

    // 3. Order ketiga (ORD-0003): Swap Sole Vibram & Unyellowing untuk menunjukkan workflow paralel independen
    const o3 = this.createOrderWithShoes(actor.id, {
      customerName: 'Bagas Wijaya',
      customerPhone: '085611223344',
      notes: 'Swap sole Vibram + unyellowing midsole Jordan',
      deadlineHours: 60,
      createdAtOverride: now - 2 * hour,
      shoes: [
        {
          brand: 'Salomon',
          model: 'XT-6',
          color: 'Olive',
          material: 'Synthetics',
          serviceCode: 'SWAP_SOLE',
          initialConditionNotes: 'Ganti tapak Vibram full',
          serviceCatalogCode: 'CUSTOM_SOLE_VIBRAM',
          catalogDisplayName: 'Custom Sole - Vibram',
          financialCategory: 'REPAIR_STRUCTURAL',
          posPriceRp: 450_000,
          directMaterialCostRp: 210_000,
          inventoryUsageQty: 1,
        },
        {
          brand: 'Jordan',
          model: '1 Low',
          color: 'Putih/Merah',
          material: 'Leather',
          serviceCode: 'UNYELLOWING',
          initialConditionNotes: 'Midsole menguning perlu UV box',
          serviceCatalogCode: 'UNYELLOWING',
          catalogDisplayName: 'Unyellowing',
          financialCategory: 'RESTORATION_RECOLORING',
          posPriceRp: 90_000,
          directMaterialCostRp: 22_000,
          inventoryUsageQty: 0,
        },
      ],
      billing: {
        expressFeeRp: 35_000,
        deliveryFeeRp: 0,
        discountRp: 25_000,
        amountPaidRp: 300_000,
        paymentMethod: 'QRIS',
        orderSource: 'POS_COUNTER',
      },
    });

    // Simulasikan progres nyata untuk ORD-0001 Deep Clean (Nike Pegasus) selesai 2 tahap awal agar terlihat variasi status
    const snap1 = this.getFullSnapshot();
    const deepCleanFirstStage = snap1.assignments.find(
      (a) => a.orderId === o1.order.id && a.serviceCode === 'DEEP_CLEAN' && a.stageCode === 'INSPECTION'
    );
    if (deepCleanFirstStage) {
      const placeholderImg =
        'data:image/svg+xml;utf8,' +
        encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="100%" height="100%" fill="#101C28"/><text x="50%" y="50%" fill="#E5B339" font-family="sans-serif" font-size="16" text-anchor="middle">ReShoes SOP Photo</text></svg>'
        );
      this.claimStageTask({ actorId: 'acc_tek_02', assignmentId: deepCleanFirstStage.id, technicianId: 'tech_02' });
      this.startStageTask({ actorId: 'acc_tek_02', assignmentId: deepCleanFirstStage.id });
      this.uploadWorkPhoto({
        actorId: 'acc_tek_02',
        assignmentId: deepCleanFirstStage.id,
        photoType: 'BEFORE',
        imageDataUrl: placeholderImg,
        fileSizeBytes: 512,
        caption: 'Kondisi awal sebelum cleaning',
      });
      this.completeStageTask({
        actorId: 'acc_tek_02',
        assignmentId: deepCleanFirstStage.id,
        workNotes: 'Material mesh aman, noda lumpur siap masuk dry cleaning.',
      });
    }

    // Klaim tahap 1 Swap Sole (Inspection) oleh Andi agar terlihat status IN_PROGRESS pada dashboard
    const swapInspection = snap1.assignments.find(
      (a) => a.orderId === o3.order.id && a.serviceCode === 'SWAP_SOLE' && a.stageCode === 'INSPECTION'
    );
    if (swapInspection) {
      this.claimStageTask({ actorId: 'acc_tek_01', assignmentId: swapInspection.id, technicianId: 'tech_01' });
      this.startStageTask({ actorId: 'acc_tek_01', assignmentId: swapInspection.id });
    }

    // Seed 2 OPEX contoh jika belum ada
    const currentOpex = this.getKv<OperatingExpense[]>('operatingExpenses', []);
    if (currentOpex.length === 0) {
      this.setKv(
        'operatingExpenses',
        [
          {
            id: 'opex_d1',
            expenseDateMillis: now - 3 * day,
            categoryCode: 'RENT_UTILITIES',
            categoryName: 'Sewa & Utilitas',
            title: 'Listrik & Air Workshop',
            description: 'Tagihan utilitas bulanan workshop utama',
            amountRp: 120_000,
            paymentMethod: 'Transfer Bank',
            vendorName: 'PLN & PDAM',
            status: 'APPROVED',
            createdById: 'acc_owner',
            createdByName: 'Owner ReShoes',
            approvedById: 'acc_owner',
            createdAt: now - 3 * day,
            updatedAt: now - 3 * day,
          },
          {
            id: 'opex_d2',
            expenseDateMillis: now - day,
            categoryCode: 'PACKAGING_CONSUMABLES',
            categoryName: 'Packaging & Perlengkapan',
            title: 'Paper Bag & Silica Gel',
            description: 'Restock packaging serah terima order',
            amountRp: 45_000,
            paymentMethod: 'QRIS',
            vendorName: 'Toko Kemasan Jaya',
            status: 'APPROVED',
            createdById: 'acc_owner',
            createdByName: 'Owner ReShoes',
            approvedById: 'acc_owner',
            createdAt: now - day,
            updatedAt: now - day,
          },
        ],
        now
      );
    }

    this.insertAuditLog(actor, 'LOAD_DEMO_DATA', 'System', 'demo', `${APP_ROLE_LABELS[actor.role]} memuat skenario antrean FIFO workshop`);
    return this.getFullSnapshot();
  }

  clearAllOperationalData(actorId: string | undefined): ServerStateSnapshot {
    const actor = this.requireManager(actorId);
    if (actor.role !== 'OWNER') {
      throw new QueueEngineError(403, 'OWNER_ONLY', 'Hanya Owner yang dapat mereset seluruh data transaksi.');
    }
    return this.runTx(() => {
      this.db.exec(`
        DELETE FROM qc_inspections;
        DELETE FROM technician_earnings;
        DELETE FROM production_stage_history;
        DELETE FROM production_queue_overrides;
        DELETE FROM notifications;
        DELETE FROM production_audit_logs;
        DELETE FROM work_assignments;
        DELETE FROM shoes;
        DELETE FROM orders;
        DELETE FROM idempotency_keys;
      `);
      const now = Date.now();
      this.setKv('settings', createDefaultSystemSettings(now), now);
      this.setKv('inventoryMovements', [], now);
      this.setKv('pairInventoryUsage', [], now);
      this.setKv('paymentTransactions', [], now);
      this.setKv('holdRequests', [], now);
      this.setKv('reworkRecords', [], now);
      this.setKv('workPhotos', [], now);
      this.setKv('orderPhotos', [], now);
      this.setKv('payrolls', [], now);
      this.setKv('payrollPayments', [], now);
      this.setKv('adjustments', [], now);
      this.setKv('archiveBatches', [], now);
      this.setKv('auditLogs', [], now);
      this.setKv('operatingExpenses', [], now);
      this.setKv('otherFinancialEntries', [], now);
      this.setKv('financialSnapshots', [], now);
      this.setKv('whatsappLogs', [], now);
      return this.getFullSnapshot();
    });
  }

  generateMonthlyPayroll(
    actorId: string | undefined,
    periodMonth: string
  ): { generatedCount: number; snapshot: ServerStateSnapshot } {
    const actor = this.requireManager(actorId);
    return this.runTx(() => {
      const now = Date.now();
      const earningRows = this.db
        .prepare('SELECT id, data_json FROM technician_earnings WHERE period_month = ?')
        .all(periodMonth) as Array<{ id: string; data_json: string }>;
      const monthEarnings = earningRows.map((r) => JSON.parse(r.data_json) as TechnicianEarning);
      if (monthEarnings.length === 0) {
        return { generatedCount: 0, snapshot: this.getFullSnapshot() };
      }

      const byTech = new Map<string, TechnicianEarning[]>();
      monthEarnings.forEach((e) => {
        const list = byTech.get(e.technicianId) ?? [];
        list.push(e);
        byTech.set(e.technicianId, list);
      });

      const nextPayrolls = [...this.getKv<Payroll[]>('payrolls', [])];
      const earningPayrollMap = new Map<string, string>();

      byTech.forEach((list, techId) => {
        const existingIdx = nextPayrolls.findIndex((p) => p.technicianId === techId && p.periodMonth === periodMonth);
        const gross = list.reduce((a, b) => a + b.amountRp, 0);
        const techName = list[0].technicianName;

        if (existingIdx >= 0) {
          const existing = nextPayrolls[existingIdx];
          const net = Math.max(0, gross + existing.adjustmentTotalRp);
          const outstanding = Math.max(0, net - existing.totalPaidRp);
          nextPayrolls[existingIdx] = {
            ...existing,
            stageCount: list.length,
            grossEarningsRp: gross,
            outstandingRp: outstanding,
            updatedAt: now,
          };
          list.forEach((e) => earningPayrollMap.set(e.id, existing.id));
        } else {
          const pid = generateId('pay');
          nextPayrolls.unshift({
            id: pid,
            technicianId: techId,
            technicianName: techName,
            periodMonth,
            stageCount: list.length,
            grossEarningsRp: gross,
            adjustmentTotalRp: 0,
            totalPaidRp: 0,
            outstandingRp: gross,
            status: 'DRAFT',
            approvedById: null,
            createdAt: now,
            updatedAt: now,
          });
          list.forEach((e) => earningPayrollMap.set(e.id, pid));
        }
      });

      const updateStmt = this.db.prepare('UPDATE technician_earnings SET data_json = ? WHERE id = ?');
      monthEarnings.forEach((e) => {
        const mappedPayrollId = earningPayrollMap.get(e.id);
        if (mappedPayrollId) {
          updateStmt.run(JSON.stringify({ ...e, payrollId: mappedPayrollId }), e.id);
        }
      });

      this.setKv('payrolls', nextPayrolls, now);
      this.insertAuditLog(actor, 'GENERATE_PAYROLL', 'Payroll', periodMonth, `Generate payroll periode ${periodMonth}`);
      return { generatedCount: byTech.size, snapshot: this.getFullSnapshot() };
    });
  }

  recordPayrollPayment(
    actorId: string | undefined,
    params: {
      payrollId: string;
      amountRp: number;
      method: string;
      referenceNote?: string;
      receiptImageDataUrl?: string | null;
    }
  ): ServerStateSnapshot {
    const actor = this.requireManager(actorId);
    return this.runTx(() => {
      const now = Date.now();
      const payrolls = this.getKv<Payroll[]>('payrolls', []);
      const payroll = payrolls.find((p) => p.id === params.payrollId);
      if (!payroll) {
        throw new QueueEngineError(404, 'PAYROLL_NOT_FOUND', 'Data payroll tidak ditemukan.');
      }

      const amount = Math.max(0, Number(params.amountRp) || 0);
      if (amount <= 0) {
        throw new QueueEngineError(400, 'INVALID_AMOUNT', 'Nominal pembayaran gaji harus lebih dari Rp0.');
      }

      const pay: PayrollPayment = {
        id: generateId('ppay'),
        payrollId: payroll.id,
        technicianId: payroll.technicianId,
        technicianName: payroll.technicianName,
        periodMonth: payroll.periodMonth,
        amountRp: amount,
        method: params.method || 'Transfer Bank',
        referenceNote: params.referenceNote?.trim() || null,
        receiptImageDataUrl: params.receiptImageDataUrl ?? null,
        recordedById: actor.id,
        recordedByName: actor.displayName,
        createdAt: now,
      };

      const nextPaid = payroll.totalPaidRp + amount;
      const net = Math.max(0, payroll.grossEarningsRp + payroll.adjustmentTotalRp);
      const nextOutstanding = Math.max(0, net - nextPaid);
      const nextStatus = nextOutstanding <= 0 ? ('PAID' as const) : ('PARTIALLY_PAID' as const);

      const nextPayrolls = payrolls.map((p) =>
        p.id === payroll.id
          ? { ...p, totalPaidRp: nextPaid, outstandingRp: nextOutstanding, status: nextStatus, updatedAt: now }
          : p
      );
      const existingPayments = this.getKv<PayrollPayment[]>('payrollPayments', []);
      const nextPayments = [pay, ...existingPayments];

      this.setKv('payrolls', nextPayrolls, now);
      this.setKv('payrollPayments', nextPayments, now);

      const earningRows = this.db
        .prepare('SELECT id, data_json FROM technician_earnings WHERE technician_id = ? AND period_month = ?')
        .all(payroll.technicianId, payroll.periodMonth) as Array<{ id: string; data_json: string }>;
      const updateStmt = this.db.prepare('UPDATE technician_earnings SET data_json = ? WHERE id = ?');
      earningRows.forEach((r) => {
        const e = JSON.parse(r.data_json) as TechnicianEarning;
        updateStmt.run(
          JSON.stringify({ ...e, paidStatus: nextOutstanding <= 0 ? 'PAID' : 'PARTIALLY_PAID' }),
          r.id
        );
      });

      this.insertAuditLog(
        actor,
        'PAYROLL_PAYMENT',
        'Payroll',
        payroll.id,
        `Bayar ${payroll.technicianName} Rp${amount.toLocaleString('id-ID')} (${pay.method})`
      );
      return this.getFullSnapshot();
    });
  }

  executeArchiveReset(actorId: string | undefined, batchId: string): ServerStateSnapshot {
    const actor = this.requireManager(actorId);
    if (actor.role !== 'OWNER') {
      throw new QueueEngineError(403, 'OWNER_ONLY', 'Hanya Owner yang dapat mengeksekusi reset arsip.');
    }
    return this.runTx(() => {
      const now = Date.now();
      const batches = this.getKv<ArchiveBatch[]>('archiveBatches', []);
      const targetBatch = batches.find((b) => b.id === batchId);
      if (!targetBatch) {
        throw new QueueEngineError(404, 'BATCH_NOT_FOUND', 'Batch arsip tidak ditemukan.');
      }

      const orders = (
        this.db.prepare('SELECT data_json FROM orders').all() as Array<{ data_json: string }>
      ).map((r) => JSON.parse(r.data_json) as Order);
      const completedOrders = orders.filter((o) => !o.archived && o.status === 'COMPLETED');
      const completedOrderIds = new Set(completedOrders.map((o) => o.id));

      completedOrders.forEach((o) => {
        this.saveOrder({
          ...o,
          archived: true,
          status: 'ARCHIVED',
          archiveBatchId: batchId,
          updatedAt: now,
        });
      });

      this.getAllShoes().forEach((s) => {
        if (completedOrderIds.has(s.orderId) && !s.archived) {
          this.saveShoe({
            ...s,
            archived: true,
            status: 'ARCHIVED',
            archiveBatchId: batchId,
            updatedAt: now,
          });
        }
      });

      this.getAllAssignments().forEach((a) => {
        if (completedOrderIds.has(a.orderId) && !a.archived) {
          this.saveAssignment({
            ...a,
            archived: true,
            status: 'ARCHIVED',
            archiveBatchId: batchId,
            updatedAt: now,
          });
        }
      });

      const nextBatches = batches.map((b) =>
        b.id === batchId ? { ...b, status: 'RESET_EXECUTED' as const, updatedAt: now } : b
      );
      this.setKv('archiveBatches', nextBatches, now);

      const settings = this.getKv<SystemSettings>('settings', createDefaultSystemSettings(now));
      this.setKv(
        'settings',
        {
          ...settings,
          lastArchivePeriod: targetBatch.periodLabel ?? settings.lastArchivePeriod,
          updatedAt: now,
        },
        now
      );

      this.insertAuditLog(
        actor,
        'EXECUTE_ARCHIVE_RESET',
        'ArchiveBatch',
        batchId,
        `Reset operasional ${completedOrderIds.size} order selesai (data keuangan tetap utuh)`
      );
      return this.getFullSnapshot();
    });
  }
}
