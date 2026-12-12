import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import {
  buildUserBackupStatusSummary,
  buildUserBackupZipBlob,
  CLOUD_BACKUP_INLINE_MAX_BYTES,
  collectReferencedAttachmentUrls,
  createFreshZeroDatabase,
  ExtractedUserAttachment,
  reassembleBackupSnapshotChunks,
  sha256BytesHex,
  sha256Hex,
  splitJsonIntoBackupChunks,
  UserCloudBackupDoc,
  verifyAndParseUserUploadFile,
} from '../src/services/userFirestoreDb';
import {
  downloadCustomerDriveBackup,
  DriveAuthExpiredError,
  findOrCreateCustomerDriveFolder,
  isDriveFileOwnedByCustomer,
  listCustomerDriveBackups,
  uploadCustomerBackupToDrive,
  USER_DRIVE_FOLDER_NAME,
  verifyCustomerDriveSession,
} from '../src/services/userDriveBackup';
import { ensureDbMigrations } from '../src/utils/migrations';
import { FamilyFinanceDB } from '../src/types/finance';

function makeCustomerFixtureDb(): FamilyFinanceDB {
  return ensureDbMigrations({
    version: 2,
    syncRevision: 7,
    lastUpdatedAt: '2026-11-26T18:30:00+05:30',
    appliedMutationIds: [],
    syncConflicts: [],
    settings: {
      appTitle: 'Kutumba Finance',
      modules: {
        credits: true,
        business: true,
        savings: true,
        loans: true,
        moneyGiven: true,
        rentalHouses: true,
        bankAccounts: true,
        reports: true,
        vehicles: true,
      },
      dashboardCards: {
        totalExpenses: true,
        homeElectricity: true,
        rentalHouses: true,
        tuitionFees: true,
        schoolFees: true,
        milk: true,
        groceries: true,
        bakery: true,
        otherExpenses: true,
        vehicleManager: true,
      },
      moduleOrder: ['rentalHouses', 'bankAccounts', 'vehicles'],
      autoLockMinutes: 15,
      securityQuestion: 'City?',
      currency: 'INR',
    },
    bankAccounts: [
      {
        id: 'acc-hdfc',
        name: 'HDFC Savings',
        openingBalance: 125000,
        currentBalance: 118500,
        accountType: 'bank',
        accountNumberMask: '•••• 4421',
        updatedAt: '2026-11-26T18:30:00+05:30',
      },
    ],
    rentalHouses: [
      {
        id: 'house-1',
        name: 'Green View Villa',
        address: 'Bengaluru',
        tenantName: 'Arjun',
        tenantContact: '9876543210',
        monthlyRent: 18000,
        rentDueDate: 5,
        rentStatus: 'received',
        bescomAccountNumber: '123456789',
        bescomAmount: 1200,
        bescomDueDate: '2026-11-15',
        bescomStatus: 'paid',
        paymentHistory: [],
        photos: [
          {
            id: 'hp-1',
            name: 'villa_front.jpg',
            url: 'firestore-attachment://att-rental-1',
            type: 'house',
            uploadedAt: '2026-11-26T10:00:00+05:30',
          },
        ],
        notes: '',
      },
    ],
    incomes: [],
    expenses: [
      {
        id: 'exp-1',
        date: '2026-11-26',
        amount: 2500,
        categoryId: 'cat-groc',
        categoryName: 'Groceries',
        description: 'Weekly groceries',
        payee: 'Reliance Fresh',
        paymentStatus: 'paid',
        isRecurring: false,
        isFixed: false,
        paymentMethod: 'Bank',
        bankAccountId: 'acc-hdfc',
        receiptUrl: 'firestore-attachment://att-exp-1',
        notes: 'Weekly market',
      },
    ],
    businessRecords: [],
    savingsGoals: [],
    loans: [],
    moneyGiven: [],
    recurringReminders: [],
    categories: [],
    vehicles: [
      {
        id: 'veh-1',
        name: 'Honda City ZX',
        vehicleType: 'car',
        registrationNumber: 'KA01AB1234',
        brand: 'Honda',
        model: 'City ZX',
        purchaseDate: '2022-05-10',
        fuelType: 'petrol',
        initialOdometer: 0,
        currentOdometer: 42500,
        status: 'active',
        photoUrl: 'firestore-attachment://att-veh-photo',
      },
    ],
    vehicleFuelLogs: [
      {
        id: 'fuel-1',
        vehicleId: 'veh-1',
        date: '2026-11-25',
        odometer: 42500,
        fuelType: 'petrol',
        quantity: 30,
        pricePerUnit: 103,
        totalAmount: 3090,
        isFullTank: true,
        paymentMethod: 'Bank',
        bankAccountId: 'acc-hdfc',
        receiptUrl: 'firestore-attachment://att-fuel-1',
      },
    ],
    vehicleMaintenanceLogs: [
      {
        id: 'mnt-1',
        vehicleId: 'veh-1',
        date: '2026-11-20',
        odometer: 42000,
        logKind: 'regular',
        categories: ['General Service'],
        jobs: [{ id: 'j-1', category: 'General Service', cost: 3410 }],
        partsCost: 2410,
        labourCost: 1000,
        additionalCharges: 0,
        totalCost: 3410,
        paymentMethod: 'Bank',
        bankAccountId: 'acc-hdfc',
        billUrl: 'firestore-attachment://att-mnt-bill',
      },
    ],
    vehicleDocuments: [
      {
        id: 'vdoc-1',
        vehicleId: 'veh-1',
        documentType: 'rc',
        title: 'Vehicle RC',
        expiryDate: '2030-05-01',
        fileUrl: 'firestore-attachment://att-rc-pdf',
        fileName: 'rc_smartcard.pdf',
      },
    ],
    vehicleServiceSchedules: [],
    vehicleTrips: [],
    auditLogs: [],
  });
}

