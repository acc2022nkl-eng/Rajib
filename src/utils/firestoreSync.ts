import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type { IOURecord, OperatorUser, SheetConfig } from '../types/iou';

const ADMIN_EMAIL = 'acc2022nkl@gmail.com';

function requireVerifiedFirebaseUser() {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  return user;
}

export async function syncUserProfileToFirestore(operatorUser: OperatorUser): Promise<void> {
  const user = requireVerifiedFirebaseUser();
  if (!user) return;
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    const isAdminEmail = (user.email || '').toLowerCase() === ADMIN_EMAIL;
    const assignedRole: 'admin' | 'operator' = isAdminEmail ? 'admin' : 'operator';

    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email: (user.email || `${user.uid}@users.local`).slice(0, 160),
        displayName: (user.displayName || operatorUser.name || operatorUser.id).slice(0, 100),
        role: assignedRole,
        linkedOperatorId: operatorUser.id.slice(0, 64),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: (user.displayName || operatorUser.name || operatorUser.id).slice(0, 100),
        email: (user.email || `${user.uid}@users.local`).slice(0, 160),
        linkedOperatorId: operatorUser.id.slice(0, 64),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function buildIouPayload(record: IOURecord, ownerUid: string, isCreate: boolean) {
  const payload: Record<string, unknown> = {
    iouNumber: record.iouNumber.trim().slice(0, 32),
    date: record.date.trim().slice(0, 10),
    employeeId: record.employeeId.trim().slice(0, 32),
    employeeName: record.employeeName.trim().slice(0, 120),
    items: record.items.slice(0, 5).map((it, idx) => ({
      sl: Number(it.sl) || idx + 1,
      purpose: String(it.purpose || '').trim().slice(0, 200),
      amount: Number(it.amount) || 0,
    })),
    totalAmount: Number(record.totalAmount) || 0,
    amountInWords: record.amountInWords.trim().slice(0, 300),
    status: record.status === 'redeemed' ? 'redeemed' : 'pending',
    issuedBy: (record.issuedBy || 'unknown').trim().slice(0, 64),
    ownerUid,
    updatedAt: serverTimestamp(),
  };

  if (record.employeeMobile?.trim()) {
    payload.employeeMobile = record.employeeMobile.trim().slice(0, 20);
  }
  if (record.position?.trim()) {
    payload.position = record.position.trim().slice(0, 120);
  }
  if (record.section?.trim()) {
    payload.section = record.section.trim().slice(0, 120);
  }
  if (record.status === 'redeemed' && record.redeemedDate?.trim()) {
    payload.redeemedDate = record.redeemedDate.trim().slice(0, 10);
  }
  if (record.preparedBy?.trim()) {
    payload.preparedBy = record.preparedBy.trim().slice(0, 120);
  }
  if (record.smsStatus) {
    payload.smsStatus = record.smsStatus;
  }
  if (record.smsNote?.trim()) {
    payload.smsNote = record.smsNote.trim().slice(0, 300);
  }
  if (isCreate) {
    payload.createdAt = serverTimestamp();
  }
  return payload;
}

export async function saveIouToFirestore(record: IOURecord): Promise<void> {
  const user = requireVerifiedFirebaseUser();
  if (!user) return;
  const docId = record.iouNumber.trim();
  const path = `ious/${docId}`;
  try {
    const ref = doc(db, 'ious', docId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, buildIouPayload(record, user.uid, true));
    } else {
      const existingData = snap.data() as { createdAt?: unknown; ownerUid?: string };
      const ownerUid = existingData.ownerUid || user.uid;
      await updateDoc(ref, {
        ...buildIouPayload(record, ownerUid, false),
        createdAt: existingData.createdAt,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateIouSmsInFirestore(
  iouNumber: string,
  smsStatus: IOURecord['smsStatus'],
  smsNote?: string,
  employeeMobile?: string
): Promise<void> {
  const user = requireVerifiedFirebaseUser();
  if (!user) return;
  const docId = iouNumber.trim();
  const path = `ious/${docId}`;
  try {
    const ref = doc(db, 'ious', docId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const updateFields: Record<string, unknown> = {
      smsStatus: smsStatus || 'skipped',
      updatedAt: serverTimestamp(),
    };
    if (smsNote?.trim()) {
      updateFields.smsNote = smsNote.trim().slice(0, 300);
    }
    if (employeeMobile?.trim()) {
      updateFields.employeeMobile = employeeMobile.trim().slice(0, 20);
    }
    await updateDoc(ref, updateFields);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteIouFromFirestore(iouNumber: string): Promise<void> {
  const user = requireVerifiedFirebaseUser();
  if (!user) return;
  const docId = iouNumber.trim();
  const path = `ious/${docId}`;
  try {
    await deleteDoc(doc(db, 'ious', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchScopedIousFromFirestore(isPortalAdmin: boolean): Promise<IOURecord[]> {
  const user = requireVerifiedFirebaseUser();
  if (!user) return [];
  const path = 'ious';
  try {
    const isBootstrappedAdmin =
      isPortalAdmin && (user.email || '').toLowerCase() === ADMIN_EMAIL;
    const q = isBootstrappedAdmin
      ? query(collection(db, 'ious'), limit(200))
      : query(collection(db, 'ious'), where('ownerUid', '==', user.uid), limit(100));

    const snap = await getDocs(q);
    const results: IOURecord[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      results.push({
        iouNumber: String(d.iouNumber || docSnap.id),
        date: String(d.date || ''),
        employeeId: String(d.employeeId || ''),
        employeeName: String(d.employeeName || ''),
        employeeMobile: d.employeeMobile ? String(d.employeeMobile) : undefined,
        position: String(d.position || ''),
        section: String(d.section || ''),
        items: Array.isArray(d.items) ? d.items : [],
        totalAmount: Number(d.totalAmount) || 0,
        amountInWords: String(d.amountInWords || ''),
        status: d.status === 'redeemed' ? 'redeemed' : 'pending',
        redeemedDate: d.redeemedDate ? String(d.redeemedDate) : undefined,
        issuedBy: d.issuedBy ? String(d.issuedBy) : undefined,
        preparedBy: d.preparedBy ? String(d.preparedBy) : undefined,
        smsStatus: d.smsStatus || undefined,
        smsNote: d.smsNote ? String(d.smsNote) : undefined,
        createdAt:
          d.createdAt && typeof d.createdAt.toDate === 'function'
            ? d.createdAt.toDate().toISOString()
            : new Date().toISOString(),
      });
    });
    return results;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveWorkspaceConfigToFirestore(cfg: SheetConfig): Promise<void> {
  const user = requireVerifiedFirebaseUser();
  if (!user || (user.email || '').toLowerCase() !== ADMIN_EMAIL) return;
  const path = 'settings/sheet_config';
  try {
    await setDoc(doc(db, 'settings', 'sheet_config'), {
      spreadsheetId: cfg.spreadsheetId.trim().slice(0, 128),
      spreadsheetTitle: (cfg.spreadsheetTitle || 'Nayem Knit Wear Ltd. - IOU Ledger')
        .trim()
        .slice(0, 160),
      sheetName: cfg.sheetName.trim().slice(0, 100),
      updatedByUid: user.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
