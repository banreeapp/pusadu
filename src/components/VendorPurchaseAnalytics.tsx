import React, { useMemo, useState } from 'react';
import {
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  FileDown,
  Pencil,
  Plus,
  Search,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AgencyProfile, StockMovement, Vendor } from '../types/inventory';
import {
  formatCurrency,
  formatNumber,
  roundCurrency,
} from '../utils/calculations';
import { exportVendorSummaryToExcel } from '../utils/exportExcel';
import { ConfirmModal } from './ConfirmModal';

interface VendorPurchaseAnalyticsProps {
  agency: AgencyProfile;
  movements: StockMovement[];
  vendors: Vendor[];
  onAddVendor: (
    vendor: Omit<Vendor, 'id' | 'createdAt' | 'updatedAt'>
  ) => Vendor;
  onUpdateVendor: (vendor: Vendor) => void;
  onDeleteVendor: (vendorId: string) => void;
}

interface AggregatedVendorRow {
  key: string;
  vendorId?: string;
  vendorName: string;
  taxId?: string;
  phone?: string;
  contactPerson?: string;
  orderCount: number;
  totalQty: number;
  totalAmount: number;
  sharePct: number;
  lastDate: string;
  movements: StockMovement[];
}

const CHART_COLORS = [
  '#0f766e',
  '#0d9488',
  '#14b8a6',
  '#0369a1',
  '#475569',
  '#64748b',
];

function isInFiscalYear(isoDate: string, fiscalYearBE: number): boolean {
  if (!isoDate || isoDate.length < 10) return false;
  const ceStart = fiscalYearBE - 543 - 1;
  const ceEnd = fiscalYearBE - 543;
  const start = `${ceStart}-10-01`;
  const end = `${ceEnd}-09-30`;
  return isoDate >= start && isoDate <= end;
}

export const VendorPurchaseAnalytics: React.FC<
  VendorPurchaseAnalyticsProps