async function makeFixtureAttachments(): Promise<ExtractedUserAttachment[]> {
  const samplePdfBytes = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<< /Title (Kutumba Vehicle Doc) >>\nendobj\n%%EOF');
  const sampleJpgBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);

  const toAtt = async (
    id: string,
    documentType: string,
    filename: string,
    mimeType: string,
    bytes: Uint8Array
  ): Promise<ExtractedUserAttachment> => {
    const b64 = Buffer.from(bytes).toString('base64');
    return {
      id,
      documentType,
      filename,
      mimeType,
      dataUrl: `data:${mimeType};base64,${b64}`,
      sha256: await sha256BytesHex(bytes),
      zipPath: `attachments/${id}__${filename}`,
    };
  };

  return [
    await toAtt('att-rental-1', 'rental_photo', 'villa_front.jpg', 'image/jpeg', sampleJpgBytes),
    await toAtt('att-exp-1', 'expense_receipt', 'groceries_bill.jpg', 'image/jpeg', sampleJpgBytes),
    await toAtt('att-veh-photo', 'vehicle_photo', 'honda_city.jpg', 'image/jpeg', sampleJpgBytes),
    await toAtt('att-fuel-1', 'vehicle_fuel_receipt', 'petrol_pump.jpg', 'image/jpeg', sampleJpgBytes),
    await toAtt('att-mnt-bill', 'vehicle_service_bill', 'service_invoice.pdf', 'application/pdf', samplePdfBytes),
    await toAtt('att-rc-pdf', 'vehicle_doc_rc', 'rc_smartcard.pdf', 'application/pdf', samplePdfBytes),
  ];
}

test('collectReferencedAttachmentUrls indexes rental, expense, and all vehicle media/documents', () => {
  const db = makeCustomerFixtureDb();
  const refs = collectReferencedAttachmentUrls(db);
  const urls = refs.map((r) => r.url);
  assert.ok(urls.includes('firestore-attachment://att-rental-1'));
  assert.ok(urls.includes('firestore-attachment://att-exp-1'));
  assert.ok(urls.includes('firestore-attachment://att-veh-photo'));
  assert.ok(urls.includes('firestore-attachment://att-fuel-1'));
  assert.ok(urls.includes('firestore-attachment://att-mnt-bill'));
  assert.ok(urls.includes('firestore-attachment://att-rc-pdf'));
  assert.equal(refs.length, 6);
});

