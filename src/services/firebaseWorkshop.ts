import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { WORKSHOP_CLOUD_CONSTANTS } from '../data/masterData';
import type { PersistedState } from '../store/ReShoesContext';
import type { WorkshopInvite, WorkshopMember } from '../types/models';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const firebaseAuth = getAuth(app);

export const OWNER_GOOGLE_EMAILS = new Set<string>([
  WORKSHOP_CLOUD_CONSTANTS.OWNER_BOOTSTRAP_EMAIL.toLowerCase(),
  'rpratamamedia180922@gmail.com',
]);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: firebaseAuth.currentUser?.uid,
      email: firebaseAuth.currentUser?.email,
      emailVerified: firebaseAuth.currentUser?.emailVerified,
      isAnonymous: firebaseAuth.currentUser?.isAnonymous,
      tenantId: firebaseAuth.currentUser?.tenantId,
      providerInfo:
        firebaseAuth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export function emailToAccessId(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '_');
}

export function isVerifiedOwnerUser(user: User | null): boolean {
  if (!user?.email || !user.emailVerified) return false;
  return OWNER_GOOGLE_EMAILS.has(user.email.trim().toLowerCase());
}

export function subscribeFirebaseAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(firebaseAuth, callback);
}

export async function signInWithGoogleEmail(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(firebaseAuth, provider);
  if (!result.user.email) {
    throw new Error('Akun Google tidak menyertakan alamat email.');
  }
  await syncUserProfileToFirestore(result.user);
  return result.user;
}

export async function signOutFirebaseAuth(): Promise<void> {
  await signOut(firebaseAuth);
}

