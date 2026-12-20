/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  Check,
  Copy,
  DatabaseBackup,
  ExternalLink,
  FileDown,
  Menu,
  Plus,
  Printer,
} from 'lucide-react';
import firebaseConfig from '../firebase-applet-config.json';
import {
  AgencyProfile,
  AppView,
  ComputedMaterialRow,
  DEFAULT_MATERIAL_CATEGORIES,
  MaterialCategory,
  MaterialEntry,
  PhysicalCountItem,
  PhysicalInventoryCount,
  RequisitionVoucher,
  SheetsDatabaseConfig,
  SheetsSyncStatus,
  StockMovement,
  Vendor,
} from './types/inventory';
import {
  DEFAULT_AGENCY_PROFILE,
  INITIAL_MATERIALS,
  INITIAL_MOVEMENTS,
  INITIAL_REQUISITIONS,
  INITIAL_VENDORS,
} from './data/initialMaterials';
import {
  computeMaterialRow,
  groupTotalsByCategory,
  roundCurrency,
} from './utils/calculations';
import {
  exportAuditDocumentToExcel,
  exportCategorySummaryToExcel,
  exportLedgerToExcel,
  exportPhysicalCountToExcel,
  exportRequisitionToExcel,
  exportStockCardToExcel,
} from './utils/exportExcel';
import {
  buildBackupPayload,
  downloadBackupJson,
  InventoryBackupPayload,
  mergeBackupDatasets,
} from './utils/backupJson';
import { buildStockCardRows } from './utils/stockCard';
import { AuditDocId, buildAuditDocumentData } from './utils/auditReports';
import {
  clearAccessToken,
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from './services/googleAuth';
import {
  GoogleSheetsApiError,
  updateExistingSheet,
} from './services/googleSheets';
import { Sidebar } from './components/Sidebar';
import { DashboardOverview } from './components/DashboardOverview';
import { MaterialLedgerTable } from './components/MaterialLedgerTable';
import { DepreciationView } from './components/DepreciationView';
import { LowStockAlertsView } from './components/LowStockAlertsView';
import { GoogleSheetsSyncView } from './components/GoogleSheetsSyncView';
import { MaterialFormModal } from './components/MaterialFormModal';
import { StockMovementModal } from './components/StockMovementModal';
import { ConfirmModal } from './components/ConfirmModal';
import { OfficialPrintReport } from './components/OfficialPrintReport';
import { CategorySettingsModal } from './components/CategorySettingsModal';
import { BackupRestoreModal } from './components/BackupRestoreModal';
import { SheetsStatusBar } from './components/SheetsStatusBar';
import {
  CategorySummaryReportView,
  PrintableCategorySummaryDocument,
} from './components/CategorySummaryReportView';
import {
  PrintableRequisitionDocument,
  RequisitionView,
} from './components/RequisitionView';
import { RequisitionFormModal } from './components/RequisitionFormModal';
import {
  PrintableStockCardDocument,
  StockCardView,
} from './components/StockCardView';
import {
  AuditReportsView,
  PrintableAuditBundle,
  PrintableAuditDocument,
} from './components/AuditReportsView';
import {
  PhysicalInventoryCountView,
  PrintablePhysicalCountDocument,
} from './components/PhysicalInventoryCountView';

const STORAGE_KEYS = {
  agency: 'thai_material_ledger_agency_v1',
  materials: 'thai_material_ledger_items_v1',
  movements: 'thai_material_ledger_movements_v1',
  categories: 'thai_material_ledger_categories_v1',
  requisitions: 'thai_material_ledger_requisitions_v1',
  physicalCounts: 'thai_material_ledger_physical_counts_v1',
  vendors: 'thai_material_ledger_vendors_v1',
  lastBackup: 'thai_material_ledger_last_backup_v1',
  sheetsSync: 'thai_material_ledger_sheets_sync_v1',
  sheetsDbConfig: 'thai_material_ledger_sheets_db_config_v1',
};

const DEFAULT_SHEETS_DB_CONFIG: SheetsDatabaseConfig = {
  spreadsheetId: '',
  spreadsheetUrl: '',
  spreadsheetTitle: '',
  selectedTab: '',
  availableTabs: [],
  isLocked: false,
  autoSaveEnabled: false,
  intervalSeconds: 60,
};

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function getUnitPriceForCount(row: ComputedMaterialRow): number {
  return (
    row.purchasedUnitPrice ||
    row.beginningUnitPrice ||
    row.usedUnitPrice ||
    0
  );
}

function createCountItemsFromRows(
  rows: ComputedMaterialRow[]
): PhysicalCountItem[] {
  return rows
    .filter((r) => !r.isPriceVariant)
    .map((r) => ({
      materialId: r.id,
      materialCode: r.code,
      materialName: r.name,
      category: r.category,
      unit: r.unit,
      unitPrice: getUnitPriceForCount(r),
      bookQty: r.remainingQty,
      actualQty: null,
      condition: 'good',
      remark: '',
    }));
}

function createInitialPhysicalCount(
  agency: AgencyProfile,
  materialsList: MaterialEntry[]
): PhysicalInventoryCount {
  const rows = materialsList.map(computeMaterialRow).filter((r) => !r.isPriceVariant);
  const nowIso = new Date().toISOString();
  const todayIso = nowIso.slice(0, 10);

  const items: PhysicalCountItem[] = rows.map((r, idx) => {
    let actualQty: number | null = r.remainingQty;
    let condition: PhysicalCountItem['condition'] = 'good';
    let remark = '';

    if (idx === 1 && r.remainingQty > 1) {
      actualQty = Math.max(0, r.remainingQty - 1);
      condition = 'damaged';
      remark = 'พบชำรุด 1 หน่วย รอตรวจสอบจำหน่าย';
    } else if (idx === 2) {
      actualQty = r.remainingQty + 2;
      remark = 'พบคงเหลือเกินบัญชี รอตรวจสอบเอกสารรับเข้า';
    } else if (idx >= 5) {
      actualQty = null;
    }

    return {
      materialId: r.id,
      materialCode: r.code,
      materialName: r.name,
      category: r.category,
      unit: r.unit,
      unitPrice: getUnitPriceForCount(r),
      bookQty: r.remainingQty,
      actualQty,
      condition,
      remark,
    };
  });

  return {
    id: `pc-${agency.fiscalYearBE}-001`,
    docNo: `ต.น. ${agency.fiscalYearBE}/01`,
    title: `การตรวจนับพัสดุประจำปีงบประมาณ พ.ศ. ${agency.fiscalYearBE}`,
    fiscalYearBE: agency.fiscalYearBE,
    countDate: todayIso,
    status: 'draft',
    committeeChairName: agency.committeeChairName || '',
    committeeChairTitle:
      agency.committeeChairTitle || 'ประธานกรรมการตรวจนับพัสดุ',
    committeeMember1Name: agency.committeeMember1Name || '',
    committeeMember1Title:
      agency.committeeMember1Title || 'กรรมการตรวจนับพัสดุ',
    committeeMember2Name: agency.committeeMember2Name || '',
    committeeMember2Title:
      agency.committeeMember2Title || 'กรรมการตรวจนับพัสดุ',
    items,
    note: 'ตัวอย่างรอบตรวจนับพัสดุประจำปี สามารถแก้ไขยอดตรวจนับจริงหรือสร้างรอบตรวจนับใหม่ได้',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('overview');
  const [selectedCategory, setSelectedCategory] = useState<
    MaterialCategory | 'all'
  >('all');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [agency, setAgency] = useState<AgencyProfile>(() =>
    loadFromStorage(STORAGE_KEYS.agency, DEFAULT_AGENCY_PROFILE)
  );
  const [categories, setCategories] = useState<string[]>(() =>
    loadFromStorage(STORAGE_KEYS.categories, DEFAULT_MATERIAL_CATEGORIES)
  );
  const [materials, setMaterials] = useState<MaterialEntry[]>(() =>
    loadFromStorage(STORAGE_KEYS.materials, INITIAL_MATERIALS)
  );
  const [movements, setMovements] = useState<StockMovement[]>(() =>
    loadFromStorage(STORAGE_KEYS.movements, INITIAL_MOVEMENTS)
  );
  const [requisitions, setRequisitions] = useState<RequisitionVoucher[]>(() =>
    loadFromStorage(STORAGE_KEYS.requisitions, INITIAL_REQUISITIONS)
  );
  const [selectedVoucherId, setSelectedVoucherId] = useState<string>(() => {
    const stored = loadFromStorage<RequisitionVoucher[]>(
      STORAGE_KEYS.requisitions,
      INITIAL_REQUISITIONS
    );
    return stored[0]?.id || '';
  });
  const [vendors, setVendors] = useState<Vendor[]>(() =>
    loadFromStorage<Vendor[]>(STORAGE_KEYS.vendors, INITIAL_VENDORS)
  );
  const [selectedStockCardId, setSelectedStockCardId] = useState<string>(
    () => INITIAL_MATERIALS.find((m) => !m.isPriceVariant)?.id || ''
  );
  const [physicalCounts, setPhysicalCounts] = useState<PhysicalInventoryCount[]>(
    () =>
      loadFromStorage<PhysicalInventoryCount[]>(STORAGE_KEYS.physicalCounts, [
        createInitialPhysicalCount(DEFAULT_AGENCY_PROFILE, INITIAL_MATERIALS),
      ])
  );
  const [selectedCountId, setSelectedCountId] = useState<string>(() => {
    const stored = loadFromStorage<PhysicalInventoryCount[]>(
      STORAGE_KEYS.physicalCounts,
      []
    );
    return stored[0]?.id || `pc-${DEFAULT_AGENCY_PROFILE.fiscalYearBE}-001`;
  });
  const [deleteCountTarget, setDeleteCountTarget] =
    useState<PhysicalInventoryCount | null>(null);
  const [activeAuditDocId, setActiveAuditDocId] = useState<AuditDocId>('doc4');

  // Google Workspace Auth state (access token is kept strictly in memory via googleAuth.ts)
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [unauthorizedDomain, setUnauthorizedDomain] = useState<string | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<MaterialEntry | null>(null);
  const [variantParent, setVariantParent] = useState<MaterialEntry | null>(null);

  const [movementModalOpen, setMovementModalOpen] = useState(false);
  const [movementTarget, setMovementTarget] = useState<ComputedMaterialRow | null>(
    null
  );
  const [movementDefaultType, setMovementDefaultType] = useState<'purchase' | 'use'>(
    'use'
  );

  const [reqFormOpen, setReqFormOpen] = useState(false);
  const [editingVoucher, setEditingVoucher] =
    useState<RequisitionVoucher | null>(null);
  const [deleteVoucherTarget, setDeleteVoucherTarget] =
    useState<RequisitionVoucher | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<MaterialEntry | null>(null);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [printTarget, setPrintTarget] = useState<
    | 'ledger'
    | 'summary'
    | 'requisition'
    | 'stockcard'
    | 'physical_count'
    | 'audit_single'
    | 'audit_bundle'
  >('ledger');
  const [categorySettingsOpen, setCategorySettingsOpen] = useState(false);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.lastBackup);
    } catch {
      return null;
    }
  });
  const [sheetsSync, setSheetsSync] = useState<SheetsSyncStatus>(() => {
    const saved = loadFromStorage<{
      lastSyncAt: string | null;
      lastSyncAction?: string;
      spreadsheetTitle?: string;
      spreadsheetUrl?: string;
    }>(STORAGE_KEYS.sheetsSync, { lastSyncAt: null });
    return {
      kind: 'idle',
      lastSyncAt: saved.lastSyncAt || null,
      lastSyncAction: saved.lastSyncAction,
      spreadsheetTitle: saved.spreadsheetTitle,
      spreadsheetUrl: saved.spreadsheetUrl,
    };
  });

  const [sheetsDbConfig, setSheetsDbConfig] = useState<SheetsDatabaseConfig>(() =>
    loadFromStorage<SheetsDatabaseConfig>(
      STORAGE_KEYS.sheetsDbConfig,
      DEFAULT_SHEETS_DB_CONFIG
    )
  );
  const [countdownSec, setCountdownSec] = useState<number>(60);
  const [isAutoSaving, setIsAutoSaving] = useState<boolean>(false);
  const isAutoSavingRef = useRef<boolean>(false);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.sheetsDbConfig,
        JSON.stringify(sheetsDbConfig)
      );
    } catch {
      // ignore quota errors
    }
  }, [sheetsDbConfig]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.sheetsSync,
        JSON.stringify({
          lastSyncAt: sheetsSync.lastSyncAt,
          lastSyncAction: sheetsSync.lastSyncAction,
          spreadsheetTitle: sheetsSync.spreadsheetTitle,
          spreadsheetUrl: sheetsSync.spreadsheetUrl,
        })
      );
    } catch {
      // ignore quota errors
    }
  }, [
    sheetsSync.lastSyncAt,
    sheetsSync.lastSyncAction,
    sheetsSync.spreadsheetTitle,
    sheetsSync.spreadsheetUrl,
  ]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.agency, JSON.stringify(agency));
    } catch {
      // ignore quota errors
    }
  }, [agency]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.materials, JSON.stringify(materials));
    } catch {
      // ignore quota errors
    }
  }, [materials]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.movements, JSON.stringify(movements));
    } catch {
      // ignore quota errors
    }
  }, [movements]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.categories, JSON.stringify(categories));
    } catch {
      // ignore quota errors
    }
  }, [categories]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.requisitions,
        JSON.stringify(requisitions)
      );
    } catch {
      // ignore quota errors
    }
  }, [requisitions]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.physicalCounts,
        JSON.stringify(physicalCounts)
      );
    } catch {
      // ignore quota errors
    }
  }, [physicalCounts]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.vendors, JSON.stringify(vendors));
    } catch {
      // ignore quota errors
    }
  }, [vendors]);

  useEffect(() => {
    const unsubscribe = initAuth(
      (authedUser) => {
        setUser(authedUser);
        setNeedsAuth(false);
        setSheetsDbConfig((prev) =>
          prev.spreadsheetId ? { ...prev, isLocked: true } : prev
        );
      },
      () => {
        setUser(null);
        setNeedsAuth(true);
        setSheetsDbConfig((prev) =>
          prev.isLocked ? { ...prev, isLocked: false } : prev
        );
      }
    );
    return () => unsubscribe();
  }, []);

  const computedRows = useMemo(
    () => materials.map(computeMaterialRow),
    [materials]
  );

  // Keep latest snapshots in refs for the 60-second auto-save timer
  const latestSyncContextRef = useRef({
    agency,
    computedRows,
    categories,
    sheetsDbConfig,
  });
  latestSyncContextRef.current = {
    agency,
    computedRows,
    categories,
    sheetsDbConfig,
  };

  const performAutoSaveToSheets = useCallback(async () => {
    if (isAutoSavingRef.current) return;
    const {
      agency: curAgency,
      computedRows: curRows,
      categories: curCategories,
      sheetsDbConfig: curDb,
    } = latestSyncContextRef.current;

    if (
      !curDb.isLocked ||
      !curDb.autoSaveEnabled ||
      !curDb.spreadsheetId ||
      !curDb.selectedTab
    ) {
      return;
    }

    const token = await getAccessToken();
    if (!token) {
      setNeedsAuth(true);
      setSheetsSync((prev) => ({
        ...prev,
        kind: 'error',
        errorMessage:
          'สิทธิ์การเชื่อมต่อ Google หมดอายุ กรุณาเข้าสู่ระบบ Google ใหม่อีกครั้ง',
        message: undefined,
      }));
      return;
    }

    isAutoSavingRef.current = true;
    setIsAutoSaving(true);
    setSheetsSync((prev) => ({
      ...prev,
      kind: 'syncing',
      message: `กำลังบันทึกอัตโนมัติลงแท็บ "${curDb.selectedTab}"...`,
      errorMessage: undefined,
    }));

    try {
      const fullCategoryLabel = `ทุกหมวดหมู่ (${curCategories.join('/')})`;
      await updateExistingSheet(
        token,
        curDb.spreadsheetId,
        curDb.selectedTab,
        curAgency,
        curRows,
        fullCategoryLabel
      );

      setSheetsSync((prev) => ({
        ...prev,
        kind: 'success',
        lastSyncAt: new Date().toISOString(),
        lastSyncAction: 'บันทึกอัตโนมัติ (ทุก 60 วินาที)',
        message: `บันทึกข้อมูล ${curRows.length} รายการลง "${curDb.spreadsheetTitle}" (${curDb.selectedTab}) สำเร็จ`,
        errorMessage: undefined,
        spreadsheetTitle: curDb.spreadsheetTitle,
        spreadsheetUrl: curDb.spreadsheetUrl,
      }));
      setCountdownSec(60);
    } catch (err: unknown) {
      if (err instanceof GoogleSheetsApiError && err.status === 401) {
        clearAccessToken();
        setNeedsAuth(true);
        setSheetsSync((prev) => ({
          ...prev,
          kind: 'error',
          errorMessage:
            'สิทธิ์การเชื่อมต่อ Google หมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง',
          message: undefined,
        }));
      } else {
        const msg =
          err instanceof Error
            ? err.message
            : 'เกิดข้อผิดพลาดในการบันทึกอัตโนมัติลง Google Sheets';
        setSheetsSync((prev) => ({
          ...prev,
          kind: 'error',
          errorMessage: msg,
          message: undefined,
        }));
      }
      setCountdownSec(60);
    } finally {
      isAutoSavingRef.current = false;
      setIsAutoSaving(false);
    }
  }, []);

  const isAutoSaveActive =
    sheetsDbConfig.isLocked &&
    sheetsDbConfig.autoSaveEnabled &&
    Boolean(sheetsDbConfig.spreadsheetId) &&
    Boolean(sheetsDbConfig.selectedTab) &&
    !needsAuth &&
    Boolean(user);

  useEffect(() => {
    if (!isAutoSaveActive) {
      setCountdownSec(60);
      return;
    }

    const timer = window.setInterval(() => {
      setCountdownSec((prev) => {
        if (prev <= 1) {
          void performAutoSaveToSheets();
          return 60;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isAutoSaveActive, performAutoSaveToSheets]);

  const activeVoucher = useMemo(
    () =>
      requisitions.find((v) => v.id === selectedVoucherId) ||
      requisitions[0] ||
      null,
    [requisitions, selectedVoucherId]
  );

  const activeStockCardMaterial = useMemo(() => {
    const mains = computedRows.filter((r) => !r.isPriceVariant);
    return mains.find((m) => m.id === selectedStockCardId) || mains[0] || null;
  }, [computedRows, selectedStockCardId]);

  const activeStockCardRows = useMemo(() => {
    if (!activeStockCardMaterial) return [];
    return buildStockCardRows(
      activeStockCardMaterial,
      movements,
      requisitions,
      agency
    );
  }, [activeStockCardMaterial, movements, requisitions, agency]);

  const activeAuditDoc = useMemo(
    () => buildAuditDocumentData(activeAuditDocId, computedRows, agency),
    [activeAuditDocId, computedRows, agency]
  );

  const activePhysicalCount = useMemo(
    () =>
      physicalCounts.find((r) => r.id === selectedCountId) ||
      physicalCounts[0] ||
      null,
    [physicalCounts, selectedCountId]
  );

  const alertCount = useMemo(
    () =>
      computedRows.filter(
        (r) => !r.isPriceVariant && (r.stockStatus === 'out' || r.stockStatus === 'low')
      ).length,
    [computedRows]
  );

  const exportRows = useMemo(() => {
    if (selectedCategory === 'all') return computedRows;
    return computedRows.filter((r) => r.category === selectedCategory);
  }, [computedRows, selectedCategory]);

  const summaryExportRows = useMemo(() => {
    return groupTotalsByCategory(computedRows, categories).map((g) => ({
      category: g.category,
      beginningTotal: g.beginningTotal,
      purchasedTotal: g.purchasedTotal,
      usedTotal: g.usedTotal,
      remainingTotal: g.remainingTotal,
      note: agency.categoryNotes?.[g.category] || '',
    }));
  }, [computedRows, categories, agency.categoryNotes]);

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    setAuthError(null);
    setUnauthorizedDomain(null);
    setCopiedDomain(false);
    try {
      const res = await googleSignIn();
      if (res) {
        setUser(res.user);
        setNeedsAuth(false);
        setSheetsDbConfig((prev) =>
          prev.spreadsheetId ? { ...prev, isLocked: true } : prev
        );
        setSheetsSync((prev) => ({
          ...prev,
          kind: prev.kind === 'error' ? 'idle' : prev.kind,
          errorMessage: undefined,
        }));
      }
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const rawMsg =
        err instanceof Error ? err.message : 'ไม่สามารถเข้าสู่ระบบด้วย Google ได้';

      let friendlyMsg = rawMsg;
      if (
        code === 'auth/unauthorized-domain' ||
        rawMsg.includes('unauthorized-domain')
      ) {
        const host =
          typeof window !== 'undefined' ? window.location.hostname : '';
        setUnauthorizedDomain(host);
        friendlyMsg = `โดเมน "${host}" ยังไม่ได้รับอนุญาตให้เข้าสู่ระบบใน Firebase Authentication`;
      } else if (
        code === 'auth/popup-blocked' ||
        rawMsg.includes('popup-blocked')
      ) {
        friendlyMsg =
          'เบราว์เซอร์บล็อกหน้าต่างเข้าสู่ระบบ (Pop-up) กรุณาอนุญาต Pop-up สำหรับเว็บไซต์นี้แล้วลองใหม่อีกครั้ง';
      } else if (
        code === 'auth/popup-closed-by-user' ||
        rawMsg.includes('popup-closed-by-user')
      ) {
        friendlyMsg = 'คุณได้ปิดหน้าต่างเข้าสู่ระบบ Google ก่อนดำเนินการเสร็จสิ้น';
      }

      setAuthError(friendlyMsg);
      setSheetsSync((prev) => ({
        ...prev,
        kind: 'error',
        errorMessage: friendlyMsg,
      }));
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    await logout();
    setUser(null);
    setNeedsAuth(true);
    setSheetsDbConfig((prev) => ({
      ...prev,
      isLocked: false,
      autoSaveEnabled: false,
    }));
    setSheetsSync((prev) => ({
      ...prev,
      kind: 'idle',
      message: undefined,
      errorMessage: undefined,
    }));
  };

  const handleSaveMaterial = (entry: MaterialEntry) => {
    setMaterials((prev) => {
      const exists = prev.some((m) => m.id === entry.id);
      if (exists) {
        return prev.map((m) => (m.id === entry.id ? entry : m));
      }
      if (entry.isPriceVariant && entry.parentCode) {
        let idx = -1;
        for (let i = prev.length - 1; i >= 0; i--) {
          if (prev[i].code === entry.parentCode) {
            idx = i;
            break;
          }
        }
        if (idx >= 0) {
          const copy = [...prev];
          copy.splice(idx + 1, 0, entry);
          return copy;
        }
      }
      return [...prev, entry];
    });
    setFormOpen(false);
    setEditingEntry(null);
    setVariantParent(null);
  };

  const handleUpdateEntryInline = (updated: MaterialEntry) => {
    setMaterials((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
  };

  const handleUpdateThreshold = (entry: MaterialEntry, nextThreshold: number) => {
    setMaterials((prev) =>
      prev.map((m) =>
        m.id === entry.id
          ? { ...m, minThreshold: nextThreshold, updatedAt: new Date().toISOString() }
          : m
      )
    );
  };

  const handleAddVendor = (
    input: Omit<Vendor, 'id' | 'createdAt' | 'updatedAt'>
  ): Vendor => {
    const nowIso = new Date().toISOString();
    const created: Vendor = {
      id: `ven-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: input.name.trim(),
      taxId: input.taxId?.trim() || undefined,
      phone: input.phone?.trim() || undefined,
      contactPerson: input.contactPerson?.trim() || undefined,
      address: input.address?.trim() || undefined,
      note: input.note?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setVendors((prev) => [...prev, created]);
    return created;
  };

  const handleUpdateVendor = (next: Vendor) => {
    setVendors((prev) => prev.map((v) => (v.id === next.id ? next : v)));
  };

  const handleDeleteVendor = (vendorId: string) => {
    setVendors((prev) => prev.filter((v) => v.id !== vendorId));
  };

  const handleRecordMovement = (payload: {
    materialId: string;
    type: 'purchase' | 'use';
    qty: number;
    unitPrice: number;
    date: string;
    note: string;
    docNo?: string;
    counterparty?: string;
    vendorId?: string;
    vendorName?: string;
  }) => {
    const target = materials.find((m) => m.id === payload.materialId);
    if (!target) return;

    const totalAmount = payload.qty * payload.unitPrice;
    const newMovement: StockMovement = {
      id: `mov-${Date.now()}`,
      materialId: target.id,
      materialCode: target.code,
      materialName: target.name,
      type: payload.type,
      qty: payload.qty,
      unitPrice: payload.unitPrice,
      totalAmount,
      date: payload.date,
      note: payload.note,
      docNo: payload.docNo,
      counterparty: payload.counterparty,
      vendorId: payload.vendorId,
      vendorName: payload.vendorName,
    };

    setMovements((prev) => [newMovement, ...prev]);

    setMaterials((prev) =>
      prev.map((m) => {
        if (m.id !== target.id) return m;
        if (payload.type === 'purchase') {
          const totalPurchasedVal =
            m.purchasedQty * m.purchasedUnitPrice + totalAmount;
          const nextQty = m.purchasedQty + payload.qty;
          const weightedPrice =
            nextQty > 0 ? totalPurchasedVal / nextQty : payload.unitPrice;
          return {
            ...m,
            purchasedQty: nextQty,
            purchasedUnitPrice: Math.round(weightedPrice * 100) / 100,
            updatedAt: new Date().toISOString(),
          };
        } else {
          const totalUsedVal = m.usedQty * m.usedUnitPrice + totalAmount;
          const nextQty = m.usedQty + payload.qty;
          const weightedPrice =
            nextQty > 0 ? totalUsedVal / nextQty : payload.unitPrice;
          return {
            ...m,
            usedQty: nextQty,
            usedUnitPrice: Math.round(weightedPrice * 100) / 100,
            updatedAt: new Date().toISOString(),
          };
        }
      })
    );

    setMovementModalOpen(false);
    setMovementTarget(null);
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    setMaterials((prev) => prev.filter((m) => m.id !== deleteTarget.id));
    setDeleteTarget(null);
  };

  const handleSaveRequisition = (voucher: RequisitionVoucher) => {
    const prevVoucher = requisitions.find((v) => v.id === voucher.id);

    const oldQtyByMat = new Map<string, number>();
    if (prevVoucher) {
      for (const item of prevVoucher.items) {
        oldQtyByMat.set(
          item.materialId,
          (oldQtyByMat.get(item.materialId) || 0) + item.issuedQty
        );
      }
    }

    const newQtyByMat = new Map<string, number>();
    for (const item of voucher.items) {
      newQtyByMat.set(
        item.materialId,
        (newQtyByMat.get(item.materialId) || 0) + item.issuedQty
      );
    }

    const allMatIds = new Set<string>([
      ...oldQtyByMat.keys(),
      ...newQtyByMat.keys(),
    ]);

    const deltaByMat = new Map<string, number>();
    for (const matId of allMatIds) {
      const delta = (newQtyByMat.get(matId) || 0) - (oldQtyByMat.get(matId) || 0);
      if (delta !== 0) {
        deltaByMat.set(matId, delta);
      }
    }

    if (deltaByMat.size > 0) {
      const nowIso = new Date().toISOString();
      const newMovements: StockMovement[] = [];

      setMaterials((prev) =>
        prev.map((m) => {
          const delta = deltaByMat.get(m.id);
          if (!delta) return m;
          const nextUsedQty = Math.max(0, m.usedQty + delta);
          const fallbackPrice =
            m.usedUnitPrice || m.purchasedUnitPrice || m.beginningUnitPrice || 0;
          return {
            ...m,
            usedQty: nextUsedQty,
            usedUnitPrice: m.usedUnitPrice > 0 ? m.usedUnitPrice : fallbackPrice,
            updatedAt: nowIso,
          };
        })
      );

      for (const item of voucher.items) {
        const delta = deltaByMat.get(item.materialId);
        if (delta && delta > 0) {
          newMovements.push({
            id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            materialId: item.materialId,
            materialCode: item.materialCode,
            materialName: item.materialName,
            type: 'use',
            qty: delta,
            unitPrice: item.unitPrice,
            totalAmount: Math.round(delta * item.unitPrice * 100) / 100,
            date: voucher.date,
            docNo: voucher.voucherNo,
            counterparty: voucher.purpose || voucher.requesterName || 'เบิกใช้งานราชการ',
            note: prevVoucher
              ? `แก้ไขใบเบิกเลขที่ ${voucher.voucherNo}`
              : `เบิกจ่ายตามใบเบิกเลขที่ ${voucher.voucherNo}`,
          });
          // Ensure each material delta logs once even if duplicated across rows
          deltaByMat.delete(item.materialId);
        }
      }

      if (newMovements.length > 0) {
        setMovements((prev) => [...newMovements, ...prev]);
      }
    }

    setRequisitions((prev) => {
      if (prevVoucher) {
        return prev.map((v) => (v.id === voucher.id ? voucher : v));
      }
      return [voucher, ...prev];
    });

    setSelectedVoucherId(voucher.id);
    setReqFormOpen(false);
    setEditingVoucher(null);
  };

  const handleConfirmDeleteVoucher = () => {
    if (!deleteVoucherTarget) return;

    const revertByMat = new Map<string, number>();
    for (const item of deleteVoucherTarget.items) {
      revertByMat.set(
        item.materialId,
        (revertByMat.get(item.materialId) || 0) + item.issuedQty
      );
    }

    if (revertByMat.size > 0) {
      const nowIso = new Date().toISOString();
      setMaterials((prev) =>
        prev.map((m) => {
          const revertQty = revertByMat.get(m.id);
          if (!revertQty) return m;
          return {
            ...m,
            usedQty: Math.max(0, m.usedQty - revertQty),
            updatedAt: nowIso,
          };
        })
      );
    }

    const remaining = requisitions.filter(
      (v) => v.id !== deleteVoucherTarget.id
    );
    setRequisitions(remaining);
    if (selectedVoucherId === deleteVoucherTarget.id) {
      setSelectedVoucherId(remaining[0]?.id || '');
    }
    setDeleteVoucherTarget(null);
  };

  const handleCreatePhysicalCount = () => {
    const nowIso = new Date().toISOString();
    const seq = physicalCounts.length + 1;
    const seqStr = String(seq).padStart(2, '0');
    const newRecord: PhysicalInventoryCount = {
      id: `pc-${Date.now()}`,
      docNo: `ต.น. ${agency.fiscalYearBE}/${seqStr}`,
      title: `การตรวจนับพัสดุประจำปีงบประมาณ พ.ศ. ${agency.fiscalYearBE} (รอบที่ ${seq})`,
      fiscalYearBE: agency.fiscalYearBE,
      countDate: nowIso.slice(0, 10),
      status: 'draft',
      committeeChairName: agency.committeeChairName || '',
      committeeChairTitle:
        agency.committeeChairTitle || 'ประธานกรรมการตรวจนับพัสดุ',
      committeeMember1Name: agency.committeeMember1Name || '',
      committeeMember1Title:
        agency.committeeMember1Title || 'กรรมการตรวจนับพัสดุ',
      committeeMember2Name: agency.committeeMember2Name || '',
      committeeMember2Title:
        agency.committeeMember2Title || 'กรรมการตรวจนับพัสดุ',
      items: createCountItemsFromRows(computedRows),
      note: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setPhysicalCounts((prev) => [newRecord, ...prev]);
    setSelectedCountId(newRecord.id);
  };

  const handleUpdatePhysicalCount = (next: PhysicalInventoryCount) => {
    setPhysicalCounts((prev) =>
      prev.map((r) => (r.id === next.id ? next : r))
    );
  };

  const handleRefreshPhysicalCountBookQty = (recordId: string) => {
    const liveMains = computedRows.filter((r) => !r.isPriceVariant);
    const liveById = new Map(liveMains.map((m) => [m.id, m]));
    const nowIso = new Date().toISOString();

    setPhysicalCounts((prev) =>
      prev.map((rec) => {
        if (rec.id !== recordId || rec.status === 'adjusted') return rec;
        const seenIds = new Set<string>();
        const updatedItems: PhysicalCountItem[] = rec.items.map((item) => {
          seenIds.add(item.materialId);
          const live = liveById.get(item.materialId);
          if (!live) return item;
          return {
            ...item,
            materialCode: live.code,
            materialName: live.name,
            category: live.category,
            unit: live.unit,
            unitPrice: getUnitPriceForCount(live),
            bookQty: live.remainingQty,
          };
        });

        for (const live of liveMains) {
          if (!seenIds.has(live.id)) {
            updatedItems.push({
              materialId: live.id,
              materialCode: live.code,
              materialName: live.name,
              category: live.category,
              unit: live.unit,
              unitPrice: getUnitPriceForCount(live),
              bookQty: live.remainingQty,
              actualQty: null,
              condition: 'good',
              remark: '',
            });
          }
        }

        return {
          ...rec,
          items: updatedItems,
          updatedAt: nowIso,
        };
      })
    );
  };

  const handleConfirmDeleteCount = () => {
    if (!deleteCountTarget) return;
    const remaining = physicalCounts.filter(
      (r) => r.id !== deleteCountTarget.id
    );
    setPhysicalCounts(remaining);
    if (selectedCountId === deleteCountTarget.id) {
      setSelectedCountId(remaining[0]?.id || '');
    }
    setDeleteCountTarget(null);
  };

  const handleAdjustStockFromCount = (record: PhysicalInventoryCount) => {
    if (record.status === 'adjusted') return;
    const nowIso = new Date().toISOString();
    const adjustItems = record.items.filter(
      (item) =>
        item.actualQty !== null &&
        item.actualQty !== undefined &&
        Math.abs(roundCurrency(item.actualQty - item.bookQty)) > 0.0001
    );

    if (adjustItems.length === 0) return;

    const deltaMap = new Map<string, { diff: number; item: PhysicalCountItem }>();
    for (const item of adjustItems) {
      const diff = roundCurrency((item.actualQty as number) - item.bookQty);
      deltaMap.set(item.materialId, { diff, item });
    }

    const newMovements: StockMovement[] = [];

    setMaterials((prev) =>
      prev.map((m) => {
        const adj = deltaMap.get(m.id);
        if (!adj) return m;
        const unitPrice = adj.item.unitPrice;
        const absDiff = Math.abs(adj.diff);
        if (adj.diff > 0) {
          const nextPurchasedQty = roundCurrency(m.purchasedQty + absDiff);
          const nextTotalVal =
            m.purchasedQty * m.purchasedUnitPrice + absDiff * unitPrice;
          const weightedPrice =
            nextPurchasedQty > 0
              ? roundCurrency(nextTotalVal / nextPurchasedQty)
              : unitPrice;
          newMovements.push({
            id: `mov-adj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            materialId: m.id,
            materialCode: m.code,
            materialName: m.name,
            type: 'purchase',
            qty: absDiff,
            unitPrice,
            totalAmount: roundCurrency(absDiff * unitPrice),
            date: record.countDate || nowIso.slice(0, 10),
            docNo: record.docNo,
            counterparty: 'ปรับยอดจากการตรวจนับพัสดุประจำปี (เกินบัญชี)',
            note:
              adj.item.remark ||
              `ปรับเพิ่มยอดจากผลตรวจนับจริง (${adj.item.bookQty} → ${adj.item.actualQty})`,
          });
          return {
            ...m,
            purchasedQty: nextPurchasedQty,
            purchasedUnitPrice: weightedPrice,
            updatedAt: nowIso,
          };
        } else {
          const nextUsedQty = roundCurrency(m.usedQty + absDiff);
          const fallbackPrice =
            m.usedUnitPrice || m.purchasedUnitPrice || m.beginningUnitPrice || unitPrice;
          newMovements.push({
            id: `mov-adj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            materialId: m.id,
            materialCode: m.code,
            materialName: m.name,
            type: 'use',
            qty: absDiff,
            unitPrice: fallbackPrice,
            totalAmount: roundCurrency(absDiff * fallbackPrice),
            date: record.countDate || nowIso.slice(0, 10),
            docNo: record.docNo,
            counterparty: 'ปรับยอดจากการตรวจนับพัสดุประจำปี (ขาดบัญชี)',
            note:
              adj.item.remark ||
              `ปรับลดยอดจากผลตรวจนับจริง (${adj.item.bookQty} → ${adj.item.actualQty})`,
          });
          return {
            ...m,
            usedQty: nextUsedQty,
            usedUnitPrice: m.usedUnitPrice > 0 ? m.usedUnitPrice : fallbackPrice,
            updatedAt: nowIso,
          };
        }
      })
    );

    if (newMovements.length > 0) {
      setMovements((prev) => [...newMovements, ...prev]);
    }

    setPhysicalCounts((prev) =>
      prev.map((r) =>
        r.id === record.id
          ? {
              ...r,
              status: 'adjusted',
              adjustedAt: nowIso,
              updatedAt: nowIso,
            }
          : r
      )
    );
  };

  const handleAddCategory = (name: string) => {
    setCategories((prev) => (prev.includes(name) ? prev : [...prev, name]));
  };

  const handleRenameCategory = (oldName: string, newName: string) => {
    setCategories((prev) => prev.map((c) => (c === oldName ? newName : c)));
    setMaterials((prev) =>
      prev.map((m) =>
        m.category === oldName
          ? { ...m, category: newName, updatedAt: new Date().toISOString() }
          : m
      )
    );
    if (selectedCategory === oldName) {
      setSelectedCategory(newName);
    }
  };

  const handleReorderCategory = (index: number, direction: 'up' | 'down') => {
    setCategories((prev) => {
      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(targetIndex, 0, moved);
      return copy;
    });
  };

  const handleDeleteCategory = (name: string, reassignTo: string) => {
    if (reassignTo) {
      setMaterials((prev) =>
        prev.map((m) =>
          m.category === name
            ? { ...m, category: reassignTo, updatedAt: new Date().toISOString() }
            : m
        )
      );
    }
    setCategories((prev) => prev.filter((c) => c !== name));
    if (selectedCategory === name) {
      setSelectedCategory('all');
    }
  };

  const handleResetDefaultCategories = () => {
    setCategories((prev) => {
      const missing = DEFAULT_MATERIAL_CATEGORIES.filter(
        (d) => !prev.includes(d)
      );
      return [...prev, ...missing];
    });
  };

  const handleDownloadBackupJson = (): string => {
    const payload = buildBackupPayload({
      agency,
      categories,
      materials,
      movements,
      requisitions,
      physicalCounts,
      vendors,
    });
    const filename = downloadBackupJson(payload);
    const nowIso = new Date().toISOString();
    setLastBackupAt(nowIso);
    try {
      localStorage.setItem(STORAGE_KEYS.lastBackup, nowIso);
    } catch {
      // ignore storage quota errors
    }
    return filename;
  };

  const handleRestoreBackupJson = (
    payload: InventoryBackupPayload,
    mode: 'replace' | 'merge'
  ): { message: string } => {
    if (mode === 'replace') {
      const next = payload.data;
      setAgency(next.agency);
      setCategories(next.categories);
      setMaterials(next.materials);
      setMovements(next.movements);
      setRequisitions(next.requisitions);
      if (Array.isArray(next.physicalCounts)) {
        setPhysicalCounts(next.physicalCounts);
        setSelectedCountId(next.physicalCounts[0]?.id || '');
      }
      if (Array.isArray(next.vendors)) {
        setVendors(next.vendors);
      }
      setSelectedCategory('all');
      setSelectedVoucherId(next.requisitions[0]?.id || '');
      setSelectedStockCardId(
        next.materials.find((m) => !m.isPriceVariant)?.id ||
          next.materials[0]?.id ||
          ''
      );
      return {
        message: `กู้คืนข้อมูลทั้งหมดเรียบร้อยแล้ว (${next.materials.length} รายการวัสดุ, ${next.movements.length} ประวัติรับ-จ่าย, ${next.requisitions.length} ใบเบิก, ${(next.physicalCounts || []).length} รอบตรวจนับ, ${(next.vendors || []).length} ผู้จัดจำหน่าย)`,
      };
    }

    const result = mergeBackupDatasets(
      {
        agency,
        categories,
        materials,
        movements,
        requisitions,
        physicalCounts,
        vendors,
      },
      payload.data
    );
    setCategories(result.merged.categories);
    setMaterials(result.merged.materials);
    setMovements(result.merged.movements);
    setRequisitions(result.merged.requisitions);
    if (Array.isArray(result.merged.physicalCounts)) {
      setPhysicalCounts(result.merged.physicalCounts);
    }
    if (Array.isArray(result.merged.vendors)) {
      setVendors(result.merged.vendors);
    }

    return {
      message: `ผสานข้อมูลเรียบร้อยแล้ว: เพิ่มวัสดุใหม่ ${result.addedMaterials} รายการ, ประเภท ${result.addedCategories} หมวด, ประวัติรับ-จ่าย ${result.addedMovements} รายการ และใบเบิก ${result.addedRequisitions} ใบ`,
    };
  };

  const viewTitles: Record<AppView, string> = {
    overview: 'ภาพรวมและสรุปยอดประจำปี',
    ledger: 'แบบบัญชีรายงานวัสดุประจำปี',
    stockcard: 'รายงานบัญชีวัสดุ (รายตัว)',
    requisition: 'เบิกจ่ายวัสดุ (ใบเบิกวัสดุ)',
    physical_count: 'บันทึกผลการตรวจนับพัสดุประจำปี',
    summary: 'แบบสรุปประเภทวัสดุคงเหลือ ประจำปีงบประมาณ',
    audit_reports: 'ชุดรายงานตรวจสอบพัสดุประจำปี (เอกสาร 2–4)',
    depreciation: 'คำนวณค่าเสื่อมราคาแบบเส้นตรงรายปี',
    alerts: 'ระบบแจ้งเตือนวัสดุใกล้หมด',
    sheets: 'เชื่อมต่อและซิงค์ Google Sheets',
  };

  const categoryLabel =
    selectedCategory === 'all' ? 'ทุกหมวดหมู่' : selectedCategory;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="flex min-h-screen no-print">
        <Sidebar
          activeView={activeView}
          onSelectView={setActiveView}
          onOpenCategorySettings={() => setCategorySettingsOpen(true)}
          onOpenBackupRestore={() => setBackupModalOpen(true)}
          agency={agency}
          alertCount={alertCount}
          sheetsConnected={!needsAuth && Boolean(user)}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        <div className="flex flex-1 flex-col min-w-0">
          {/* Top Bar Contract: Breadcrumb on left, concise single-line actions on right */}
          <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
                aria-label="เปิดเมนูนำทาง"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="hidden sm:inline text-slate-400 whitespace-nowrap">
                  บัญชีวัสดุ พ.ศ. {agency.fiscalYearBE}
                </span>
                <span className="hidden sm:inline text-slate-300">/</span>
                <h1 className="font-semibold text-slate-900 truncate">
                  {viewTitles[activeView]}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {alertCount > 0 && activeView !== 'alerts' && (
                <button
                  type="button"
                  onClick={() => setActiveView('alerts')}
                  className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 whitespace-nowrap shrink-0"
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  ใกล้หมด {alertCount} รายการ
                </button>
              )}

              <button
                type="button"
                onClick={() => setBackupModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                title="สำรองและนำข้อมูลกลับมาใช้แบบไฟล์ .json"
              >
                <DatabaseBackup className="h-3.5 w-3.5 text-teal-700" />
                <span className="hidden xl:inline">สำรอง .json</span>
              </button>

              <button
                type="button"
                disabled={
                  (activeView === 'requisition' && !activeVoucher) ||
                  (activeView === 'stockcard' && !activeStockCardMaterial) ||
                  (activeView === 'physical_count' && !activePhysicalCount)
                }
                onClick={() => {
                  if (activeView === 'summary') {
                    exportCategorySummaryToExcel(agency, summaryExportRows);
                  } else if (activeView === 'audit_reports') {
                    exportAuditDocumentToExcel(activeAuditDoc, agency);
                  } else if (activeView === 'requisition') {
                    if (activeVoucher) {
                      exportRequisitionToExcel(activeVoucher, agency);
                    }
                  } else if (activeView === 'stockcard') {
                    if (activeStockCardMaterial) {
                      exportStockCardToExcel(
                        activeStockCardMaterial,
                        activeStockCardRows,
                        agency
                      );
                    }
                  } else if (activeView === 'physical_count') {
                    if (activePhysicalCount) {
                      exportPhysicalCountToExcel(activePhysicalCount, agency);
                    }
                  } else {
                    exportLedgerToExcel(agency, exportRows, categoryLabel);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <FileDown className="h-3.5 w-3.5 text-emerald-700" />
                <span className="hidden sm:inline">ส่งออก</span> Excel
              </button>

              <button
                type="button"
                disabled={
                  (activeView === 'requisition' && !activeVoucher) ||
                  (activeView === 'stockcard' && !activeStockCardMaterial) ||
                  (activeView === 'physical_count' && !activePhysicalCount)
                }
                onClick={() => {
                  if (activeView === 'summary') {
                    setPrintTarget('summary');
                    setTimeout(() => window.print(), 120);
                  } else if (activeView === 'audit_reports') {
                    setPrintTarget('audit_single');
                    setTimeout(() => window.print(), 120);
                  } else if (activeView === 'requisition') {
                    if (activeVoucher) {
                      setPrintTarget('requisition');
                      setTimeout(() => window.print(), 120);
                    }
                  } else if (activeView === 'stockcard') {
                    if (activeStockCardMaterial) {
                      setPrintTarget('stockcard');
                      setTimeout(() => window.print(), 120);
                    }
                  } else if (activeView === 'physical_count') {
                    if (activePhysicalCount) {
                      setPrintTarget('physical_count');
                      setTimeout(() => window.print(), 120);
                    }
                  } else {
                    setPrintTarget('ledger');
                    setPrintPreviewOpen(true);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Printer className="h-3.5 w-3.5 text-slate-700" />
                <span className="hidden sm:inline">ส่งออก</span> PDF
              </button>

              <button
                type="button"
                onClick={() => {
                  setEditingEntry(null);
                  setVariantParent(null);
                  setFormOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                เพิ่มวัสดุ
              </button>
            </div>
          </header>

          <SheetsStatusBar
            isConnected={!needsAuth && Boolean(user)}
            userEmail={user?.email}
            syncStatus={sheetsSync}
            dbConfig={sheetsDbConfig}
            countdownSec={countdownSec}
            activeView={activeView}
            onNavigateToSheets={() => setActiveView('sheets')}
            onTriggerManualSave={() => void performAutoSaveToSheets()}
            onClearStatusAlert={() =>
              setSheetsSync((prev) => ({
                ...prev,
                kind: 'idle',
                message: undefined,
                errorMessage: undefined,
              }))
            }
          />

          <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto space-y-6">
            {authError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 space-y-2.5">
                <div className="font-semibold text-red-900">{authError}</div>
                {unauthorizedDomain && (
                  <div className="rounded-lg border border-red-200 bg-white p-3 text-slate-700 space-y-2">
                    <div className="font-medium text-slate-900">
                      วิธีแก้ไข: เพิ่มโดเมนด้านล่างใน Firebase Console (Authorized domains)
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono-tabular text-[11px] text-slate-900 select-all">
                        {unauthorizedDomain}
                      </code>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(unauthorizedDomain);
                            setCopiedDomain(true);
                            setTimeout(() => setCopiedDomain(false), 2000);
                          } catch {
                            // clipboard fallback ignored
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {copiedDomain ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-600" />
                            คัดลอกแล้ว
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            คัดลอกโดเมน
                          </>
                        )}
                      </button>
                      <a
                        href={`https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-teal-800"
                      >
                        เปิดตั้งค่า Firebase Console
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                    <ol className="list-decimal pl-4 space-y-0.5 text-[11px] text-slate-600">
                      <li>
                        เปิดหน้า <strong>Firebase Console &rarr; Authentication &rarr; Settings &rarr; Authorized domains</strong>
                      </li>
                      <li>
                        กดปุ่ม <strong>Add domain</strong> แล้ววางโดเมน <code className="font-mono-tabular">{unauthorizedDomain}</code> ลงไป จากนั้นกด <strong>Add</strong>
                      </li>
                      <li>กลับมาที่หน้านี้แล้วกดปุ่ม <strong>Sign in with Google</strong> อีกครั้ง</li>
                    </ol>
                  </div>
                )}
              </div>
            )}

            {activeView === 'overview' && (
              <DashboardOverview
                agency={agency}
                rows={computedRows}
                categories={categories}
                movements={movements}
                vendors={vendors}
                onAddVendor={handleAddVendor}
                onUpdateVendor={handleUpdateVendor}
                onDeleteVendor={handleDeleteVendor}
                onNavigate={setActiveView}
                onSelectCategory={(cat) => setSelectedCategory(cat)}
                onQuickRestock={(row) => {
                  setMovementTarget(row);
                  setMovementDefaultType('purchase');
                  setMovementModalOpen(true);
                }}
                onOpenCategorySettings={() => setCategorySettingsOpen(true)}
              />
            )}

            {activeView === 'ledger' && (
              <MaterialLedgerTable
                agency={agency}
                onUpdateAgency={setAgency}
                rows={computedRows}
                categories={categories}
                selectedCategory={selectedCategory}
                onSelectCategory={setSelectedCategory}
                onOpenCategorySettings={() => setCategorySettingsOpen(true)}
                onAddMaterial={() => {
                  setEditingEntry(null);
                  setVariantParent(null);
                  setFormOpen(true);
                }}
                onAddVariant={(parent) => {
                  setEditingEntry(null);
                  setVariantParent(parent);
                  setFormOpen(true);
                }}
                onEditMaterial={(entry) => {
                  setVariantParent(null);
                  setEditingEntry(entry);
                  setFormOpen(true);
                }}
                onDeleteMaterial={(entry) => setDeleteTarget(entry)}
                onRecordMovement={(row) => {
                  setMovementTarget(row);
                  setMovementDefaultType('use');
                  setMovementModalOpen(true);
                }}
              />
            )}

            {activeView === 'stockcard' && (
              <StockCardView
                agency={agency}
                rows={computedRows}
                categories={categories}
                movements={movements}
                requisitions={requisitions}
                selectedMaterialId={activeStockCardMaterial?.id || ''}
                onSelectMaterial={setSelectedStockCardId}
                onUpdateMaterialMeta={handleUpdateEntryInline}
                onRecordMovement={(row) => {
                  setMovementTarget(row);
                  setMovementDefaultType('use');
                  setMovementModalOpen(true);
                }}
                onPrintStockCard={() => {
                  setPrintTarget('stockcard');
                  setTimeout(() => window.print(), 150);
                }}
              />
            )}

            {activeView === 'summary' && (
              <CategorySummaryReportView
                agency={agency}
                onUpdateAgency={setAgency}
                rows={computedRows}
                categories={categories}
                onPrintSummary={() => {
                  setPrintTarget('summary');
                  setTimeout(() => window.print(), 150);
                }}
              />
            )}

            {activeView === 'audit_reports' && (
              <AuditReportsView
                agency={agency}
                onUpdateAgency={setAgency}
                rows={computedRows}
                activeDocId={activeAuditDocId}
                onSelectDocId={setActiveAuditDocId}
                categoryLabel={categoryLabel}
                onPrintSingle={() => {
                  setPrintTarget('audit_single');
                  setTimeout(() => window.print(), 150);
                }}
                onPrintBundle={() => {
                  setPrintTarget('audit_bundle');
                  setTimeout(() => window.print(), 150);
                }}
              />
            )}

            {activeView === 'requisition' && (
              <RequisitionView
                agency={agency}
                vouchers={requisitions}
                selectedVoucherId={activeVoucher?.id || ''}
                onSelectVoucher={setSelectedVoucherId}
                onCreateVoucher={() => {
                  setEditingVoucher(null);
                  setReqFormOpen(true);
                }}
                onEditVoucher={(voucher) => {
                  setEditingVoucher(voucher);
                  setReqFormOpen(true);
                }}
                onDeleteVoucher={(voucher) => setDeleteVoucherTarget(voucher)}
                onPrintVoucher={() => {
                  setPrintTarget('requisition');
                  setTimeout(() => window.print(), 150);
                }}
              />
            )}

            {activeView === 'physical_count' && (
              <PhysicalInventoryCountView
                agency={agency}
                rows={computedRows}
                categories={categories}
                records={physicalCounts}
                selectedRecordId={activePhysicalCount?.id || ''}
                onSelectRecord={setSelectedCountId}
                onCreateRecord={handleCreatePhysicalCount}
                onUpdateRecord={handleUpdatePhysicalCount}
                onDeleteRecord={(record) => setDeleteCountTarget(record)}
                onRefreshBookQty={handleRefreshPhysicalCountBookQty}
                onAdjustInventory={handleAdjustStockFromCount}
                onPrintReport={() => {
                  setPrintTarget('physical_count');
                  setTimeout(() => window.print(), 150);
                }}
              />
            )}

            {activeView === 'depreciation' && (
              <DepreciationView
                agency={agency}
                rows={computedRows}
                onUpdateEntry={handleUpdateEntryInline}
              />
            )}

            {activeView === 'alerts' && (
              <LowStockAlertsView
                rows={computedRows}
                onQuickRestock={(row) => {
                  setMovementTarget(row);
                  setMovementDefaultType('purchase');
                  setMovementModalOpen(true);
                }}
                onUpdateThreshold={handleUpdateThreshold}
              />
            )}

            {activeView === 'sheets' && (
              <GoogleSheetsSyncView
                user={user}
                needsAuth={needsAuth}
                isLoggingIn={isLoggingIn}
                onLogin={handleGoogleLogin}
                onLogout={handleGoogleLogout}
                getToken={getAccessToken}
                onRequireReauth={() => setNeedsAuth(true)}
                agency={agency}
                rows={exportRows}
                allRows={computedRows}
                categories={categories}
                selectedCategory={selectedCategory}
                dbConfig={sheetsDbConfig}
                onUpdateDbConfig={setSheetsDbConfig}
                countdownSec={countdownSec}
                isAutoSaving={isAutoSaving}
                onTriggerSaveNow={performAutoSaveToSheets}
                onImportEntries={(imported, mode) => {
                  const importedCats = Array.from(
                    new Set(imported.map((item) => item.category).filter(Boolean))
                  );
                  setCategories((prev) => {
                    const missing = importedCats.filter((c) => !prev.includes(c));
                    return missing.length > 0 ? [...prev, ...missing] : prev;
                  });
                  if (mode === 'replace') {
                    setMaterials(imported);
                  } else {
                    setMaterials((prev) => [...prev, ...imported]);
                  }
                  setActiveView('ledger');
                }}
                onSyncStart={(message) =>
                  setSheetsSync((prev) => ({
                    ...prev,
                    kind: 'syncing',
                    message,
                    errorMessage: undefined,
                  }))
                }
                onSyncSuccess={({
                  action,
                  message,
                  spreadsheetTitle,
                  spreadsheetUrl,
                }) =>
                  setSheetsSync((prev) => ({
                    ...prev,
                    kind: 'success',
                    lastSyncAt: new Date().toISOString(),
                    lastSyncAction: action,
                    message,
                    errorMessage: undefined,
                    spreadsheetTitle:
                      spreadsheetTitle ?? prev.spreadsheetTitle,
                    spreadsheetUrl: spreadsheetUrl ?? prev.spreadsheetUrl,
                  }))
                }
                onSyncError={(errorMessage) =>
                  setSheetsSync((prev) => ({
                    ...prev,
                    kind: 'error',
                    errorMessage,
                    message: undefined,
                  }))
                }
                onSheetLinked={(spreadsheetTitle, spreadsheetUrl) =>
                  setSheetsSync((prev) => ({
                    ...prev,
                    kind: 'idle',
                    message: undefined,
                    errorMessage: undefined,
                    spreadsheetTitle,
                    spreadsheetUrl,
                  }))
                }
              />
            )}
          </main>
        </div>
      </div>

      {/* Official PDF Print Preview & Print DOM */}
      {printTarget === 'summary' ? (
        <div className="print-only">
          <PrintableCategorySummaryDocument
            agency={agency}
            summaryRows={summaryExportRows}
          />
        </div>
      ) : printTarget === 'requisition' && activeVoucher ? (
        <div className="print-only">
          <PrintableRequisitionDocument voucher={activeVoucher} />
        </div>
      ) : printTarget === 'stockcard' && activeStockCardMaterial ? (
        <div className="print-only">
          <PrintableStockCardDocument
            material={activeStockCardMaterial}
            cardRows={activeStockCardRows}
            agency={agency}
          />
        </div>
      ) : printTarget === 'physical_count' && activePhysicalCount ? (
        <div className="print-only">
          <PrintablePhysicalCountDocument
            record={activePhysicalCount}
            agency={agency}
          />
        </div>
      ) : printTarget === 'audit_single' ? (
        <div className="print-only">
          <PrintableAuditDocument doc={activeAuditDoc} agency={agency} />
        </div>
      ) : printTarget === 'audit_bundle' ? (
        <div className="print-only">
          <PrintableAuditBundle agency={agency} rows={computedRows} />
        </div>
      ) : (
        <OfficialPrintReport
          agency={agency}
          rows={exportRows}
          categories={categories}
          selectedCategory={selectedCategory}
          previewOpen={printPreviewOpen}
          onClosePreview={() => setPrintPreviewOpen(false)}
          onPrintNow={() => {
            setPrintTarget('ledger');
            setPrintPreviewOpen(false);
            setTimeout(() => window.print(), 150);
          }}
        />
      )}

      {/* Add / Edit Material Modal */}
      <MaterialFormModal
        open={formOpen}
        initialEntry={editingEntry}
        presetVariantParent={variantParent}
        categories={categories}
        defaultCategory={
          selectedCategory === 'all'
            ? categories[0] || 'วัสดุสำนักงาน'
            : selectedCategory
        }
        onSave={handleSaveMaterial}
        onClose={() => {
          setFormOpen(false);
          setEditingEntry(null);
          setVariantParent(null);
        }}
      />

      {/* Quick Stock Receipt / Issuance Modal */}
      <StockMovementModal
        open={movementModalOpen}
        material={movementTarget}
        defaultType={movementDefaultType}
        vendors={vendors}
        onAddVendor={handleAddVendor}
        onSubmit={handleRecordMovement}
        onClose={() => {
          setMovementModalOpen(false);
          setMovementTarget(null);
        }}
      />

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="ยืนยันการลบรายการวัสดุ?"
        description={`คุณต้องการลบรายการ "${deleteTarget?.code || ''} ${
          deleteTarget?.name || ''
        }" ออกจากบัญชีวัสดุประจำปีหรือไม่?`}
        confirmLabel="ลบรายการ"
        cancelLabel="ยกเลิก"
        tone="danger"
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Category Management Modal */}
      <CategorySettingsModal
        open={categorySettingsOpen}
        categories={categories}
        materials={materials}
        onAddCategory={handleAddCategory}
        onRenameCategory={handleRenameCategory}
        onReorderCategory={handleReorderCategory}
        onDeleteCategory={handleDeleteCategory}
        onResetDefaults={handleResetDefaultCategories}
        onClose={() => setCategorySettingsOpen(false)}
      />

      {/* Requisition Create / Edit Modal */}
      <RequisitionFormModal
        open={reqFormOpen}
        initialVoucher={editingVoucher}
        rows={computedRows}
        agency={agency}
        nextVoucherSeq={requisitions.length + 1}
        onSave={handleSaveRequisition}
        onClose={() => {
          setReqFormOpen(false);
          setEditingVoucher(null);
        }}
      />

      {/* Delete Requisition Confirmation Modal */}
      <ConfirmModal
        open={Boolean(deleteVoucherTarget)}
        title="ยืนยันการลบใบเบิกวัสดุ?"
        description={`คุณต้องการลบใบเบิกวัสดุเลขที่ "${
          deleteVoucherTarget?.voucherNo || ''
        }" และคืนยอดวัสดุที่จ่ายออกกลับเข้าคลังหรือไม่?`}
        confirmLabel="ลบใบเบิกและคืนยอด"
        cancelLabel="ยกเลิก"
        tone="danger"
        onConfirm={handleConfirmDeleteVoucher}
        onCancel={() => setDeleteVoucherTarget(null)}
      />

      {/* Delete Physical Count Confirmation Modal */}
      <ConfirmModal
        open={Boolean(deleteCountTarget)}
        title="ยืนยันการลบรอบตรวจนับพัสดุ?"
        description={`คุณต้องการลบรอบตรวจนับเลขที่ "${
          deleteCountTarget?.docNo || ''
        }" (${deleteCountTarget?.title || ''}) หรือไม่?`}
        confirmLabel="ลบรอบตรวจนับ"
        cancelLabel="ยกเลิก"
        tone="danger"
        onConfirm={handleConfirmDeleteCount}
        onCancel={() => setDeleteCountTarget(null)}
      />

      {/* JSON Backup & Restore Modal */}
      <BackupRestoreModal
        open={backupModalOpen}
        currentData={{
          agency,
          categories,
          materials,
          movements,
          requisitions,
          physicalCounts,
          vendors,
        }}
        lastBackupAt={lastBackupAt}
        onDownloadBackup={handleDownloadBackupJson}
        onRestoreBackup={handleRestoreBackupJson}
        onClose={() => setBackupModalOpen(false)}
      />
    </div>
  );
}