> = ({
  agency,
  movements,
  vendors,
  onAddVendor,
  onUpdateVendor,
  onDeleteVendor,
}) => {
  const [scope, setScope] = useState<'all' | 'fiscal'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedVendorKey, setExpandedVendorKey] = useState<string | null>(
    null
  );
  const [managerOpen, setManagerOpen] = useState(false);

  // Manager modal form state
  const [editingVendor, setEditingVendor] = useState<Vendor | null>(null);
  const [formName, setFormName] = useState('');
  const [formTaxId, setFormTaxId] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formContact, setFormContact] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formNote, setFormNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Vendor | null>(null);

  // Purchase movements filtered (exclude physical count adjustment entries)
  const purchaseMovements = useMemo(() => {
    return movements.filter((m) => {
      if (m.type !== 'purchase') return false;
      if (
        m.counterparty &&
        m.counterparty.includes('ปรับยอดจากการตรวจนับพัสดุประจำปี')
      ) {
        return false;
      }
      if (scope === 'fiscal') {
        return isInFiscalYear(m.date, agency.fiscalYearBE);
      }
      return true;
    });
  }, [movements, scope, agency.fiscalYearBE]);

  const { rows, totalPurchaseAmount, totalOrders } = useMemo(() => {
    const vendorById = new Map(vendors.map((v) => [v.id, v]));
    const vendorByName = new Map(
      vendors.map((v) => [v.name.trim().toLowerCase(), v])
    );

    const map = new Map<string, AggregatedVendorRow>();
    let grandTotal = 0;

    for (const m of purchaseMovements) {
      const rawName = (
        m.vendorName ||
        m.counterparty ||
        'ไม่ระบุผู้จัดจำหน่าย'
      ).trim();
      const matchedVendor =
        (m.vendorId ? vendorById.get(m.vendorId) : undefined) ||
        vendorByName.get(rawName.toLowerCase());
      const displayName = matchedVendor?.name || rawName;
      const key = matchedVendor?.id || `name:${displayName.toLowerCase()}`;

      const existing = map.get(key);
      if (existing) {
        existing.orderCount += 1;
        existing.totalQty = roundCurrency(existing.totalQty + m.qty);
        existing.totalAmount = roundCurrency(
          existing.totalAmount + m.totalAmount
        );
        if (m.date > existing.lastDate) existing.lastDate = m.date;
        existing.movements.push(m);
      } else {
        map.set(key, {
          key,
          vendorId: matchedVendor?.id,
          vendorName: displayName,
          taxId: matchedVendor?.taxId,
          phone: matchedVendor?.phone,
          contactPerson: matchedVendor?.contactPerson,
          orderCount: 1,
          totalQty: m.qty,
          totalAmount: m.totalAmount,
          sharePct: 0,
          lastDate: m.date,
          movements: [m],
        });
      }
      grandTotal = roundCurrency(grandTotal + m.totalAmount);
    }

    const sorted = Array.from(map.values())
      .map((row) => ({
        ...row,
        sharePct:
          grandTotal > 0
            ? Math.round((row.totalAmount / grandTotal) * 1000) / 10
            : 0,
        movements: [...row.movements].sort((a, b) =>
          b.date.localeCompare(a.date)
        ),
      }))
      .sort((a, b) => b.totalAmount - a.totalAmount);

    return {
      rows: sorted,
      totalPurchaseAmount: grandTotal,
      totalOrders: purchaseMovements.length,
    };
  }, [purchaseMovements, vendors]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.vendorName.toLowerCase().includes(q) ||
        (r.taxId || '').toLowerCase().includes(q) ||
        (r.phone || '').toLowerCase().includes(q)
    );
  }, [rows, searchQuery]);

  const chartData = useMemo(
    () =>
      rows.slice(0, 6).map((r) => ({
        name:
          r.vendorName.length > 22
            ? `${r.vendorName.slice(0, 22)}…`
            : r.vendorName,
        fullName: r.vendorName,
        amount: r.totalAmount,
        orders: r.orderCount,
        sharePct: r.sharePct,
      })),
    [rows]
  );

  const resetForm = () => {
    setEditingVendor(null);
    setFormName('');
    setFormTaxId('');
    setFormPhone('');
    setFormContact('');
    setFormAddress('');
    setFormNote('');
    setFormError(null);
  };

  const startEditVendor = (v: Vendor) => {
    setEditingVendor(v);
    setFormName(v.name);
    setFormTaxId(v.taxId || '');
    setFormPhone(v.phone || '');
    setFormContact(v.contactPerson || '');
    setFormAddress(v.address || '');
    setFormNote(v.note || '');
    setFormError(null);
  };

  const handleSaveVendorForm = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = formName.trim();
    if (!trimmed) {
      setFormError('กรุณาระบุชื่อผู้จัดจำหน่าย / ร้านค้า');
      return;
    }

    const dup = vendors.find(
      (v) =>
        v.name.trim().toLowerCase() === trimmed.toLowerCase() &&
        v.id !== editingVendor?.id
    );
    if (dup) {
      setFormError('มีชื่อผู้จัดจำหน่ายนี้อยู่ในระบบแล้ว');
      return;
    }

    if (editingVendor) {
      onUpdateVendor({
        ...editingVendor,
        name: trimmed,
        taxId: formTaxId.trim() || undefined,
        phone: formPhone.trim() || undefined,
        contactPerson: formContact.trim() || undefined,
        address: formAddress.trim() || undefined,
        note: formNote.trim() || undefined,
        updatedAt: new Date().toISOString(),
      });
    } else {
      onAddVendor({
        name: trimmed,
        taxId: formTaxId.trim() || undefined,
        phone: formPhone.trim() || undefined,
        contactPerson: formContact.trim() || undefined,
        address: formAddress.trim() || undefined,
        note: formNote.trim() || undefined,
      });
    }
    resetForm();
  };

  const scopeLabel =
    scope === 'fiscal'
      ? `ปีงบประมาณ พ.ศ. ${agency.fiscalYearBE} (ต.ค. ${agency.fiscalYearBE - 1} - ก.ย. ${agency.fiscalYearBE})`
      : 'ประวัติรับเข้าทั้งหมด';

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between border-b border-slate-100 pb-4">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Building2 className="h-4 w-4 text-teal-700" />
            วิเคราะห์ประวัติการจัดซื้อแยกตามผู้จัดจำหน่าย (Vendor / Supplier)
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            สรุปมูลค่าจัดซื้อและจำนวนครั้งที่รับเข้าวัสดุ · บันทึกผู้จัดจำหน่ายไว้ในระบบ{' '}
            <span className="font-mono-tabular font-medium text-slate-700">
              {vendors.length}
            </span>{' '}
            ราย
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center rounded-lg bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                scope === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ทั้งหมด
            </button>
            <button
              type="button"
              onClick={() => setScope('fiscal')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                scope === 'fiscal'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ปีงบฯ {agency.fiscalYearBE}
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              resetForm();
              setManagerOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Settings2 className="h-3.5 w-3.5 text-teal-700" />
            จัดการรายชื่อผู้จัดจำหน่าย
          </button>

          <button
            type="button"
            disabled={rows.length === 0}
            onClick={() => exportVendorSummaryToExcel(agency, rows, scopeLabel)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <FileDown className="h-3.5 w-3.5 text-emerald-700" />
            Excel
          </button>
        </div>
      </div>

      {/* Compact Summary Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-4 py-3">
          <div className="text-[11px] font-medium text-slate-500">
            มูลค่าจัดซื้อตามประวัติรับเข้า
          </div>
          <div className="mt-1 font-mono-tabular text-lg font-bold text-slate-900">
            {formatCurrency(totalPurchaseAmount)}
            <span className="ml-1 text-xs font-normal text-slate-500">บาท</span>
          </div>
        </div>
        <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-4 py-3">
          <div className="text-[11px] font-medium text-slate-500">
            จำนวนรายการรับเข้า / ผู้จัดจำหน่ายที่มีรายการ
          </div>
          <div className="mt-1 font-mono-tabular text-lg font-bold text-slate-900">
            {totalOrders}
            <span className="ml-1 text-xs font-normal text-slate-500">
              ครั้ง · {rows.length} ราย
            </span>
          </div>
        </div>
        <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-4 py-3">
          <div className="text-[11px] font-medium text-slate-500">
            ผู้จัดจำหน่ายยอดจัดซื้อสูงสุด
          </div>
          <div className="mt-1 text-sm font-semibold text-teal-800 truncate">
            {rows[0]?.vendorName || '-'}
          </div>
          {rows[0] && (
            <div className="text-[11px] text-slate-500 font-mono-tabular">
              {formatCurrency(rows[0].totalAmount)} บาท ({rows[0].sharePct}%)
            </div>
          )}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 py-8 text-center">
          <Building2 className="mx-auto h-7 w-7 text-slate-300" />
          <div className="mt-2 text-xs font-medium text-slate-700">
            ยังไม่มีประวัติการรับเข้าวัสดุในช่วงเวลานี้
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            เมื่อบันทึกรับเข้าวัสดุพร้อมเลือกผู้จัดจำหน่าย ข้อมูลจะแสดงสรุปวิเคราะห์ที่นี่ทันที
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          {/* Horizontal Bar Chart */}
          <div className="xl:col-span-5">
            <div className="text-xs font-medium text-slate-600 mb-2">
              สัดส่วนยอดจัดซื้อ 6 อันดับแรก (บาท)
            </div>
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartData}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis
                    type="number"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickFormatter={(v: number) =>
                      v >= 1000 ? `${Math.round(v / 1000)}k` : String(v)
                    }
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={130}
                    tick={{ fontSize: 11, fill: '#334155' }}
                  />
                  <Tooltip
                    formatter={(value: unknown) => [
                      `${formatCurrency(Number(value) || 0)} บาท`,
                      'ยอดจัดซื้อ',
                    ]}
                    labelFormatter={(_label, payload) =>
                      payload?.[0]?.payload?.fullName || ''
                    }
                    contentStyle={{
                      fontSize: '12px',
                      borderRadius: '8px',
                      borderColor: '#e2e8f0',
                    }}
                  />
                  <Bar dataKey="amount" radius={[0, 4, 4, 0]} maxBarSize={28}>
                    {chartData.map((entry, idx) => (
                      <Cell
                        key={`${entry.name}-${idx}`}
                        fill={CHART_COLORS[idx % CHART_COLORS.length]}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Searchable Expandable Vendor Spend Table */}
          <div className="xl:col-span-7 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="relative flex-1 max-w-xs">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ค้นหาชื่อผู้จัดจำหน่าย / เบอร์โทร..."
                  className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
                />
              </div>
              <span className="text-[11px] text-slate-400">
                คลิกแถวเพื่อดูประวัติรับเข้า
              </span>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="px-3 py-2">ผู้จัดจำหน่าย</th>
                    <th className="px-2 py-2 text-center w-16">ครั้ง</th>
                    <th className="px-3 py-2 text-right w-28">มูลค่ารวม</th>
                    <th className="px-2 py-2 text-right w-16">สัดส่วน</th>
                    <th className="px-3 py-2 text-right w-24">ล่าสุด</th>
                    <th className="px-2 py-2 w-8" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRows.map((row) => {
                    const isExpanded = expandedVendorKey === row.key;
                    return (
                      <React.Fragment key={row.key}>
                        <tr
                          onClick={() =>
                            setExpandedVendorKey(isExpanded ? null : row.key)
                          }
                          className="cursor-pointer hover:bg-slate-50/80"
                        >
                          <td className="px-3 py-2.5">
                            <div className="font-medium text-slate-900">
                              {row.vendorName}
                            </div>
                            {(row.taxId || row.phone) && (
                              <div className="text-[10px] text-slate-400 font-mono-tabular">
                                {row.taxId ? `Tax: ${row.taxId}` : ''}
                                {row.taxId && row.phone ? ' · ' : ''}
                                {row.phone || ''}
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-2.5 text-center font-mono-tabular text-slate-700">
                            {row.orderCount}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono-tabular font-semibold text-slate-900">
                            {formatCurrency(row.totalAmount)}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono-tabular text-teal-700">
                            {row.sharePct}%
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono-tabular text-slate-500">
                            {row.lastDate}
                          </td>
                          <td className="px-2 py-2.5 text-slate-400">
                            {isExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-slate-50/80">
                            <td colSpan={6} className="px-4 py-2.5">
                              <div className="text-[11px] font-medium text-slate-600 mb-1.5">
                                รายการรับเข้าจาก {row.vendorName}
                              </div>
                              <div className="space-y-1">
                                {row.movements.map((m) => (
                                  <div
                                    key={m.id}
                                    className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-700 border-b border-slate-100 pb-1 last:border-b-0 last:pb-0"
                                  >
                                    <div className="min-w-0">
                                      <span className="font-mono-tabular text-slate-500 mr-2">
                                        {m.date}
                                      </span>
                                      {m.docNo && (
                                        <span className="font-mono-tabular text-teal-700 mr-2">
                                          [{m.docNo}]
                                        </span>
                                      )}
                                      <span className="font-medium text-slate-900">
                                        {m.materialName}
                                      </span>
                                    </div>
                                    <div className="font-mono-tabular text-slate-800 shrink-0">
                                      {formatNumber(m.qty)} ×{' '}
                                      {formatCurrency(m.unitPrice)} ={' '}
                                      <span className="font-semibold">
                                        {formatCurrency(m.totalAmount)} ฿
                                      </span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Vendor Directory Management Modal */}
      {managerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  จัดการรายชื่อผู้จัดจำหน่าย (Vendor / Supplier)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  รายชื่อที่บันทึกไว้จะแสดงให้เลือกอัตโนมัติในหน้าบันทึกรับเข้าวัสดุ
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setManagerOpen(false);
                  resetForm();
                }}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="ปิด"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="overflow-y-auto p-6 space-y-5">
              {/* Add / Edit Form */}
              <form
                onSubmit={handleSaveVendorForm}
                className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold text-slate-800">
                    {editingVendor
                      ? `แก้ไขข้อมูล: ${editingVendor.name}`
                      : 'เพิ่มผู้จัดจำหน่ายใหม่'}
                  </div>
                  {editingVendor && (
                    <button
                      type="button"
                      onClick={resetForm}
                      className="text-[11px] text-slate-500 hover:text-slate-800"
                    >
                      ยกเลิกการแก้ไข
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      ชื่อบริษัท / ห้างหุ้นส่วน / ร้านค้า *
                    </label>
                    <input
                      type="text"
                      value={formName}
                      onChange={(e) => {
                        setFormName(e.target.value);
                        setFormError(null);
                      }}
                      placeholder="เช่น บริษัท ตัวอย่าง ซัพพลาย จำกัด"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      เลขประจำตัวผู้เสียภาษี
                    </label>
                    <input
                      type="text"
                      value={formTaxId}
                      onChange={(e) => setFormTaxId(e.target.value)}
                      placeholder="13 หลัก"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-mono-tabular text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      เบอร์โทรศัพท์
                    </label>
                    <input
                      type="text"
                      value={formPhone}
                      onChange={(e) => setFormPhone(e.target.value)}
                      placeholder="เช่น 02-555-0000"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-mono-tabular text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      ชื่อผู้ติดต่อ
                    </label>
                    <input
                      type="text"
                      value={formContact}
                      onChange={(e) => setFormContact(e.target.value)}
                      placeholder="ชื่อผู้ประสานงานขาย"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      หมายเหตุ / ประเภทสินค้าหลัก
                    </label>
                    <input
                      type="text"
                      value={formNote}
                      onChange={(e) => setFormNote(e.target.value)}
                      placeholder="เช่น วัสดุสำนักงาน, เวชภัณฑ์"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      ที่อยู่
                    </label>
                    <input
                      type="text"
                      value={formAddress}
                      onChange={(e) => setFormAddress(e.target.value)}
                      placeholder="ที่อยู่สำนักงาน / ร้านค้า"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>

                {formError && (
                  <div className="text-xs text-red-600">{formError}</div>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
                  >
                    {editingVendor ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        บันทึกการแก้ไข
                      </>
                    ) : (
                      <>
                        <Plus className="h-3.5 w-3.5" />
                        เพิ่มผู้จัดจำหน่าย
                      </>
                    )}
                  </button>
                </div>
              </form>

              {/* Saved Vendors List */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">
                  รายชื่อผู้จัดจำหน่ายที่บันทึกไว้ ({vendors.length} ราย)
                </div>
                {vendors.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">
                    ยังไม่มีรายชื่อผู้จัดจำหน่ายในระบบ
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {vendors.map((v) => (
                      <div
                        key={v.id}
                        className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-slate-50/70"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900">
                            {v.name}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 flex flex-wrap gap-x-2">
                            {v.taxId && (
                              <span className="font-mono-tabular">
                                เลขผู้เสียภาษี {v.taxId}
                              </span>
                            )}
                            {v.phone && (
                              <span className="font-mono-tabular">
                                โทร {v.phone}
                              </span>
                            )}
                            {v.contactPerson && <span>{v.contactPerson}</span>}
                          </div>
                          {(v.address || v.note) && (
                            <div className="mt-0.5 text-[11px] text-slate-400">
                              {v.address}
                              {v.address && v.note ? ' · ' : ''}
                              {v.note}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEditVendor(v)}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-teal-700"
                            aria-label={`แก้ไข ${v.name}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(v)}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                            aria-label={`ลบ ${v.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="ยืนยันการลบผู้จัดจำหน่าย?"
        description={`ต้องการลบ "${deleteTarget?.name || ''}" ออกจากรายชื่อผู้จัดจำหน่ายหรือไม่? (ประวัติการจัดซื้อเดิมจะยังคงชื่อผู้จัดจำหน่ายไว้ครบถ้วน)`}
        confirmLabel="ลบรายชื่อ"
        cancelLabel="ยกเลิก"
        tone="danger"
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteVendor(deleteTarget.id);
            if (editingVendor?.id === deleteTarget.id) resetForm();
          }
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
