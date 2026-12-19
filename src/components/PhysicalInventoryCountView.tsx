import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  FileDown,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  AgencyProfile,
  ComputedMaterialRow,
  PhysicalCountCondition,
  PhysicalCountItem,
  PhysicalInventoryCount,
} from '../types/inventory';
import {
  formatCurrency,
  formatNumber,
  roundCurrency,
} from '../utils/calculations';
import { exportPhysicalCountToExcel } from '../utils/exportExcel';
import { ConfirmModal } from './ConfirmModal';

const CONDITION_OPTIONS: Array<{
  value: PhysicalCountCondition;
  label: string;
}> = [
  { value: 'good', label: 'ปกติ / ใช้งานได้' },
  { value: 'damaged', label: 'ชำรุด' },
  { value: 'expired', label: 'หมดอายุ' },
  { value: 'obsolete', label: 'เสื่อมสภาพ' },
];

const CONDITION_LABELS: Record<PhysicalCountCondition, string> = {
  good: 'ปกติ / ใช้งานได้',
  damaged: 'ชำรุด',
  expired: 'หมดอายุ',
  obsolete: 'เสื่อมสภาพ',
};

const STATUS_LABELS: Record<PhysicalInventoryCount['status'], string> = {
  draft: 'กำลังตรวจนับ (ร่าง)',
  completed: 'ตรวจนับเสร็จสิ้น',
  adjusted: 'ปรับยอดบัญชีแล้ว',
};

function formatThaiDateDisplay(isoDate: string): string {
  if (!isoDate) return '-';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const yearBE = Number(parts[0]) + 543;
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const months = [
    'ม.ค.',
    'ก.พ.',
    'มี.ค.',
    'เม.ย.',
    'พ.ค.',
    'มิ.ย.',
    'ก.ค.',
    'ส.ค.',
    'ก.ย.',
    'ต.ค.',
    'พ.ย.',
    'ธ.ค.',
  ];
  if (Number.isNaN(yearBE) || Number.isNaN(day) || !months[monthIdx]) {
    return isoDate;
  }
  return `${day} ${months[monthIdx]} ${yearBE}`;
}

function formatThaiDateLong(isoDate: string): string {
  if (!isoDate) return '-';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const yearBE = Number(parts[0]) + 543;
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const months = [
    'มกราคม',
    'กุมภาพันธ์',
    'มีนาคม',
    'เมษายน',
    'พฤษภาคม',
    'มิถุนายน',
    'กรกฎาคม',
    'สิงหาคม',
    'กันยายน',
    'ตุลาคม',
    'พฤศจิกายน',
    'ธันวาคม',
  ];
  if (Number.isNaN(yearBE) || Number.isNaN(day) || !months[monthIdx]) {
    return isoDate;
  }
  return `${day} ${months[monthIdx]} พ.ศ. ${yearBE}`;
}

function computeSummary(items: PhysicalCountItem[]) {
  let totalItems = items.length;
  let countedCount = 0;
  let uncountedCount = 0;
  let matchedCount = 0;
  let shortCount = 0;
  let overCount = 0;
  let totalBookValue = 0;
  let totalActualValue = 0;
  let totalVarianceValue = 0;
  let countedBookValue = 0;
  let varianceItems: Array<{
    item: PhysicalCountItem;
    varianceQty: number;
    varianceVal: number;
  }> = [];

  for (const item of items) {
    const bookVal = roundCurrency(item.bookQty * item.unitPrice);
    totalBookValue = roundCurrency(totalBookValue + bookVal);

    if (item.actualQty === null || item.actualQty === undefined) {
      uncountedCount += 1;
      continue;
    }

    countedCount += 1;
    const actualVal = roundCurrency(item.actualQty * item.unitPrice);
    const varianceQty = roundCurrency(item.actualQty - item.bookQty);
    const varianceVal = roundCurrency(actualVal - bookVal);

    countedBookValue = roundCurrency(countedBookValue + bookVal);
    totalActualValue = roundCurrency(totalActualValue + actualVal);
    totalVarianceValue = roundCurrency(totalVarianceValue + varianceVal);

    if (Math.abs(varianceQty) < 0.0001) {
      matchedCount += 1;
    } else if (varianceQty < 0) {
      shortCount += 1;
      varianceItems.push({ item, varianceQty, varianceVal });
    } else {
      overCount += 1;
      varianceItems.push({ item, varianceQty, varianceVal });
    }
  }

  const progressPct =
    totalItems > 0 ? Math.round((countedCount / totalItems) * 100) : 0;

  return {
    totalItems,
    countedCount,
    uncountedCount,
    matchedCount,
    shortCount,
    overCount,
    progressPct,
    totalBookValue,
    countedBookValue,
    totalActualValue,
    totalVarianceValue,
    varianceItems,
  };
}