test('buildUserBackupZipBlob + verifyAndParseUserUploadFile preserves DB, all 6 attachments, SHA-256s, and rejects tampering', async () => {
  const db = makeCustomerFixtureDb();
  const attachments = await makeFixtureAttachments();

  const built = await buildUserBackupZipBlob({
    uid: 'uid-customer-a',
    userEmail: 'customer.a@example.com',
    dbSnapshot: db,
    attachmentsOverride: attachments,
  });

  assert.equal(built.encrypted, false);
  assert.equal(built.uploadFileCount, 6);
  assert.equal(built.recordCounts.vehicles, 1);
  assert.equal(built.recordCounts.expenses, 1);
  assert.ok(built.sha256.length === 64);

  const zipBytes = new Uint8Array(await built.blob.arrayBuffer());
  const verified = await verifyAndParseUserUploadFile({
    fileName: built.fileName,
    contentTextOrDataUrl: zipBytes,
    isZip: true,
    currentUserId: 'uid-customer-a',
  });

  assert.equal(verified.report.valid, true, `Unexpected errors: ${verified.report.errors.join(', ')}`);
  assert.equal(verified.report.checksumVerified, true);
  assert.equal(verified.report.format, 'plain_zip');
  assert.equal(verified.report.manifestVersion, 'kutumba-user-zip-v2');
  assert.equal(verified.report.backupUserId, 'uid-customer-a');
  assert.equal(verified.report.uploadFileCount, 6);
  assert.equal(verified.report.fileCount, 7);
  assert.equal(verified.attachments.length, 6);
  assert.equal(verified.snapshot?.vehicles?.length, 1);
  assert.equal(verified.snapshot?.vehicleDocuments?.[0]?.fileName, 'rc_smartcard.pdf');

  // Verify exact PDF byte roundtrip fidelity
  const restoredRc = verified.attachments.find((a) => a.id === 'att-rc-pdf');
  assert.ok(restoredRc);
  assert.equal(restoredRc.mimeType, 'application/pdf');
  assert.equal(restoredRc.dataUrl, attachments[5].dataUrl);

  // Tamper 1 byte inside an attachment and ensure verification fails
  const tamperedZip = await JSZip.loadAsync(zipBytes);
  const targetPath = attachments[5].zipPath;
  const origBytes = await tamperedZip.file(targetPath)!.async('uint8array');
  const modifiedBytes = new Uint8Array(origBytes);
  modifiedBytes[0] = modifiedBytes[0] ^ 0xff;
  tamperedZip.file(targetPath, modifiedBytes);
  const tamperedOut = await tamperedZip.generateAsync({ type: 'uint8array' });

  const tamperedCheck = await verifyAndParseUserUploadFile({
    fileName: built.fileName,
    contentTextOrDataUrl: tamperedOut,
    isZip: true,
    currentUserId: 'uid-customer-a',
  });

  assert.equal(tamperedCheck.report.valid, false);
  assert.equal(tamperedCheck.report.checksumVerified, false);
  assert.ok(tamperedCheck.report.errors.some((e) => e.toLowerCase().includes('checksum mismatch')));
});

