import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, ChevronDown, ChevronUp, Table } from 'lucide-react';
import {
  AgencyProfile,
  ComputedMaterialRow,
  StockMovement,
} from '../types/inventory';
import { formatCurrency, formatNumber } from '../utils/calculations';

interface MonthlyFlowAnalyticsChartProps {
  agency: AgencyProfile;
  rows: ComputedMaterialRow[];
  categories: string[];
  movements: StockMovement[];
}

interface MonthlyPoint {
  monthKey: string;
  label: string;
  fullLabel: string;
  receivedValue: number;
  disbursedValue: number;
  netValue: number;
  receivedQty: number;
  disbursedQty: number;
  netQty: number;
  receivedCount: number;
  disbursedCount: number;
}

const THAI_SHORT_MONTHS = [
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

const THAI_FULL_MONTHS = [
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

const RECEIPT_COLOR = '#0f766e'; // teal-700
const DISBURSE_COLOR = '#d97706'; // amber-600
const NET_COLOR = '#334155'; // slate-700

function buildRolling12Months(anchorDate: Date): Array<{
  key: string;
  label: string;
  fullLabel: string;
}> {
  const months: Array<{ key: string; label: string; fullLabel: string }> = [];
  const baseYear = anchorDate.getFullYear();
  const baseMonth = anchorDate.getMonth();

  for (let offset = 11; offset >= 0; offset--) {
    const d = new Date(baseYear, baseMonth - offset, 1);
    const yyyy = d.getFullYear();
    const mmIdx = d.getMonth();
    const mm = String(mmIdx + 1).padStart(2, '0');
    const beYear = yyyy + 543;
    const beShort = String(beYear % 100).padStart(2, '0');
    months.push({
      key: `${yyyy}-${mm}`,
      label: `${THAI_SHORT_MONTHS[mmIdx]} ${beShort}`,
      fullLabel: `${THAI_FULL_MONTHS[mmIdx]} ${beYear}`,
    });
  }
  return months;
}

function buildFiscalYearMonths(fiscalYearBE: number): Array<{
  key: string;
  label: string;
  fullLabel: string;
}> {
  // Thai fiscal year runs Oct (previous CE year) through Sep (current CE year)
  const startYearCE = fiscalYearBE - 543 - 1;
  const months: Array<{ key: string; label: string; fullLabel: string }> = [];

  for (let offset = 0; offset < 12; offset++) {
    const d = new Date(startYearCE, 9 + offset, 1);
    const yyyy = d.getFullYear();
    const mmIdx = d.getMonth();
    const mm = String(mmIdx + 1).padStart(2, '0');
    const beYear = yyyy + 543;
    const beShort = String(beYear % 100).padStart(2, '0');
    months.push({
      key: `${yyyy}-${mm}`,
      label: `${THAI_SHORT_MONTHS[mmIdx]} ${beShort}`,
      fullLabel: `${THAI_FULL_MONTHS[mmIdx]} ${beYear}`,
    });
  }
  return months;
}

function parseAnchorFromMovements(movements: StockMovement[]): Date {
  let latest = '';
  for (const m of movements) {
    if (m.date && m.date > latest) {
      latest = m.date;
    }
  }
  if (/^\d{4}-\d{2}/.test(latest)) {
    const yyyy = Number(latest.slice(0, 4));
    const mm = Number(latest.slice(5, 7));
    if (Number.isFinite(yyyy) && Number.isFinite(mm) && mm >= 1 && mm <= 12) {
      return new Date(yyyy, mm - 1, 1);
    }
  }
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

function formatAxisCompact(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}k`;
  return String(val);
}

export const MonthlyFlowAnalyticsChart: React.FC<
  MonthlyFlowAnalyticsChartProps
> = ({ agency, rows, categories, movements }) => {
  const [periodMode, setPeriodMode] = useState<'rolling12' | 'fiscal'>(
    'rolling12'
  );
  const [metricMode, setMetricMode] = useState<'value' | 'qty'>('value');
  const [chartStyle, setChartStyle] = useState<'composed' | 'area'>('composed');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [showTable, setShowTable] = useState(false);

  const categoryByMaterialId = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of rows) {
      map.set(r.id, r.category);
    }
    return map;
  }, [rows]);

  const months = useMemo(() => {
    if (periodMode === 'fiscal') {
      return buildFiscalYearMonths(agency.fiscalYearBE);
    }
    return buildRolling12Months(parseAnchorFromMovements(movements));
  }, [periodMode, agency.fiscalYearBE, movements]);

  const filteredMovements = useMemo(() => {
    if (categoryFilter === 'all') return movements;
    return movements.filter(
      (m) => categoryByMaterialId.get(m.materialId) === categoryFilter
    );
  }, [movements, categoryFilter, categoryByMaterialId]);

  const monthlyData = useMemo<MonthlyPoint[]>(() => {
    const buckets = new Map<
      string,
      {
        receivedValue: number;
        disbursedValue: number;
        receivedQty: number;
        disbursedQty: number;
        receivedCount: number;
        disbursedCount: number;
      }
    >();

    for (const mov of filteredMovements) {
      if (!mov.date || mov.date.length < 7) continue;
      const key = mov.date.slice(0, 7);
      const cur = buckets.get(key) || {
        receivedValue: 0,
        disbursedValue: 0,
        receivedQty: 0,
        disbursedQty: 0,
        receivedCount: 0,
        disbursedCount: 0,
      };

      const amount = Number.isFinite(mov.totalAmount)
        ? mov.totalAmount
        : mov.qty * mov.unitPrice;

      if (mov.type === 'purchase') {
        cur.receivedValue += amount;
        cur.receivedQty += mov.qty;
        cur.receivedCount += 1;
      } else {
        cur.disbursedValue += amount;
        cur.disbursedQty += mov.qty;
        cur.disbursedCount += 1;
      }
      buckets.set(key, cur);
    }

    return months.map((m) => {
      const b = buckets.get(m.key);
      const receivedValue = Math.round((b?.receivedValue || 0) * 100) / 100;
      const disbursedValue = Math.round((b?.disbursedValue || 0) * 100) / 100;
      const receivedQty = Math.round((b?.receivedQty || 0) * 100) / 100;
      const disbursedQty = Math.round((b?.disbursedQty || 0) * 100) / 100;

      return {
        monthKey: m.key,
        label: m.label,
        fullLabel: m.fullLabel,
        receivedValue,
        disbursedValue,
        netValue: Math.round((receivedValue - disbursedValue) * 100) / 100,
        receivedQty,
        disbursedQty,
        netQty: Math.round((receivedQty - disbursedQty) * 100) / 100,
        receivedCount: b?.receivedCount || 0,
        disbursedCount: b?.disbursedCount || 0,
      };
    });
  }, [months, filteredMovements]);

  const summary = useMemo(() => {
    let totalReceived = 0;
    let totalDisbursed = 0;
    let totalTransactions = 0;
    let peakMonth = '-';
    let peakAmount = 0;

    for (const pt of monthlyData) {
      const rec = metricMode === 'value' ? pt.receivedValue : pt.receivedQty;
      const dis = metricMode === 'value' ? pt.disbursedValue : pt.disbursedQty;
      totalReceived += rec;
      totalDisbursed += dis;
      totalTransactions += pt.receivedCount + pt.disbursedCount;

      if (dis > peakAmount) {
        peakAmount = dis;
        peakMonth = pt.label;
      }
    }

    const net = totalReceived - totalDisbursed;
    const avgDisbursed = totalDisbursed / 12;

    return {
      totalReceived: Math.round(totalReceived * 100) / 100,
      totalDisbursed: Math.round(totalDisbursed * 100) / 100,
      net: Math.round(net * 100) / 100,
      avgDisbursed: Math.round(avgDisbursed * 100) / 100,
      peakMonth,
      peakAmount: Math.round(peakAmount * 100) / 100,
      totalTransactions,
    };
  }, [monthlyData, metricMode]);

  const receivedKey = metricMode === 'value' ? 'receivedValue' : 'receivedQty';
  const disbursedKey =
    metricMode === 'value' ? 'disbursedValue' : 'disbursedQty';
  const netKey = metricMode === 'value' ? 'netValue' : 'netQty';
  const unitLabel = metricMode === 'value' ? 'บาท' : 'หน่วย';
  const formatMetric = (n: number) =>
    metricMode === 'value' ? formatCurrency(n) : formatNumber(n);

  const rangeSubtitle =
    months.length >= 2
      ? `${months[0].label} – ${months[months.length - 1].label}`
      : '';

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      {/* Header & Controls */}
      <div className="flex flex-col gap-4 pb-4 border-b border-slate-100 xl:flex-row xl:items-center xl:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-teal-700 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-900">
              สถิติการรับเข้าและเบิกจ่ายวัสดุรายเดือน
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            วิเคราะห์แนวโน้มการรับเข้าคลังเทียบกับการเบิกใช้จริงรายเดือน
            {rangeSubtitle ? ` · ${rangeSubtitle}` : ''} · อ้างอิงประวัติรับ-จ่าย{' '}
            {formatNumber(summary.totalTransactions)} รายการ
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Category filter */}
          <select
            aria-label="กรองตามประเภทวัสดุ"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 focus:border-teal-600 focus:outline-none"
          >
            <option value="all">ทุกหมวดหมู่</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          {/* Period switch */}
          <div className="inline-flex rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setPeriodMode('rolling12')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                periodMode === 'rolling12'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              12 เดือนล่าสุด
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode('fiscal')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                periodMode === 'fiscal'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ปีงบประมาณ {agency.fiscalYearBE}
            </button>
          </div>

          {/* Metric switch */}
          <div className="inline-flex rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setMetricMode('value')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                metricMode === 'value'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              มูลค่า (บาท)
            </button>
            <button
              type="button"
              onClick={() => setMetricMode('qty')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                metricMode === 'qty'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              จำนวน (หน่วย)
            </button>
          </div>

          {/* Chart style switch */}
          <div className="inline-flex rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setChartStyle('composed')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                chartStyle === 'composed'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              กราฟแท่ง
            </button>
            <button
              type="button"
              onClick={() => setChartStyle('area')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                chartStyle === 'area'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              กราฟพื้นที่
            </button>
          </div>
        </div>
      </div>

      {/* Inline Unboxed Summary Strip */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <div>
            <span className="text-slate-500">รับเข้ารวม: </span>
            <strong className="font-mono-tabular text-teal-800">
              {formatMetric(summary.totalReceived)} {unitLabel}
            </strong>
          </div>
          <span className="text-slate-300" aria-hidden="true">
            |
          </span>
          <div>
            <span className="text-slate-500">เบิกจ่ายรวม: </span>
            <strong className="font-mono-tabular text-amber-700">
              {formatMetric(summary.totalDisbursed)} {unitLabel}
            </strong>
          </div>
          <span className="text-slate-300" aria-hidden="true">
            |
          </span>
          <div>
            <span className="text-slate-500">ส่วนต่างสุทธิ: </span>
            <strong
              className={`font-mono-tabular ${
                summary.net >= 0 ? 'text-slate-900' : 'text-red-600'
              }`}
            >
              {summary.net > 0 ? '+' : ''}
              {formatMetric(summary.net)} {unitLabel}
            </strong>
          </div>
          <span className="text-slate-300" aria-hidden="true">
            |
          </span>
          <div>
            <span className="text-slate-500">เฉลี่ยเบิกต่อเดือน: </span>
            <strong className="font-mono-tabular text-slate-800">
              {formatMetric(summary.avgDisbursed)} {unitLabel}
            </strong>
          </div>
          <span className="text-slate-300" aria-hidden="true">
            |
          </span>
          <div>
            <span className="text-slate-500">เบิกสูงสุด: </span>
            <strong className="font-mono-tabular text-slate-900">
              {summary.peakMonth}
            </strong>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowTable((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap"
        >
          <Table className="h-3.5 w-3.5" />
          <span>{showTable ? 'ซ่อนตารางรายเดือน' : 'ดูตารางรายเดือน'}</span>
          {showTable ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {/* Chart Area */}
      {summary.totalTransactions === 0 ? (
        <div className="mt-5 flex h-64 flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-4 text-center">
          <BarChart3 className="h-8 w-8 text-slate-300" />
          <div className="mt-2 text-sm font-medium text-slate-800">
            ยังไม่มีข้อมูลรับเข้าหรือเบิกจ่ายในช่วงเวลาที่เลือก
          </div>
          <div className="mt-1 text-xs text-slate-500">
            ลองเปลี่ยนตัวกรองหมวดหมู่หรือช่วงเวลาเป็น 12 เดือนล่าสุด หรือบันทึกรายการรับ-จ่ายเพิ่มเติม
          </div>
        </div>
      ) : (
        <div className="mt-5 h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            {chartStyle === 'composed' ? (
              <ComposedChart
                data={monthlyData}
                margin={{ top: 10, right: 12, left: 4, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="#e2e8f0"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => formatAxisCompact(Number(v))}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const pt = payload[0].payload as MonthlyPoint;
                    const rec =
                      metricMode === 'value' ? pt.receivedValue : pt.receivedQty;
                    const dis =
                      metricMode === 'value'
                        ? pt.disbursedValue
                        : pt.disbursedQty;
                    const net = metricMode === 'value' ? pt.netValue : pt.netQty;
                    return (
                      <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs shadow-lg">
                        <div className="font-semibold text-slate-900 pb-1.5 mb-1.5 border-b border-slate-100">
                          {pt.fullLabel}
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-6">
                            <span className="inline-flex items-center gap-1.5 text-slate-600">
                              <span
                                className="h-2.5 w-2.5 rounded-sm"
                                style={{ backgroundColor: RECEIPT_COLOR }}
                              />
                              รับเข้า / จัดซื้อ ({pt.receivedCount} ครั้ง)
                            </span>
                            <span className="font-mono-tabular font-semibold text-teal-800">
                              {formatMetric(rec)} {unitLabel}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-6">
                            <span className="inline-flex items-center gap-1.5 text-slate-600">
                              <span
                                className="h-2.5 w-2.5 rounded-sm"
                                style={{ backgroundColor: DISBURSE_COLOR }}
                              />
                              เบิกจ่าย / ใช้ไป ({pt.disbursedCount} ครั้ง)
                            </span>
                            <span className="font-mono-tabular font-semibold text-amber-700">
                              {formatMetric(dis)} {unitLabel}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-6 pt-1 mt-1 border-t border-slate-100">
                            <span className="text-slate-600">ส่วนต่างสุทธิ</span>
                            <span
                              className={`font-mono-tabular font-semibold ${
                                net >= 0 ? 'text-slate-900' : 'text-red-600'
                              }`}
                            >
                              {net > 0 ? '+' : ''}
                              {formatMetric(net)} {unitLabel}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend
                  wrapperStyle={{ fontSize: '11px', paddingTop: '10px' }}
                  formatter={(value) => {
                    if (value === receivedKey) return 'รับเข้า / จัดซื้อ';
                    if (value === disbursedKey) return 'เบิกจ่าย / ใช้ไป';
                    return 'ส่วนต่างสุทธิ (รับเข้า − เบิกจ่าย)';
                  }}
                />
                <Bar
                  dataKey={receivedKey}
                  name={receivedKey}
                  fill={RECEIPT_COLOR}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={24}
                />
                <Bar
                  dataKey={disbursedKey}
                  name={disbursedKey}
                  fill={DISBURSE_COLOR}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={24}
                />
                <Line
                  type="monotone"
                  dataKey={netKey}
                  name={netKey}
                  stroke={NET_COLOR}
                  strokeWidth={2}
                  dot={{ r: 3, fill: NET_COLOR }}
                  activeDot={{ r: 5 }}
                />
              </ComposedChart>
            ) : (
              <AreaChart
                data={monthlyData}
                margin={{ top: 10, right: 12, left: 4, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="gradFlowReceipt" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={RECEIPT_COLOR} stopOpacity={0.25} />
                    <stop offset="95%" stopColor={RECEIPT_COLOR} stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="gradFlowDisburse" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={DISBURSE_COLOR} stopOpacity={0.25} />
                    <stop offset="95%" stopColor={DISBURSE_COLOR} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="#e2e8f0"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => formatAxisCompact(Number(v))}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const pt = payload[0].payload as MonthlyPoint;
                    const rec =
                      metricMode === 'value' ? pt.receivedValue : pt.receivedQty;
                    const dis =
                      metricMode === 'value'
                        ? pt.disbursedValue
                        : pt.disbursedQty;
                    const net = metricMode === 'value' ? pt.netValue : pt.netQty;
                    return (
                      <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs shadow-lg">
                        <div className="font-semibold text-slate-900 pb-1.5 mb-1.5 border-b border-slate-100">
                          {pt.fullLabel}
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-6">
                            <span className="inline-flex items-center gap-1.5 text-slate-600">
                              <span
                                className="h-2.5 w-2.5 rounded-sm"
                                style={{ backgroundColor: RECEIPT_COLOR }}
                              />
                              รับเข้า / จัดซื้อ
                            </span>
                            <span className="font-mono-tabular font-semibold text-teal-800">
                              {formatMetric(rec)} {unitLabel}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-6">
                            <span className="inline-flex items-center gap-1.5 text-slate-600">
                              <span
                                className="h-2.5 w-2.5 rounded-sm"
                                style={{ backgroundColor: DISBURSE_COLOR }}
                              />
                              เบิกจ่าย / ใช้ไป
                            </span>
                            <span className="font-mono-tabular font-semibold text-amber-700">
                              {formatMetric(dis)} {unitLabel}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-6 pt-1 mt-1 border-t border-slate-100">
                            <span className="text-slate-600">ส่วนต่างสุทธิ</span>
                            <span
                              className={`font-mono-tabular font-semibold ${
                                net >= 0 ? 'text-slate-900' : 'text-red-600'
                              }`}
                            >
                              {net > 0 ? '+' : ''}
                              {formatMetric(net)} {unitLabel}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend
                  wrapperStyle={{ fontSize: '11px', paddingTop: '10px' }}
                  formatter={(value) =>
                    value === receivedKey
                      ? 'รับเข้า / จัดซื้อ'
                      : 'เบิกจ่าย / ใช้ไป'
                  }
                />
                <Area
                  type="monotone"
                  dataKey={receivedKey}
                  name={receivedKey}
                  stroke={RECEIPT_COLOR}
                  strokeWidth={2}
                  fill="url(#gradFlowReceipt)"
                  activeDot={{ r: 4 }}
                />
                <Area
                  type="monotone"
                  dataKey={disbursedKey}
                  name={disbursedKey}
                  stroke={DISBURSE_COLOR}
                  strokeWidth={2}
                  fill="url(#gradFlowDisburse)"
                  activeDot={{ r: 4 }}
                />
              </AreaChart>
            )}
          </ResponsiveContainer>
        </div>
      )}

      {/* Optional Expandable Monthly Breakdown Table */}
      {showTable && (
        <div className="mt-5 overflow-x-auto border-t border-slate-100 pt-4">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-4 font-medium">เดือน</th>
                <th className="py-2 px-3 font-medium text-right">
                  รับเข้า ({unitLabel})
                </th>
                <th className="py-2 px-3 font-medium text-right">จำนวนครั้งรับ</th>
                <th className="py-2 px-3 font-medium text-right">
                  เบิกจ่าย ({unitLabel})
                </th>
                <th className="py-2 px-3 font-medium text-right">
                  จำนวนครั้งเบิก
                </th>
                <th className="py-2 pl-3 font-medium text-right">
                  ส่วนต่างสุทธิ ({unitLabel})
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {monthlyData.map((pt) => {
                const rec =
                  metricMode === 'value' ? pt.receivedValue : pt.receivedQty;
                const dis =
                  metricMode === 'value' ? pt.disbursedValue : pt.disbursedQty;
                const net = metricMode === 'value' ? pt.netValue : pt.netQty;
                return (
                  <tr key={pt.monthKey} className="hover:bg-slate-50/70">
                    <td className="py-2 pr-4 font-medium text-slate-800 whitespace-nowrap">
                      {pt.fullLabel}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-tabular text-teal-800">
                      {rec > 0 ? formatMetric(rec) : '-'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-tabular text-slate-500">
                      {pt.receivedCount > 0 ? pt.receivedCount : '-'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-tabular text-amber-700">
                      {dis > 0 ? formatMetric(dis) : '-'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-tabular text-slate-500">
                      {pt.disbursedCount > 0 ? pt.disbursedCount : '-'}
                    </td>
                    <td
                      className={`py-2 pl-3 text-right font-mono-tabular font-medium ${
                        net > 0
                          ? 'text-teal-800'
                          : net < 0
                          ? 'text-red-600'
                          : 'text-slate-400'
                      }`}
                    >
                      {net === 0 ? '-' : `${net > 0 ? '+' : ''}${formatMetric(net)}`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