export const PrintablePhysicalCountDocument: React.FC<{
  record: PhysicalInventoryCount;
  agency: AgencyProfile;
}> = ({ record, agency }) => {
  const summary = computeSummary(record.items);

  return (
    <div className="bg-white text-slate-900">
      <div className="flex items-start justify-between gap-4 text-[11px] text-slate-700 mb-2">
        <div>หน่วยงาน: {agency.agencyName}</div>
        <div className="font-mono-tabular">เลขที่เอกสาร: {record.docNo}</div>
      </div>

      <div className="text-center space-y-1">
        <h1 className="text-sm font-bold text-slate-900">
          รายงานผลการตรวจนับพัสดุประจำปีงบประมาณ พ.ศ. {record.fiscalYearBE}
        </h1>
        <div className="text-xs font-medium text-slate-800">{record.title}</div>
        <div className="text-[11px] text-slate-700">
          รหัสศูนย์ต้นทุน {agency.costCenterCode || '-'} · วันที่ตรวจนับ{' '}
          {formatThaiDateLong(record.countDate)} · สถานะ{' '}
          {STATUS_LABELS[record.status]}
        </div>
        <div className="text-[11px] text-slate-600">
          ตรวจนับแล้ว {summary.countedCount}/{summary.totalItems} รายการ · ตรงบัญชี{' '}
          {summary.matchedCount} · ขาดบัญชี {summary.shortCount} · เกินบัญชี{' '}
          {summary.overCount}
        </div>
      </div>

      <table className="print-table mt-4 w-full border-collapse border border-slate-800 text-[10px]">
        <thead>
          <tr className="bg-slate-50">
            <th className="border border-slate-800 px-1.5 py-1.5 text-center w-8">
              ลำดับ
            </th>
            <th className="border border-slate-800 px-1.5 py-1.5 text-center w-14">
              รหัส
            </th>
            <th className="border border-slate-800 px-2 py-1.5 text-center">
              รายการวัสดุ
            </th>
            <th className="border border-slate-800 px-1.5 py-1.5 text-center w-12">
              หน่วยนับ
            </th>
            <th className="border border-slate-800 px-1.5 py-1.5 text-center w-16">
              ราคา/หน่วย
            </th>
            <th className="border border-slate-800 px-1.5 py-1.5 text-center w-14">
              ยอดบัญชี
            </th>
            <th className="border border-slate-800 px-1.5 py-1.5 text-center w-14">
              นับจริง
            </th>
            <th className="border border-slate-800 px-1.5 py-1.5 text-center w-14">
              ผลต่าง (จน.)
            </th>
            <th className="border border-slate-800 px-1.5 py-1.5 text-center w-20">
              ผลต่าง (บาท)
            </th>
            <th className="border border-slate-800 px-1.5 py-1.5 text-center w-16">
              สภาพพัสดุ
            </th>
            <th className="border border-slate-800 px-1.5 py-1.5 text-center w-28">
              หมายเหตุ
            </th>
          </tr>
        </thead>
        <tbody>
          {record.items.map((item, idx) => {
            const isCounted =
              item.actualQty !== null && item.actualQty !== undefined;
            const varianceQty = isCounted
              ? roundCurrency((item.actualQty as number) - item.bookQty)
              : null;
            const varianceVal =
              varianceQty !== null
                ? roundCurrency(varianceQty * item.unitPrice)
                : null;
            const isShort = varianceQty !== null && varianceQty < -0.0001;
            const isOver = varianceQty !== null && varianceQty > 0.0001;

            return (
              <tr key={item.materialId}>
                <td className="border border-slate-800 px-1.5 py-1 text-center font-mono-tabular">
                  {idx + 1}
                </td>
                <td className="border border-slate-800 px-1.5 py-1 text-center font-mono-tabular">
                  {item.materialCode}
                </td>
                <td className="border border-slate-800 px-2 py-1">
                  {item.materialName}
                </td>
                <td className="border border-slate-800 px-1.5 py-1 text-center">
                  {item.unit}
                </td>
                <td className="border border-slate-800 px-1.5 py-1 text-right font-mono-tabular">
                  {formatCurrency(item.unitPrice)}
                </td>
                <td className="border border-slate-800 px-1.5 py-1 text-right font-mono-tabular">
                  {formatNumber(item.bookQty)}
                </td>
                <td className="border border-slate-800 px-1.5 py-1 text-right font-mono-tabular">
                  {isCounted ? formatNumber(item.actualQty as number) : '-'}
                </td>
                <td className="border border-slate-800 px-1.5 py-1 text-right font-mono-tabular">
                  {varianceQty === null
                    ? '-'
                    : varianceQty === 0
                    ? '0'
                    : `${isOver ? '+' : ''}${formatNumber(varianceQty)}`}
                </td>
                <td className="border border-slate-800 px-1.5 py-1 text-right font-mono-tabular">
                  {varianceVal === null
                    ? '-'
                    : varianceVal === 0
                    ? '0.00'
                    : `${isOver ? '+' : ''}${formatCurrency(varianceVal)}`}
                </td>
                <td className="border border-slate-800 px-1.5 py-1 text-center">
                  {CONDITION_LABELS[item.condition]}
                </td>
                <td className="border border-slate-800 px-1.5 py-1">
                  {item.remark ||
                    (isShort
                      ? 'ขาดบัญชี'
                      : isOver
                      ? 'เกินบัญชี'
                      : '')}
                </td>
              </tr>
            );
          })}
          <tr className="bg-slate-50 font-semibold">
            <td
              colSpan={5}
              className="border border-slate-800 px-2 py-1.5 text-right"
            >
              มูลค่ารวม (ทางบัญชี / นับจริง / ผลต่างสุทธิ)
            </td>
            <td className="border border-slate-800 px-1.5 py-1.5 text-right font-mono-tabular">
              {formatCurrency(summary.totalBookValue)}
            </td>
            <td className="border border-slate-800 px-1.5 py-1.5 text-right font-mono-tabular">
              {formatCurrency(summary.totalActualValue)}
            </td>
            <td className="border border-slate-800 px-1.5 py-1.5 text-center">
              -
            </td>
            <td className="border border-slate-800 px-1.5 py-1.5 text-right font-mono-tabular">
              {summary.totalVarianceValue > 0 ? '+' : ''}
              {formatCurrency(summary.totalVarianceValue)}
            </td>
            <td
              colSpan={2}
              className="border border-slate-800 px-1.5 py-1.5 text-center"
            >
              {record.status === 'adjusted' ? 'ปรับยอดบัญชีแล้ว' : 'ยังไม่ปรับยอด'}
            </td>
          </tr>
        </tbody>
      </table>

      {record.note && (
        <div className="mt-3 text-[11px] text-slate-700">
          <span className="font-semibold">หมายเหตุเพิ่มเติม:</span> {record.note}
        </div>
      )}

      {/* Committee Signatures */}
      <div className="mt-8 grid grid-cols-3 gap-6 text-center text-[11px]">
        <div className="space-y-1">
          <div>ลงชื่อ........................................</div>
          <div>
            ({' '}
            {record.committeeChairName ||
              agency.committeeChairName ||
              '........................................'}{' '}
            )
          </div>
          <div className="text-slate-700">
            {record.committeeChairTitle ||
              agency.committeeChairTitle ||
              'ประธานกรรมการตรวจนับพัสดุ'}
          </div>
        </div>
        <div className="space-y-1">
          <div>ลงชื่อ........................................</div>
          <div>
            ({' '}
            {record.committeeMember1Name ||
              agency.committeeMember1Name ||
              '........................................'}{' '}
            )
          </div>
          <div className="text-slate-700">
            {record.committeeMember1Title ||
              agency.committeeMember1Title ||
              'กรรมการตรวจนับพัสดุ'}
          </div>
        </div>
        <div className="space-y-1">
          <div>ลงชื่อ........................................</div>
          <div>
            ({' '}
            {record.committeeMember2Name ||
              agency.committeeMember2Name ||
              '........................................'}{' '}
            )
          </div>
          <div className="text-slate-700">
            {record.committeeMember2Title ||
              agency.committeeMember2Title ||
              'กรรมการตรวจนับพัสดุ'}
          </div>
        </div>
      </div>

      <div className="mt-8 flex justify-center text-center text-[11px]">
        <div className="space-y-1 w-72">
          <div>ทราบผลการตรวจนับ</div>
          <div className="pt-4">ลงชื่อ........................................</div>
          <div>
            ({' '}
            {agency.approverName || '........................................'} )
          </div>
          <div className="text-slate-700">
            {agency.approverTitle || 'หัวหน้าหน่วยงาน'}
          </div>
        </div>
      </div>
    </div>
  );
};