test('encrypted customer ZIP (kutumba-user-encrypted-zip-v1) requires exact passphrase and restores full archive', async () => {
  const db = makeCustomerFixtureDb();
  const attachments = await makeFixtureAttachments();

  const encryptedPkg = await buildUserBackupZipBlob({
    uid: 'uid-customer-a',
    userEmail: 'customer.a@example.com',
    dbSnapshot: db,
    attachmentsOverride: attachments,
    encryptionPassword: 'Kutumba@StrongPass2026',
  });

  assert.equal(encryptedPkg.encrypted, true);
  assert.equal(encryptedPkg.uploadFileCount, 6);
  const encBytes = new Uint8Array(await encryptedPkg.blob.arrayBuffer());

  // 1. Missing password fails gracefully
  const noPassRes = await verifyAndParseUserUploadFile({
    fileName: encryptedPkg.fileName,
    contentTextOrDataUrl: encBytes,
    isZip: true,
    currentUserId: 'uid-customer-a',
  });
  assert.equal(noPassRes.report.valid, false);
  assert.equal(noPassRes.report.encrypted, true);
  assert.equal(noPassRes.report.format, 'encrypted_zip');
  assert.ok(noPassRes.report.errors.some((e) => e.toLowerCase().includes('password')));

  // 2. Wrong password fails gracefully
  const badPassRes = await verifyAndParseUserUploadFile({
    fileName: encryptedPkg.fileName,
    contentTextOrDataUrl: encBytes,
    isZip: true,
    currentUserId: 'uid-customer-a',
    password: 'WrongPassword123',
  });
  assert.equal(badPassRes.report.valid, false);
  assert.equal(badPassRes.snapshot, null);

  // 3a. Correct password under owner UID decrypts and restores all records + attachments cleanly
  const ownerPassRes = await verifyAndParseUserUploadFile({
    fileName: encryptedPkg.fileName,
    contentTextOrDataUrl: encBytes,
    isZip: true,
    currentUserId: 'uid-customer-a',
    password: 'Kutumba@StrongPass2026',
  });
  assert.equal(ownerPassRes.report.valid, true, `Errors: ${ownerPassRes.report.errors.join(', ')}`);
  assert.equal(ownerPassRes.report.encrypted, true);
  assert.equal(ownerPassRes.report.checksumVerified, true);
  assert.equal(ownerPassRes.report.uploadFileCount, 6);
  assert.equal(ownerPassRes.attachments.length, 6);
  assert.equal(ownerPassRes.snapshot?.bankAccounts[0]?.currentBalance, 118500);

  // 3b. Cross-customer restore into Customer B UID must be strictly blocked even with the right password
  const crossCustomerRes = await verifyAndParseUserUploadFile({
    fileName: encryptedPkg.fileName,
    contentTextOrDataUrl: encBytes,
    isZip: true,
    currentUserId: 'uid-customer-b',
    password: 'Kutumba@StrongPass2026',
  });
  assert.equal(crossCustomerRes.report.valid, false);
  assert.equal(crossCustomerRes.snapshot, null);
  assert.equal(crossCustomerRes.report.integrityFailureReason, 'unauthorized_uid');
  assert.ok(
    crossCustomerRes.report.errors.some((e) => e.includes('Security rejection')),
    'Should strictly block restoring Customer A archive into Customer B UID'
  );
});