export async function syncUserProfileToFirestore(user: User): Promise<void> {
  if (!user.email || !user.emailVerified) return;
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    const payloadBase = {
      uid: user.uid,
      email: user.email.trim().toLowerCase(),
      displayName: (user.displayName || user.email.split('@')[0] || 'Pengguna ReShoes').slice(0, 100),
      ...(user.photoURL ? { photoURL: user.photoURL.slice(0, 500) } : {}),
    };
    if (!snap.exists()) {
      await setDoc(ref, {
        ...payloadBase,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        email: payloadBase.email,
        displayName: payloadBase.displayName,
        ...(payloadBase.photoURL ? { photoURL: payloadBase.photoURL } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface FirestoreAccessRecord {
  memberId: string;
  email: string;
  displayName: string;
  role: WorkshopMember['role'];
  slotCode: string;
  linkedTechnicianId?: string | null;
  status: 'ACTIVE' | 'INVITED' | 'REVOKED';
  invitedByUid: string;
  acceptedUid?: string | null;
}

export async function checkAndAcceptFirestoreInvite(
  user: User,
  workshopId = WORKSHOP_CLOUD_CONSTANTS.WORKSHOP_ID
): Promise<FirestoreAccessRecord | null> {
  if (!user.email || !user.emailVerified) return null;
  const accessId = emailToAccessId(user.email);
  const path = `workshops/${workshopId}/access/${accessId}`;
  const ref = doc(db, 'workshops', workshopId, 'access', accessId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data() as FirestoreAccessRecord;
    if (data.status === 'INVITED') {
      await updateDoc(ref, {
        status: 'ACTIVE',
        acceptedUid: user.uid,
        updatedAt: serverTimestamp(),
      });
      return { ...data, status: 'ACTIVE', acceptedUid: user.uid };
    }
    return data;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function syncWorkshopDirectoryToFirestore(params: {
  user: User;
  workshopId?: string;
  shopName: string;
  members: WorkshopMember[];
  invites: WorkshopInvite[];
}): Promise<void> {
  const { user, workshopId = WORKSHOP_CLOUD_CONSTANTS.WORKSHOP_ID, shopName, members, invites } = params;
  if (!user.email || !user.emailVerified) return;
  if (!isVerifiedOwnerUser(user)) return;

  const rootPath = `workshops/${workshopId}`;
  const rootRef = doc(db, 'workshops', workshopId);
  try {
    const rootSnap = await getDoc(rootRef);
    if (!rootSnap.exists()) {
      await setDoc(rootRef, {
        id: workshopId,
        shopName: shopName.slice(0, 120) || 'ReShoes Banjarbaru',
        ownerUid: user.uid,
        ownerEmail: user.email.trim().toLowerCase(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(rootRef, {
        shopName: shopName.slice(0, 120) || 'ReShoes Banjarbaru',
        ownerEmail: user.email.trim().toLowerCase(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, rootPath);
  }

  for (const member of members) {
    const email = member.email.trim().toLowerCase();
    if (!email) continue;
    const accessId = emailToAccessId(email);
    const accessPath = `workshops/${workshopId}/access/${accessId}`;
    const accessRef = doc(db, 'workshops', workshopId, 'access', accessId);
    try {
      const existingSnap = await getDoc(accessRef);
      const baseFields = {
        memberId: member.id,
        email,
        displayName: member.displayName.slice(0, 100),
        role: member.role,
        slotCode: member.slotCode.slice(0, 32),
        linkedTechnicianId: member.linkedTechnicianId ?? null,
        status: member.active ? ('ACTIVE' as const) : ('REVOKED' as const),
        invitedByUid: user.uid,
      };
      if (!existingSnap.exists()) {
        await setDoc(accessRef, {
          ...baseFields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(accessRef, {
          memberId: baseFields.memberId,
          displayName: baseFields.displayName,
          role: baseFields.role,
          slotCode: baseFields.slotCode,
          linkedTechnicianId: baseFields.linkedTechnicianId,
          status: baseFields.status,
          invitedByUid: baseFields.invitedByUid,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, accessPath);
    }
  }

  for (const inv of invites) {
    const email = inv.email.trim().toLowerCase();
    if (!email) continue;
    const accessId = emailToAccessId(email);
    const accessPath = `workshops/${workshopId}/access/${accessId}`;
    const accessRef = doc(db, 'workshops', workshopId, 'access', accessId);
    const status: 'ACTIVE' | 'INVITED' | 'REVOKED' =
      inv.status === 'REVOKED' ? 'REVOKED' : inv.status === 'ACCEPTED' ? 'ACTIVE' : 'INVITED';
    try {
      const existingSnap = await getDoc(accessRef);
      if (!existingSnap.exists()) {
        await setDoc(accessRef, {
          memberId: inv.id,
          email,
          displayName: inv.displayName.slice(0, 100),
          role: inv.role,
          slotCode: inv.slotCode.slice(0, 32),
          linkedTechnicianId: inv.linkedTechnicianId ?? null,
          status,
          invitedByUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const existingData = existingSnap.data() as FirestoreAccessRecord;
        if (existingData.status !== 'ACTIVE' || status === 'REVOKED') {
          await updateDoc(accessRef, {
            memberId: inv.id,
            displayName: inv.displayName.slice(0, 100),
            role: inv.role,
            slotCode: inv.slotCode.slice(0, 32),
            linkedTechnicianId: inv.linkedTechnicianId ?? null,
            status,
            invitedByUid: user.uid,
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, accessPath);
    }
  }
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function compactStateForFirestore(state: PersistedState): {
  core: Record<string, unknown>;
  orders: Record<string, unknown>;
  production: Record<string, unknown>;
  finance: Record<string, unknown>;
} {
  const sanitizedMembers = state.members.map((m) => {
    const { pinCode: _omit, ...rest } = m;
    void _omit;
    return rest;
  });

  // Strip heavy base64 photo payloads so Firestore chunk documents stay fast and well below 1MB
  const compactWorkPhotos = state.workPhotos.slice(-200).map((p) => ({
    ...p,
    imageDataUrl: p.imageDataUrl.length > 2048 ? '' : p.imageDataUrl,
  }));
  const compactOrderPhotos = state.orderPhotos.slice(-200).map((p) => ({
    ...p,
    imageDataUrl: p.imageDataUrl.length > 2048 ? '' : p.imageDataUrl,
  }));

  return stripUndefinedDeep({
    core: {
      settings: state.settings,
      members: sanitizedMembers,
      invites: state.invites,
      technicians: state.technicians,
      templates: state.templates,
      catalogItems: state.catalogItems,
      inventoryItems: state.inventoryItems,
      customers: state.customers.slice(-500),
      partners: state.partners,
      printerSettings: state.printerSettings,
      whatsappTemplates: state.whatsappTemplates,
    },
    orders: {
      orders: state.orders.slice(-400),
      shoes: state.shoes.slice(-600),
      paymentTransactions: state.paymentTransactions.slice(-600),
      orderPhotos: compactOrderPhotos,
      holdRequests: state.holdRequests.slice(-200),
    },
    production: {
      assignments: state.assignments.slice(-1000),
      workPhotos: compactWorkPhotos,
      qcInspections: state.qcInspections.slice(-400),
      reworkRecords: state.reworkRecords.slice(-200),
      stageHistory: state.stageHistory.slice(-600),
      notifications: state.notifications.slice(-200),
      queueOverrides: state.queueOverrides.slice(-200),
    },
    finance: {
      earnings: state.earnings.slice(-800),
      payrolls: state.payrolls.slice(-200),
      payrollPayments: state.payrollPayments.slice(-300),
      adjustments: state.adjustments.slice(-200),
      operatingExpenses: state.operatingExpenses.slice(-300),
      otherFinancialEntries: state.otherFinancialEntries.slice(-200),
      ownerTarget: state.ownerTarget,
      financialSnapshots: state.financialSnapshots.slice(-100),
    },
  });
}

export async function syncWorkshopSnapshotToFirestore(params: {
  user: User;
  state: PersistedState;
  revision: number;
  workshopId?: string;
}): Promise<void> {
  const { user, state, revision, workshopId = WORKSHOP_CLOUD_CONSTANTS.WORKSHOP_ID } = params;
  if (!user.email || !user.emailVerified) return;

  const chunks = compactStateForFirestore(state);
  const chunkEntries: Array<{ id: 'core' | 'orders' | 'production' | 'finance'; payload: Record<string, unknown> }> = [
    { id: 'core', payload: chunks.core },
    { id: 'orders', payload: chunks.orders },
    { id: 'production', payload: chunks.production },
    { id: 'finance', payload: chunks.finance },
  ];

  for (const chunk of chunkEntries) {
    const path = `workshops/${workshopId}/syncChunks/${chunk.id}`;
    const ref = doc(db, 'workshops', workshopId, 'syncChunks', chunk.id);
    try {
      const docPayload = {
        workshopId,
        chunkId: chunk.id,
        revision,
        updatedByUid: user.uid,
        updatedByEmail: user.email.trim().toLowerCase(),
        updatedAt: serverTimestamp(),
        payload: chunk.payload,
      };
      await setDoc(ref, docPayload, { merge: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }
}

export async function fetchWorkshopChunksFromFirestore(
  workshopId = WORKSHOP_CLOUD_CONSTANTS.WORKSHOP_ID
): Promise<Partial<PersistedState> | null> {
  const chunkIds: Array<'core' | 'orders' | 'production' | 'finance'> = ['core', 'orders', 'production', 'finance'];
  const merged: Record<string, unknown> = {};
  let foundAny = false;

  for (const chunkId of chunkIds) {
    const path = `workshops/${workshopId}/syncChunks/${chunkId}`;
    const ref = doc(db, 'workshops', workshopId, 'syncChunks', chunkId);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        foundAny = true;
        const data = snap.data() as { payload?: Record<string, unknown> };
        if (data.payload && typeof data.payload === 'object') {
          Object.assign(merged, data.payload);
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  }

  return foundAny ? (merged as Partial<PersistedState>) : null;
}