interface PhysicalInventoryCountViewProps {
  agency: AgencyProfile;
  rows: ComputedMaterialRow[];
  categories: string[];
  records: PhysicalInventoryCount[];
  selectedRecordId: string;
  onSelectRecord: (id: string) => void;
  onCreateRecord: () => void;
  onUpdateRecord: (next: PhysicalInventoryCount) => void;
  onDeleteRecord: (record: PhysicalInventoryCount) => void;
  onRefreshBookQty: (recordId: string) => void;
  onAdjustInventory: (record: PhysicalInventoryCount) => void;
  onPrintReport: () => void;
}

type VarianceFilter = 'all' | 'uncounted' | 'matched' | 'short' | 'over';

export const PhysicalInventoryCountView: React.FC<
  PhysicalInventoryCountViewProps
> = ({
  agency,
  categories,
  records,
  selectedRecordId,
  onSelectRecord,
  onCreateRecord,
  onUpdateRecord,
  onDeleteRecord,
  onRefreshBookQty,
  onAdjustInventory,
  onPrintReport,
}) => {
  const activeRecord = useMemo(
    () => records.find((r) => r.id === selectedRecordId) || records[0] || null,
    [records, selectedRecordId]
  );

  const [metaExpanded, setMetaExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [varianceFilter, setVarianceFilter] = useState<VarianceFilter>('all');

  const [confirmRefreshOpen, setConfirmRefreshOpen] = useState(false);
  const [confirmAdjustOpen, setConfirmAdjustOpen] = useState(false);
  const [confirmFillMatchOpen, setConfirmFillMatchOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 3200);
  };

  const summary = useMemo(
    () =>
      activeRecord
        ? computeSummary(activeRecord.items)
        : computeSummary([]),
    [activeRecord]
  );

  const isLocked = activeRecord?.status === 'adjusted';

  const allCategories = useMemo(() => {
    const set = new Set<string>(categories);
    if (activeRecord) {
      for (const item of activeRecord.items) {
        if (item.category) set.add(item.category);
      }
    }
    return Array.from(set);
  }, [categories, activeRecord]);

  const filteredItems = useMemo(() => {
    if (!activeRecord) return [];
    const q = searchQuery.trim().toLowerCase();

    return activeRecord.items.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) {
        return false;
      }

      if (q) {
        const hay =
          `${item.materialCode} ${item.materialName} ${item.remark}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      const isCounted = item.actualQty !== null && item.actualQty !== undefined;
      const variance = isCounted
        ? roundCurrency((item.actualQty as number) - item.bookQty)
        : null;

      if (varianceFilter === 'uncounted') return !isCounted;
      if (varianceFilter === 'matched')
        return isCounted && Math.abs(variance as number) < 0.0001;
      if (varianceFilter === 'short')
        return isCounted && (variance as number) < -0.0001;
      if (varianceFilter === 'over')
        return isCounted && (variance as number) > 0.0001;

      return true;
    });
  }, [activeRecord, searchQuery, categoryFilter, varianceFilter]);

  const updateItemField = (
    materialId: string,
    patch: Partial<PhysicalCountItem>
  ) => {
    if (!activeRecord || isLocked) return;
    const nextItems = activeRecord.items.map((item) =>
      item.materialId === materialId ? { ...item, ...patch } : item
    );
    onUpdateRecord({
      ...activeRecord,
      items: nextItems,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleBulkFillMatched = () => {
    if (!activeRecord || isLocked) return;
    let filled = 0;
    const nextItems = activeRecord.items.map((item) => {
      if (item.actualQty === null || item.actualQty === undefined) {
        filled += 1;
        return { ...item, actualQty: item.bookQty };
      }
      return item;
    });
    onUpdateRecord({
      ...activeRecord,
      items: nextItems,
      updatedAt: new Date().toISOString(),
    });
    setConfirmFillMatchOpen(false);
    showToast(`กรอกยอดตรงกับบัญชีแล้ว ${filled} รายการ`);
  };

  if (!activeRecord) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-12 text-center">
        <ClipboardCheck className="mx-auto h-10 w-10 text-slate-300" />
        <h2 className="mt-3 text-base font-semibold text-slate-900">
          ยังไม่มีรอบตรวจนับพัสดุประจำปี
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          สร้างรอบตรวจนับใหม่เพื่อดึงยอดคงเหลือทางบัญชีมาเปรียบเทียบกับผลการตรวจนับจริง
        </p>
        <button
          type="button"
          onClick={onCreateRecord}
          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
        >
          <Plus className="h-4 w-4" />
          สร้างรอบตรวจนับใหม่
        </button>
      </div>
    );
  }

  const adjustDetails = summary.varianceItems.slice(0, 6).map((v) => {
    const sign = v.varianceQty > 0 ? '+' : '';
    return `${v.item.materialCode} ${v.item.materialName}: บัญชี ${formatNumber(
      v.item.bookQty
    )} → นับจริง ${formatNumber(v.item.actualQty as number)} (${sign}${formatNumber(
      v.varianceQty
    )} ${v.item.unit})`;
  });
  if (summary.varianceItems.length > 6) {
    adjustDetails.push(`และอีก ${summary.varianceItems.length - 6} รายการ`);
  }

  return (
    <div className="space-y-4">
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 shadow-lg">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Session Selector & Action Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 min-w-0 flex-1">
            <select
              value={activeRecord.id}
              onChange={(e) => onSelectRecord(e.target.value)}
              className="w-full sm:w-80 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-teal-600 focus:outline-none"
              aria-label="เลือกรอบตรวจนับพัสดุ"
            >
              {records.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.docNo} — {r.title}
                </option>
              ))}
            </select>

            <div className="text-xs text-slate-500 min-w-0 truncate">
              <span
                className={
                  activeRecord.status === 'adjusted'
                    ? 'font-medium text-emerald-700'
                    : activeRecord.status === 'completed'
                    ? 'font-medium text-teal-700'
                    : 'font-medium text-amber-700'
                }
              >
                {STATUS_LABELS[activeRecord.status]}
              </span>
              <span className="mx-1.5 text-slate-300">·</span>
              <span>วันที่ {formatThaiDateDisplay(activeRecord.countDate)}</span>
              <span className="mx-1.5 text-slate-300">·</span>
              <span>ปีงบฯ {activeRecord.fiscalYearBE}</span>
              {activeRecord.adjustedAt && (
                <>
                  <span className="mx-1.5 text-slate-300">·</span>
                  <span>
                    ปรับยอดเมื่อ{' '}
                    {formatThaiDateDisplay(
                      activeRecord.adjustedAt.slice(0, 10)
                    )}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onCreateRecord}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 text-teal-700" />
              สร้างรอบใหม่
            </button>

            <button
              type="button"
              disabled={isLocked}
              onClick={() => setConfirmRefreshOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              title="ดึงยอดคงเหลือล่าสุดจากบัญชีวัสดุประจำปี"
            >
              <RefreshCw className="h-3.5 w-3.5 text-slate-600" />
              ดึงยอดบัญชีล่าสุด
            </button>

            <button
              type="button"
              onClick={() => exportPhysicalCountToExcel(activeRecord, agency)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <FileDown className="h-3.5 w-3.5 text-emerald-700" />
              ส่งออก Excel
            </button>

            <button
              type="button"
              onClick={onPrintReport}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5 text-slate-700" />
              พิมพ์ / PDF
            </button>

            <button
              type="button"
              onClick={() => onDeleteRecord(activeRecord)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap"
              title="ลบใบตรวจนับรอบนี้"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {isLocked && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
            <span>
              รอบตรวจนับนี้ได้ปรับยอดบัญชีวัสดุให้ตรงกับผลการตรวจนับจริงแล้ว จึงล็อคข้อมูลไว้เป็นหลักฐานตรวจสอบ (สามารถสร้างรอบใหม่ได้ตลอดเวลา)
            </span>
          </div>
        )}

        {/* Expandable Document Info & Committee Panel */}
        <div className="mt-3 border-t border-slate-100 pt-2.5">
          <button
            type="button"
            onClick={() => setMetaExpanded((v) => !v)}
            className="flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            {metaExpanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
            <span>
              รายละเอียดเอกสารและคณะกรรมการตรวจนับพัสดุ
            </span>
          </button>

          {metaExpanded && (
            <div className="mt-3 grid grid-cols-1 gap-4 pt-2 md:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  เลขที่เอกสาร
                </label>
                <input
                  type="text"
                  disabled={isLocked}
                  value={activeRecord.docNo}
                  onChange={(e) =>
                    onUpdateRecord({
                      ...activeRecord,
                      docNo: e.target.value,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 disabled:bg-slate-50"
                />
              </div>

              <div className="lg:col-span-2">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  ชื่อรอบการตรวจนับ
                </label>
                <input
                  type="text"
                  disabled={isLocked}
                  value={activeRecord.title}
                  onChange={(e) =>
                    onUpdateRecord({
                      ...activeRecord,
                      title: e.target.value,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 disabled:bg-slate-50"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  วันที่ตรวจนับ
                </label>
                <input
                  type="date"
                  disabled={isLocked}
                  value={activeRecord.countDate}
                  onChange={(e) =>
                    onUpdateRecord({
                      ...activeRecord,
                      countDate: e.target.value,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 disabled:bg-slate-50"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  ปีงบประมาณ (พ.ศ.)
                </label>
                <input
                  type="number"
                  disabled={isLocked}
                  value={activeRecord.fiscalYearBE}
                  onChange={(e) =>
                    onUpdateRecord({
                      ...activeRecord,
                      fiscalYearBE:
                        Number(e.target.value) || agency.fiscalYearBE,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-mono-tabular text-slate-900 disabled:bg-slate-50"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  สถานะการตรวจนับ
                </label>
                <select
                  disabled={isLocked}
                  value={activeRecord.status}
                  onChange={(e) =>
                    onUpdateRecord({
                      ...activeRecord,
                      status: e.target.value as PhysicalInventoryCount['status'],
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 disabled:bg-slate-50"
                >
                  <option value="draft">กำลังตรวจนับ (ร่าง)</option>
                  <option value="completed">ตรวจนับเสร็จสิ้น</option>
                  {activeRecord.status === 'adjusted' && (
                    <option value="adjusted">ปรับยอดบัญชีแล้ว</option>
                  )}
                </select>
              </div>

              <div className="lg:col-span-2">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  หมายเหตุ / สรุปผลการตรวจนับ
                </label>
                <input
                  type="text"
                  disabled={isLocked}
                  value={activeRecord.note}
                  onChange={(e) =>
                    onUpdateRecord({
                      ...activeRecord,
                      note: e.target.value,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  placeholder="เช่น คณะกรรมการดำเนินการตรวจนับพัสดุประจำปีครบถ้วนตามคำสั่ง..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 disabled:bg-slate-50"
                />
              </div>

              <div className="md:col-span-2 lg:col-span-4 grid grid-cols-1 gap-3 md:grid-cols-3 pt-2 border-t border-slate-100">
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold text-slate-700">
                    ประธานกรรมการตรวจนับ
                  </div>
                  <input
                    type="text"
                    disabled={isLocked}
                    value={activeRecord.committeeChairName}
                    onChange={(e) =>
                      onUpdateRecord({
                        ...activeRecord,
                        committeeChairName: e.target.value,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    placeholder="ชื่อ-สกุล ประธานกรรมการ"
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 disabled:bg-slate-50"
                  />
                  <input
                    type="text"
                    disabled={isLocked}
                    value={activeRecord.committeeChairTitle}
                    onChange={(e) =>
                      onUpdateRecord({
                        ...activeRecord,
                        committeeChairTitle: e.target.value,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    placeholder="ตำแหน่ง"
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 disabled:bg-slate-50"
                  />
                </div>

                <div className="space-y-2">
                  <div className="text-[11px] font-semibold text-slate-700">
                    กรรมการตรวจนับ (คนที่ 1)
                  </div>
                  <input
                    type="text"
                    disabled={isLocked}
                    value={activeRecord.committeeMember1Name}
                    onChange={(e) =>
                      onUpdateRecord({
                        ...activeRecord,
                        committeeMember1Name: e.target.value,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    placeholder="ชื่อ-สกุล กรรมการ"
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 disabled:bg-slate-50"
                  />
                  <input
                    type="text"
                    disabled={isLocked}
                    value={activeRecord.committeeMember1Title}
                    onChange={(e) =>
                      onUpdateRecord({
                        ...activeRecord,
                        committeeMember1Title: e.target.value,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    placeholder="ตำแหน่ง"
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 disabled:bg-slate-50"
                  />
                </div>

                <div className="space-y-2">
                  <div className="text-[11px] font-semibold text-slate-700">
                    กรรมการตรวจนับ (คนที่ 2)
                  </div>
                  <input
                    type="text"
                    disabled={isLocked}
                    value={activeRecord.committeeMember2Name}
                    onChange={(e) =>
                      onUpdateRecord({
                        ...activeRecord,
                        committeeMember2Name: e.target.value,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    placeholder="ชื่อ-สกุล กรรมการ"
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 disabled:bg-slate-50"
                  />
                  <input
                    type="text"
                    disabled={isLocked}
                    value={activeRecord.committeeMember2Title}
                    onChange={(e) =>
                      onUpdateRecord({
                        ...activeRecord,
                        committeeMember2Title: e.target.value,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    placeholder="ตำแหน่ง"
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 disabled:bg-slate-50"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              ความคืบหน้าการตรวจนับ
            </span>
            <span className="font-mono-tabular text-xs font-semibold text-teal-700">
              {summary.progressPct}%
            </span>
          </div>
          <div className="mt-1.5 font-mono-tabular text-2xl font-bold text-slate-900">
            {summary.countedCount}
            <span className="text-sm font-normal text-slate-400">
              {' '}
              / {summary.totalItems}
            </span>
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-teal-600 transition-all duration-300"
              style={{ width: `${summary.progressPct}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            ตรงกับยอดบัญชี
          </div>
          <div className="mt-1.5 font-mono-tabular text-2xl font-bold text-emerald-700">
            {summary.matchedCount}
            <span className="ml-1 text-sm font-normal text-slate-400">
              รายการ
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            ยังไม่ตรวจนับ{' '}
            <span className="font-mono-tabular font-medium text-slate-700">
              {summary.uncountedCount}
            </span>{' '}
            รายการ
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            รายการพบผลต่าง
          </div>
          <div
            className={`mt-1.5 font-mono-tabular text-2xl font-bold ${
              summary.shortCount + summary.overCount > 0
                ? 'text-amber-600'
                : 'text-slate-900'
            }`}
          >
            {summary.shortCount + summary.overCount}
            <span className="ml-1 text-sm font-normal text-slate-400">
              รายการ
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            <span className="text-red-600 font-medium">
              ขาด {summary.shortCount}
            </span>
            <span className="mx-1.5 text-slate-300">·</span>
            <span className="text-teal-700 font-medium">
              เกิน {summary.overCount}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            มูลค่าผลต่างสุทธิ (นับจริง - บัญชี)
          </div>
          <div
            className={`mt-1.5 font-mono-tabular text-2xl font-bold ${
              summary.totalVarianceValue < -0.005
                ? 'text-red-600'
                : summary.totalVarianceValue > 0.005
                ? 'text-teal-700'
                : 'text-slate-900'
            }`}
          >
            {summary.totalVarianceValue > 0 ? '+' : ''}
            {formatCurrency(summary.totalVarianceValue)}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            มูลค่าบัญชีรวม{' '}
            <span className="font-mono-tabular font-medium text-slate-700">
              {formatCurrency(summary.totalBookValue)}
            </span>{' '}
            บาท
          </div>
        </div>
      </div>

      {/* Filter & Bulk Action Bar + Comparison Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 p-4 space-y-3">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center flex-1">
              <div className="relative flex-1 max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ค้นหารหัส ชื่อวัสดุ หรือหมายเหตุ..."
                  className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
                />
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-teal-600 focus:outline-none"
                aria-label="กรองตามประเภทวัสดุ"
              >
                <option value="all">ทุกประเภทวัสดุ</option>
                {allCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isLocked || summary.uncountedCount === 0}
                onClick={() => setConfirmFillMatchOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5 text-teal-700" />
                กรอกยอดตรงบัญชี ({summary.uncountedCount})
              </button>

              <button
                type="button"
                disabled={isLocked || summary.varianceItems.length === 0}
                onClick={() => setConfirmAdjustOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
              >
                <ClipboardCheck className="h-3.5 w-3.5" />
                ปรับยอดบัญชีให้ตรงกับยอดนับจริง
                {summary.varianceItems.length > 0 && !isLocked
                  ? ` (${summary.varianceItems.length})`
                  : ''}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
            {(
              [
                { id: 'all', label: `ทั้งหมด (${summary.totalItems})` },
                { id: 'uncounted', label: `ยังไม่นับ (${summary.uncountedCount})` },
                { id: 'matched', label: `ตรงบัญชี (${summary.matchedCount})` },
                { id: 'short', label: `ขาด (${summary.shortCount})` },
                { id: 'over', label: `เกิน (${summary.overCount})` },
              ] as Array<{ id: VarianceFilter; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setVarianceFilter(tab.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  varianceFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1060px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="px-3 py-2.5 text-center w-12">ลำดับ</th>
                <th className="px-3 py-2.5 min-w-[220px]">รหัส / รายการวัสดุ</th>
                <th className="px-2 py-2.5 text-center w-16">หน่วย</th>
                <th className="px-3 py-2.5 text-right w-24">ราคา/หน่วย</th>
                <th className="px-3 py-2.5 text-right w-24">ยอดบัญชี</th>
                <th className="px-3 py-2.5 text-center w-36">ยอดตรวจนับจริง</th>
                <th className="px-3 py-2.5 text-right w-32">ผลต่าง (จำนวน / บาท)</th>
                <th className="px-2 py-2.5 w-32">สภาพพัสดุ</th>
                <th className="px-3 py-2.5 min-w-[180px]">หมายเหตุ / สาเหตุ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="px-4 py-10 text-center text-sm text-slate-400"
                  >
                    ไม่พบรายการวัสดุที่ตรงกับเงื่อนไขการกรอง
                  </td>
                </tr>
              ) : (
                filteredItems.map((item, idx) => {
                  const isCounted =
                    item.actualQty !== null && item.actualQty !== undefined;
                  const varianceQty = isCounted
                    ? roundCurrency((item.actualQty as number) - item.bookQty)
                    : null;
                  const varianceVal =
                    varianceQty !== null
                      ? roundCurrency(varianceQty * item.unitPrice)
                      : null;
                  const isShort = varianceQty !== null && varianceQty < -0.0001;
                  const isOver = varianceQty !== null && varianceQty > 0.0001;

                  return (
                    <tr
                      key={item.materialId}
                      className={
                        isShort
                          ? 'bg-red-50/40 hover:bg-red-50/70'
                          : isOver
                          ? 'bg-teal-50/40 hover:bg-teal-50/70'
                          : 'hover:bg-slate-50/70'
                      }
                    >
                      <td className="px-3 py-2.5 text-center font-mono-tabular text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-slate-900">
                          {item.materialName}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          <span className="font-mono-tabular">
                            {item.materialCode}
                          </span>
                          <span className="mx-1.5 text-slate-300">·</span>
                          <span>{item.category}</span>
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-center text-slate-600">
                        {item.unit}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-tabular text-slate-700">
                        {formatCurrency(item.unitPrice)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-tabular font-semibold text-slate-900">
                        {formatNumber(item.bookQty)}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-center gap-1">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            disabled={isLocked}
                            value={isCounted ? String(item.actualQty) : ''}
                            placeholder="ยังไม่นับ"
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw === '') {
                                updateItemField(item.materialId, {
                                  actualQty: null,
                                });
                              } else {
                                const parsed = Number(raw);
                                if (!Number.isNaN(parsed) && parsed >= 0) {
                                  updateItemField(item.materialId, {
                                    actualQty: parsed,
                                  });
                                }
                              }
                            }}
                            className="w-20 rounded-md border border-slate-200 bg-white px-2 py-1 text-right font-mono-tabular text-xs text-slate-900 focus:border-teal-600 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
                            aria-label={`ยอดตรวจนับจริง ${item.materialName}`}
                          />
                          {!isLocked && (
                            <button
                              type="button"
                              onClick={() =>
                                updateItemField(item.materialId, {
                                  actualQty: item.bookQty,
                                })
                              }
                              className="rounded-md border border-slate-200 bg-white px-1.5 py-1 text-[10px] font-medium text-teal-700 hover:bg-teal-50 hover:border-teal-200 whitespace-nowrap"
                              title="กำหนดยอดนับจริงให้ตรงกับยอดบัญชี"
                            >
                              ตรง
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {!isCounted ? (
                          <span className="text-[11px] text-slate-400">
                            ยังไม่นับ
                          </span>
                        ) : isShort ? (
                          <div>
                            <div className="font-mono-tabular font-semibold text-red-600">
                              ขาด {formatNumber(varianceQty as number)}
                            </div>
                            <div className="font-mono-tabular text-[11px] text-red-500">
                              {formatCurrency(varianceVal as number)} บาท
                            </div>
                          </div>
                        ) : isOver ? (
                          <div>
                            <div className="font-mono-tabular font-semibold text-teal-700">
                              เกิน +{formatNumber(varianceQty as number)}
                            </div>
                            <div className="font-mono-tabular text-[11px] text-teal-600">
                              +{formatCurrency(varianceVal as number)} บาท
                            </div>
                          </div>
                        ) : (
                          <div>
                            <div className="font-medium text-emerald-700">
                              ตรงบัญชี
                            </div>
                            <div className="font-mono-tabular text-[11px] text-slate-400">
                              0.00 บาท
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-2.5">
                        <select
                          disabled={isLocked}
                          value={item.condition}
                          onChange={(e) =>
                            updateItemField(item.materialId, {
                              condition: e.target
                                .value as PhysicalCountCondition,
                            })
                          }
                          className={`w-full rounded-md border px-2 py-1 text-[11px] focus:border-teal-600 focus:outline-none disabled:bg-slate-50 ${
                            item.condition === 'good'
                              ? 'border-slate-200 bg-white text-slate-700'
                              : 'border-amber-300 bg-amber-50 text-amber-800 font-medium'
                          }`}
                          aria-label={`สภาพพัสดุ ${item.materialName}`}
                        >
                          {CONDITION_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          type="text"
                          disabled={isLocked}
                          value={item.remark}
                          placeholder="ระบุสาเหตุ / จุดจัดเก็บ..."
                          onChange={(e) =>
                            updateItemField(item.materialId, {
                              remark: e.target.value,
                            })
                          }
                          className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-700 placeholder:text-slate-300 focus:border-teal-600 focus:outline-none disabled:bg-slate-50"
                          aria-label={`หมายเหตุ ${item.materialName}`}
                        />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            <tfoot className="border-t-2 border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900">
              <tr>
                <td colSpan={4} className="px-3 py-2.5 text-right">
                  สรุปมูลค่ารวมทุกรายการในรอบนี้
                </td>
                <td className="px-3 py-2.5 text-right font-mono-tabular">
                  {formatCurrency(summary.totalBookValue)}
                </td>
                <td className="px-3 py-2.5 text-right font-mono-tabular text-teal-800">
                  {formatCurrency(summary.totalActualValue)}
                  <span className="ml-1 text-[10px] font-normal text-slate-500">
                    (นับแล้ว)
                  </span>
                </td>
                <td
                  className={`px-3 py-2.5 text-right font-mono-tabular ${
                    summary.totalVarianceValue < -0.005
                      ? 'text-red-600'
                      : summary.totalVarianceValue > 0.005
                      ? 'text-teal-700'
                      : 'text-slate-700'
                  }`}
                >
                  {summary.totalVarianceValue > 0 ? '+' : ''}
                  {formatCurrency(summary.totalVarianceValue)}
                </td>
                <td colSpan={2} className="px-3 py-2.5 text-right text-[11px] font-normal text-slate-500">
                  หน่วย: บาท
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Confirm Refresh Book Quantities */}
      <ConfirmModal
        open={confirmRefreshOpen}
        title="ดึงยอดคงเหลือล่าสุดจากบัญชี?"
        description="ระบบจะอัปเดตยอดคงเหลือทางบัญชี (Book Qty) และราคาต่อหน่วยของทุกรายการตามข้อมูลล่าสุดในบัญชีวัสดุ พร้อมเพิ่มรายการวัสดุใหม่ที่ยังไม่อยู่ในรอบตรวจนับนี้ โดยยังคงยอดตรวจนับจริงเดิมไว้"
        confirmLabel="ดึงยอดล่าสุด"
        cancelLabel="ยกเลิก"
        tone="primary"
        onConfirm={() => {
          onRefreshBookQty(activeRecord.id);
          setConfirmRefreshOpen(false);
          showToast('อัปเดตยอดคงเหลือทางบัญชีล่าสุดแล้ว');
        }}
        onCancel={() => setConfirmRefreshOpen(false)}
      />

      {/* Confirm Bulk Fill Matched */}
      <ConfirmModal
        open={confirmFillMatchOpen}
        title="กรอกยอดตรงบัญชีสำหรับรายการที่ยังไม่นับ?"
        description={`ระบบจะกำหนดยอดตรวจนับจริงให้เท่ากับยอดคงเหลือทางบัญชีเฉพาะ ${summary.uncountedCount} รายการที่ยังไม่ได้กรอกผลตรวจนับ (รายการที่กรอกแล้วจะไม่ถูกแก้ไข)`}
        confirmLabel="กรอกยอดตรงบัญชี"
        cancelLabel="ยกเลิก"
        tone="primary"
        onConfirm={handleBulkFillMatched}
        onCancel={() => setConfirmFillMatchOpen(false)}
      />

      {/* Confirm Adjust Accounting Stock */}
      <ConfirmModal
        open={confirmAdjustOpen}
        title="ยืนยันการปรับยอดบัญชีให้ตรงกับยอดนับจริง?"
        description={`พบผลต่าง ${summary.varianceItems.length} รายการ (ขาด ${summary.shortCount} · เกิน ${summary.overCount}) เมื่อยืนยันแล้ว ระบบจะปรับยอดวัสดุในบัญชีวัสดุประจำปี บันทึกประวัติเคลื่อนไหว (Stock Movement) อ้างอิงเลขที่ ${activeRecord.docNo} และล็อครอบตรวจนับนี้ไว้เป็นหลักฐาน`}
        details={adjustDetails}
        confirmLabel="ยืนยันปรับยอดบัญชี"
        cancelLabel="ยกเลิก"
        tone="warning"
        onConfirm={() => {
          onAdjustInventory(activeRecord);
          setConfirmAdjustOpen(false);
          showToast('ปรับยอดบัญชีวัสดุและบันทึกประวัติเรียบร้อยแล้ว');
        }}
        onCancel={() => setConfirmAdjustOpen(false)}
      />
    </div>
  );
};