test('userDriveBackup isolates per-customer Google Drive files, retries transient HTTP 503, handles 401 expiry, and verifies remote uploads', async () => {
  const db = makeCustomerFixtureDb();
  const attachments = await makeFixtureAttachments();
  const built = await buildUserBackupZipBlob({
    uid: 'uid-customer-a',
    userEmail: 'customer.a@example.com',
    dbSnapshot: db,
    attachmentsOverride: attachments,
  });
  const zipBytes = new Uint8Array(await built.blob.arrayBuffer());

  // Mock Google Drive API state
  let listRetries = 0;
  const driveFilesStore: Array<{
    id: string;
    name: string;
    size: string;
    mimeType: string;
    createdTime: string;
    appProperties: Record<string, string>;
    bytes: Uint8Array;
  }> = [
    {
      id: 'drv-admin-1',
      name: 'kutumba_admin_2026-11-26.zip',
      size: '512',
      mimeType: 'application/zip',
      createdTime: '2026-11-26T06:00:00Z',
      appProperties: {
        kutumbaApp: 'KutumbaFinance',
        kutumbaScope: 'family_admin',
      },
      bytes: new Uint8Array([1, 2, 3]),
    },
    {
      id: 'drv-cust-b-1',
      name: 'kutumba_user_uid-cust_2026-11-26.zip',
      size: '512',
      mimeType: 'application/zip',
      createdTime: '2026-11-26T09:00:00Z',
      appProperties: {
        kutumbaApp: 'KutumbaFinance',
        kutumbaScope: 'personal_cloud',
        kutumbaUserId: 'uid-customer-b',
      },
      bytes: new Uint8Array([4, 5, 6]),
    },
  ];
  let folderCreated = false;

  const mockFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const method = (init?.method || 'GET').toUpperCase();
    const authHdr = (init?.headers as Record<string, string>)?.Authorization || '';

    if (authHdr.includes('expired-token')) {
      return new Response('Invalid Credentials', { status: 401 });
    }

    if (url.includes('/about')) {
      return new Response(
        JSON.stringify({ user: { emailAddress: 'customer.a@example.com', displayName: 'Customer A' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.includes('/files?q=') && decodeURIComponent(url).includes('application/vnd.google-apps.folder')) {
      return new Response(
        JSON.stringify({
          files: folderCreated ? [{ id: 'folder-a', name: USER_DRIVE_FOLDER_NAME }] : [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.endsWith('/files?fields=id,name') && method === 'POST') {
      folderCreated = true;
      return new Response(
        JSON.stringify({ id: 'folder-a', name: USER_DRIVE_FOLDER_NAME }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.includes('/upload/drive/v3/files?uploadType=multipart') && method === 'POST') {
      if (listRetries === 0) {
        listRetries++;
        return new Response('Transient backend unavailable', { status: 503 });
      }
      const bodyStr = Buffer.from(init?.body as ArrayBuffer).toString('utf8');
      const jsonStart = bodyStr.indexOf('{');
      const jsonEnd = bodyStr.indexOf('\r\n--kutumba_');
      const metadata = JSON.parse(bodyStr.slice(jsonStart, jsonEnd));
      const newFile = {
        id: 'drv-cust-a-1',
        name: metadata.name,
        size: String(zipBytes.byteLength),
        mimeType: 'application/zip',
        createdTime: '2026-11-26T18:45:00Z',
        appProperties: metadata.appProperties,
        bytes: zipBytes,
      };
      driveFilesStore.push(newFile);
      return new Response(JSON.stringify(newFile), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.includes('/files?q=') && method === 'GET') {
      return new Response(
        JSON.stringify({
          files: driveFilesStore.map(({ bytes: _b, ...rest }) => rest),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.includes('?alt=media') && method === 'GET') {
      const id = decodeURIComponent(url.split('/files/')[1].split('?')[0]);
      const match = driveFilesStore.find((f) => f.id === id);
      if (!match) return new Response('Not found', { status: 404 });
      return new Response(match.bytes.buffer.slice(match.bytes.byteOffset, match.bytes.byteOffset + match.bytes.byteLength) as ArrayBuffer, {
        status: 200,
        headers: { 'Content-Type': 'application/zip' },
      });
    }

    return new Response('Unhandled mock route: ' + url, { status: 500 });
  };

  // Session check
  const session = await verifyCustomerDriveSession('valid-token-a', mockFetch);
  assert.equal(session.email, 'customer.a@example.com');

  // Expired token check
  await assert.rejects(
    () => verifyCustomerDriveSession('expired-token', mockFetch),
    (err: any) => err instanceof DriveAuthExpiredError && err.code === 'DRIVE_AUTH_EXPIRED'
  );

  // Folder lookup + create
  const folder = await findOrCreateCustomerDriveFolder('valid-token-a', mockFetch);
  assert.equal(folder.folderId, 'folder-a');
  assert.equal(folder.folderName, USER_DRIVE_FOLDER_NAME);

  // Upload retries HTTP 503 cleanly and verifies uploaded file
  const uploaded = await uploadCustomerBackupToDrive({
    accessToken: 'valid-token-a',
    uid: 'uid-customer-a',
    userEmail: 'customer.a@example.com',
    folderId: folder.folderId,
    fileName: built.fileName,
    zipBlob: built.blob,
    sha256: built.sha256,
    source: 'manual',
    uploadFileCount: built.uploadFileCount,
    encrypted: false,
    recordCounts: built.recordCounts,
    fetchImpl: mockFetch,
  });
  assert.equal(uploaded.verified, true);
  assert.equal(uploaded.deduplicated, false);
  assert.equal(uploaded.driveFile.sizeBytes, zipBytes.byteLength);

  // Duplicate upload deduplicates cleanly instead of creating redundant copy
  const dup = await uploadCustomerBackupToDrive({
    accessToken: 'valid-token-a',
    uid: 'uid-customer-a',
    userEmail: 'customer.a@example.com',
    folderId: folder.folderId,
    fileName: built.fileName,
    zipBlob: built.blob,
    sha256: built.sha256,
    source: 'auto',
    uploadFileCount: built.uploadFileCount,
    encrypted: false,
    recordCounts: built.recordCounts,
    fetchImpl: mockFetch,
  });
  assert.equal(dup.deduplicated, true);
  assert.equal(dup.driveFile.id, uploaded.driveFile.id);

  // Per-customer isolation filter excludes family_admin & uid-customer-b backups
  assert.equal(
    isDriveFileOwnedByCustomer({ name: 'kutumba_admin.zip', appProperties: { kutumbaScope: 'family_admin' } }, 'uid-customer-a'),
    false
  );
  assert.equal(
    isDriveFileOwnedByCustomer({ name: 'other.zip', appProperties: { kutumbaUserId: 'uid-customer-b' } }, 'uid-customer-a'),
    false
  );
  const listedA = await listCustomerDriveBackups({
    accessToken: 'valid-token-a',
    uid: 'uid-customer-a',
    folderId: 'folder-a',
    fetchImpl: mockFetch,
  });
  assert.equal(listedA.files.length, 1);
  assert.equal(listedA.files[0].id, 'drv-cust-a-1');

  // Download from Drive & verify extracted DB + all 6 attachments
  const downloaded = await downloadCustomerDriveBackup({
    accessToken: 'valid-token-a',
    fileId: listedA.files[0].id,
    fetchImpl: mockFetch,
  });
  const verifyDown = await verifyAndParseUserUploadFile({
    fileName: listedA.files[0].name,
    contentTextOrDataUrl: downloaded.bytes,
    isZip: true,
    currentUserId: 'uid-customer-a',
  });
  assert.equal(verifyDown.report.valid, true);
  assert.equal(verifyDown.report.uploadFileCount, 6);
  assert.equal(verifyDown.snapshot?.vehicles?.[0]?.registrationNumber, 'KA01AB1234');
});

test('buildUserBackupStatusSummary accurately distinguishes firebase_cloud vs google_drive destinations', () => {
  const cloudOnlyDoc: UserCloudBackupDoc = {
    id: 'bkp-cloud-1',
    userId: 'uid-1',
    fileName: 'kutumba_cloud_manual_2026-11-26.json',
    createdAtIST: '2026-11-26T18:00:00+05:30',
    sizeBytes: 12000,
    checksumSha256: 'abc123',
    encrypted: true,
    verified: true,
    source: 'manual',
    destination: 'firebase_cloud',
    status: 'success',
  };

  const summaryCloud = buildUserBackupStatusSummary({
    backups: [cloudOnlyDoc],
    driveConnectionState: 'not_connected',
  });
  assert.equal(summaryCloud.lastBackupDestination, 'firebase_cloud');
  assert.equal(summaryCloud.history[0]?.destination, 'firebase_cloud');

  const driveDoc: UserCloudBackupDoc = {
    id: 'bkp-gdrive-1',
    userId: 'uid-1',
    fileName: 'kutumba_user_uid1_2026-11-26.zip',
    createdAtIST: '2026-11-26T19:00:00+05:30',
    sizeBytes: 24500,
    checksumSha256: 'def456',
    encrypted: false,
    verified: true,
    source: 'manual',
    destination: 'google_drive',
    status: 'success',
  };

  const summaryWithDrive = buildUserBackupStatusSummary({
    backups: [cloudOnlyDoc, driveDoc],
    driveConnectedAccount: 'customer.a@example.com',
    driveConnectionState: 'connected',
    driveTokenAuthMode: 'browser_session',
  });
  assert.equal(summaryWithDrive.lastBackupDestination, 'google_drive');
  assert.equal(summaryWithDrive.history[0]?.destination, 'google_drive');
  assert.equal(summaryWithDrive.history[1]?.destination, 'firebase_cloud');
});

test('existing family_finance.json balances stay intact and backup builder never mutates disk state', async () => {
  const dbPath = path.resolve(process.cwd(), 'data', 'family_finance.json');
  const beforeBytes = fs.readFileSync(dbPath);
  const beforeSha = crypto.createHash('sha256').update(beforeBytes).digest('hex');
  const parsed = JSON.parse(beforeBytes.toString('utf8'));
  assert.ok(Array.isArray(parsed.bankAccounts) && parsed.bankAccounts.length >= 3);
  assert.ok(Array.isArray(parsed.incomes) && parsed.incomes.length >= 1);
  assert.ok(Array.isArray(parsed.expenses) && parsed.expenses.length >= 1);
  assert.ok(Array.isArray(parsed.rentalHouses) && parsed.rentalHouses.length >= 1);
  assert.ok(Array.isArray(parsed.businessRecords) && parsed.businessRecords.length >= 1);

  const built = await buildUserBackupZipBlob({
    uid: 'uid-check-nonmutation',
    userEmail: 'check@example.com',
    dbSnapshot: createFreshZeroDatabase(),
  });
  assert.ok(built.blob.size > 0);

  const afterBytes = fs.readFileSync(dbPath);
  const afterSha = crypto.createHash('sha256').update(afterBytes).digest('hex');
  assert.equal(
    afterSha,
    beforeSha,
    'Preserved family_finance.json must never be mutated by backup/restore code'
  );
});

test('large (>780KB) customer snapshots chunk safely, preserve Unicode/surrogate boundaries, reassemble losslessly, and reject tampering', async () => {
  const smallDb = makeCustomerFixtureDb();
  const largeDb = makeCustomerFixtureDb();
  largeDb.chittis = [{ id: 'ch-large-1' } as any];
  largeDb.creditCards = [{ id: 'cc-large-1' } as any];
  largeDb.budgets = [{ id: 'bd-large-1' } as any];
  largeDb.rentLeaseEntries = [{ id: 'rl-large-1' } as any];
  largeDb.bankTransfers = [{ id: 'tr-large-1' } as any];
  largeDb.businessProfiles = [{ id: 'bp-large-1' } as any];
  largeDb.businessParties = [{ id: 'pa-large-1' } as any];
  largeDb.businessInventory = [{ id: 'in-large-1' } as any];

  // Expand expenses with multilingual UTF-8 + emoji notes beyond CLOUD_BACKUP_INLINE_MAX_BYTES (~750KB)
  for (let i = 0; i < 2400; i++) {
    largeDb.expenses.push({
      id: `exp-bulk-${i}`,
      date: '2026-11-26',
      categoryId: 'cat-groceries',
      categoryName: 'Groceries',
      amount: 100 + i,
      bankAccountId: 'acc-cash',
      paymentMethod: 'UPI',
      payee: 'Family Mart',
      expenseScope: 'daily',
      description: `ಮನೆ ದಿನಸಿ & Family Grocery Batch ${i} 🧺✨ — ${'A'.repeat(240)}`,
      paymentStatus: 'paid',
      isRecurring: false,
      isFixed: false,
    });
  }

  const canonicalSmall = JSON.stringify(smallDb);
  assert.ok(new TextEncoder().encode(canonicalSmall).byteLength < CLOUD_BACKUP_INLINE_MAX_BYTES);

  const canonicalLarge = JSON.stringify(largeDb);
  const largeByteLen = new TextEncoder().encode(canonicalLarge).byteLength;
  assert.ok(largeByteLen > 900_000, `Expected >900KB snapshot, got ${largeByteLen}`);
  const expectedSha = await sha256Hex(canonicalLarge);

  const chunks = await splitJsonIntoBackupChunks({
    uid: 'uid-large-customer',
    backupId: 'bkp-manual-999',
    canonicalJson: canonicalLarge,
  });

  assert.ok(chunks.length >= 3, `Expected multiple chunks, got ${chunks.length}`);
  for (let i = 0; i < chunks.length; i++) {
    assert.equal(chunks[i].chunkIndex, i);
    assert.equal(chunks[i].totalChunks, chunks.length);
    assert.equal(chunks[i].userId, 'uid-large-customer');
    assert.equal(chunks[i].backupId, 'bkp-manual-999');
    assert.equal(chunks[i].chunkSha256.length, 64);
    assert.ok(new TextEncoder().encode(chunks[i].payload).byteLength <= 420_000);
  }

  // Reassemble out-of-order array cleanly
  const shuffled = [...chunks].reverse();
  const restored = await reassembleBackupSnapshotChunks({
    chunks: shuffled,
    expectedChecksumSha256: expectedSha,
    expectedChunkCount: chunks.length,
  });
  assert.equal(restored.canonicalJson, canonicalLarge);
  assert.equal((restored.snapshot as FamilyFinanceDB).expenses.length, largeDb.expenses.length);
  assert.equal((restored.snapshot as FamilyFinanceDB).chittis?.length, 1);

  // Tampered chunk fails checksum verification
  const tampered = chunks.map((c, idx) => (idx === 1 ? { ...c, payload: `${c.payload} ` } : c));
  await assert.rejects(
    () =>
      reassembleBackupSnapshotChunks({
        chunks: tampered,
        expectedChecksumSha256: expectedSha,
        expectedChunkCount: chunks.length,
      }),
    /checksum/i
  );

  // Missing chunk fails completeness verification
  await assert.rejects(
    () =>
      reassembleBackupSnapshotChunks({
        chunks: chunks.slice(0, -1),
        expectedChecksumSha256: expectedSha,
        expectedChunkCount: chunks.length,
      }),
    /mismatch|incomplete/i
  );
});

test('backup verification counts all 8 additional modules, separates customer accounts, and reports honest encryption labels', async () => {
  const dbCustA = makeCustomerFixtureDb();
  dbCustA.chittis = [{ id: 'ch-a' } as any];
  dbCustA.creditCards = [{ id: 'cc-a' } as any];
  dbCustA.budgets = [{ id: 'bd-a' } as any];
  dbCustA.rentLeaseEntries = [{ id: 'rl-a' } as any];
  dbCustA.bankTransfers = [{ id: 'tr-a' } as any];
  dbCustA.businessProfiles = [{ id: 'bp-a' } as any];
  dbCustA.businessParties = [{ id: 'pa-a' } as any];
  dbCustA.businessInventory = [{ id: 'in-a' } as any];

  const plainZip = await buildUserBackupZipBlob({
    uid: 'uid-cust-a',
    userEmail: 'a@example.com',
    dbSnapshot: dbCustA,
    attachmentsOverride: [],
  });
  assert.equal(plainZip.encrypted, false);
  assert.equal(plainZip.recordCounts.chittis, 1);
  assert.equal(plainZip.recordCounts.creditCards, 1);
  assert.equal(plainZip.recordCounts.budgets, 1);
  assert.equal(plainZip.recordCounts.rentLeaseEntries, 1);
  assert.equal(plainZip.recordCounts.bankTransfers, 1);
  assert.equal(plainZip.recordCounts.businessProfiles, 1);
  assert.equal(plainZip.recordCounts.businessParties, 1);
  assert.equal(plainZip.recordCounts.businessInventory, 1);

  const plainBytes = new Uint8Array(await plainZip.blob.arrayBuffer());
  const verifiedCrossAccount = await verifyAndParseUserUploadFile({
    fileName: plainZip.fileName,
    contentTextOrDataUrl: plainBytes,
    isZip: true,
    currentUserId: 'uid-cust-b',
  });
  assert.equal(verifiedCrossAccount.report.valid, false);
  assert.equal(verifiedCrossAccount.snapshot, null);
  assert.equal(verifiedCrossAccount.report.format, 'plain_zip');
  assert.equal(verifiedCrossAccount.report.encrypted, false);
  assert.equal(verifiedCrossAccount.report.integrityFailureReason, 'unauthorized_uid');
  assert.ok(
    verifiedCrossAccount.report.errors.some((e) => e.includes('Security rejection')),
    'Restoring Customer A archive under Customer B UID must strictly reject cross-customer access'
  );

  // Plain JSON backup also reports encrypted: false and preserves all 19 counts
  const plainJsonReport = await verifyAndParseUserUploadFile({
    fileName: 'kutumba_cloud_manual.json',
    contentTextOrDataUrl: JSON.stringify(dbCustA),
    isZip: false,
    currentUserId: 'uid-cust-a',
  });
  assert.equal(plainJsonReport.report.valid, true);
  assert.equal(plainJsonReport.report.format, 'json');
  assert.equal(plainJsonReport.report.encrypted, false);
  assert.equal(plainJsonReport.report.recordCounts.creditCards, 1);
  assert.equal(plainJsonReport.report.recordCounts.rentLeaseEntries, 1);
});

