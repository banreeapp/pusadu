import React, { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  Check,
  Plus,
  X,
} from 'lucide-react';
import { ComputedMaterialRow, Vendor } from '../types/inventory';
import { formatCurrency } from '../utils/calculations';

interface StockMovementModalProps {
  open: boolean;
  material: ComputedMaterialRow | null;
  defaultType?: 'purchase' | 'use';
  vendors: Vendor[];
  onAddVendor: (
    vendor: Omit<Vendor, 'id' | 'createdAt' | 'updatedAt'>
  ) => Vendor;
  onSubmit: (payload: {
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
  }) => void;
  onClose: () => void;
}

export const StockMovementModal: React.FC<StockMovementModalProps> = ({
  open,
  material,
  defaultType = 'use',
  vendors,
  onAddVendor,
  onSubmit,
  onClose,
}) => {
  const [type, setType] = useState<'purchase' | 'use'>(defaultType);
  const [qty, setQty] = useState(1);
  const [unitPrice, setUnitPrice] = useState(0);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [docNo, setDocNo] = useState('');
  const [selectedVendorId, setSelectedVendorId] = useState<string>('');
  const [counterparty, setCounterparty] = useState('');
  const [note, setNote] = useState('');

  // Inline add-new-vendor state
  const [addingVendor, setAddingVendor] = useState(false);
  const [newVendorName, setNewVendorName] = useState('');
  const [newVendorTaxId, setNewVendorTaxId] = useState('');
  const [newVendorPhone, setNewVendorPhone] = useState('');
  const [newVendorContact, setNewVendorContact] = useState('');
  const [vendorError, setVendorError] = useState<string | null>(null);
  const [savedVendorNotice, setSavedVendorNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !material) return;
    setType(defaultType);
    setQty(
      defaultType === 'purchase' && material.suggestedRestockQty > 0
        ? material.suggestedRestockQty
        : 1
    );
    const defaultPrice =
      defaultType === 'purchase'
        ? material.purchasedUnitPrice || material.beginningUnitPrice
        : material.usedUnitPrice ||
          material.purchasedUnitPrice ||
          material.beginningUnitPrice;
    setUnitPrice(defaultPrice);
    setDate(new Date().toISOString().slice(0, 10));
    setDocNo('');
    setSelectedVendorId('');
    setCounterparty(
      defaultType === 'purchase' ? '' : 'กลุ่มงานบริหารทั่วไป'
    );
    setNote(
      defaultType === 'purchase'
        ? 'จัดซื้อเพิ่มเติมเข้าคลัง'
        : 'เบิกจ่ายใช้งานประจำเดือน'
    );
    setAddingVendor(false);
    setNewVendorName('');
    setNewVendorTaxId('');
    setNewVendorPhone('');
    setNewVendorContact('');
    setVendorError(null);
    setSavedVendorNotice(null);
  }, [open, material, defaultType]);

  if (!open || !material) return null;

  const totalAmount = qty * unitPrice;
  const projectedRemaining =
    type === 'purchase'
      ? material.remainingQty + qty
      : material.remainingQty - qty;

  const selectedVendor =
    type === 'purchase'
      ? vendors.find((v) => v.id === selectedVendorId) || null
      : null;

  const customNameTrimmed = counterparty.trim();
  const isCustomNameNotSaved =
    type === 'purchase' &&
    selectedVendorId === '' &&
    customNameTrimmed.length > 0 &&
    !vendors.some(
      (v) => v.name.trim().toLowerCase() === customNameTrimmed.toLowerCase()
    );

  const handleSaveInlineVendor = () => {
    const trimmed = newVendorName.trim();
    if (!trimmed) {
      setVendorError('กรุณาระบุชื่อผู้จัดจำหน่าย / ร้านค้า');
      return;
    }
    const existing = vendors.find(
      (v) => v.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (existing) {
      setSelectedVendorId(existing.id);
      setCounterparty(existing.name);
      setAddingVendor(false);
      setVendorError(null);
      setSavedVendorNotice(`เลือกรายชื่อเดิม "${existing.name}" แล้ว`);
      return;
    }

    const created = onAddVendor({
      name: trimmed,
      taxId: newVendorTaxId.trim() || undefined,
      phone: newVendorPhone.trim() || undefined,
      contactPerson: newVendorContact.trim() || undefined,
    });
    setSelectedVendorId(created.id);
    setCounterparty(created.name);
    setAddingVendor(false);
    setNewVendorName('');
    setNewVendorTaxId('');
    setNewVendorPhone('');
    setNewVendorContact('');
    setVendorError(null);
    setSavedVendorNotice(`บันทึก "${created.name}" เข้าคลังผู้จัดจำหน่ายแล้ว`);
  };

  const handleQuickSaveTypedVendor = () => {
    if (!customNameTrimmed) return;
    const created = onAddVendor({ name: customNameTrimmed });
    setSelectedVendorId(created.id);
    setCounterparty(created.name);
    setSavedVendorNotice(`บันทึก "${created.name}" เข้าคลังผู้จัดจำหน่ายแล้ว`);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (qty <= 0) return;

    const finalVendorName =
      type === 'purchase'
        ? selectedVendor?.name || customNameTrimmed || undefined
        : undefined;
    const finalCounterparty =
      type === 'purchase'
        ? finalVendorName || 'จัดซื้อเข้าคลัง / ผู้จำหน่าย'
        : counterparty.trim() || undefined;

    onSubmit({
      materialId: material.id,
      type,
      qty,
      unitPrice,
      date,
      docNo: docNo.trim() || undefined,
      counterparty: finalCounterparty,
      vendorId: type === 'purchase' ? selectedVendor?.id : undefined,
      vendorName: finalVendorName,
      note:
        note.trim() || (type === 'purchase' ? 'รับเข้าคลัง' : 'เบิกจ่ายวัสดุ'),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              บันทึกเคลื่อนไหวสต็อกวัสดุ
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              รหัส {material.code} · {material.name} (คงเหลือปัจจุบัน{' '}
              <span className="font-mono-tabular font-semibold text-slate-800">
                {material.remainingQty} {material.unit}
              </span>
              )
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="ปิด"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-slate-100">
            <button
              type="button"
              onClick={() => {
                setType('purchase');
                setUnitPrice(
                  material.purchasedUnitPrice || material.beginningUnitPrice
                );
                setNote('จัดซื้อเพิ่มเติมเข้าคลัง');
              }}
              className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                type === 'purchase'
                  ? 'bg-white text-teal-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowDownLeft className="h-4 w-4" />
              จัดซื้อ / รับเข้า (2)
            </button>
            <button
              type="button"
              onClick={() => {
                setType('use');
                setUnitPrice(
                  material.usedUnitPrice ||
                    material.purchasedUnitPrice ||
                    material.beginningUnitPrice
                );
                setAddingVendor(false);
                if (!counterparty || vendors.some((v) => v.name === counterparty)) {
                  setCounterparty('กลุ่มงานบริหารทั่วไป');
                }
                setNote('เบิกจ่ายใช้งานประจำเดือน');
              }}
              className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                type === 'use'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowUpRight className="h-4 w-4" />
              วัสดุใช้ไป / เบิกจ่าย (3)
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                จำนวน ({material.unit})
              </label>
              <input
                type="number"
                required
                min={0.01}
                step="any"
                value={qty}
                onChange={(e) => setQty(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono-tabular focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                ราคาต่อหน่วย (บาท)
              </label>
              <input
                type="number"
                required
                min={0}
                step="0.01"
                value={unitPrice}
                onChange={(e) => setUnitPrice(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono-tabular focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                วันที่
              </label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono-tabular focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Vendor / Supplier Selection for Purchase Mode */}
          {type === 'purchase' ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <Building2 className="h-3.5 w-3.5 text-teal-700" />
                  ผู้จัดจำหน่าย (Vendor / Supplier)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setAddingVendor((prev) => !prev);
                    setVendorError(null);
                    if (!addingVendor && customNameTrimmed && !newVendorName) {
                      setNewVendorName(customNameTrimmed);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-white px-2.5 py-1 text-[11px] font-medium text-teal-700 hover:bg-teal-50 whitespace-nowrap"
                >
                  {addingVendor ? (
                    <>
                      <X className="h-3 w-3" />
                      ปิดฟอร์มเพิ่มใหม่
                    </>
                  ) : (
                    <>
                      <Plus className="h-3 w-3" />
                      เพิ่มผู้จัดจำหน่ายใหม่
                    </>
                  )}
                </button>
              </div>

              {!addingVendor ? (
                <div className="space-y-2.5">
                  <select
                    value={selectedVendorId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedVendorId(nextId);
                      setSavedVendorNotice(null);
                      const found = vendors.find((v) => v.id === nextId);
                      if (found) {
                        setCounterparty(found.name);
                      } else {
                        setCounterparty('');
                      }
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                    aria-label="เลือกผู้จัดจำหน่ายจากรายชื่อที่บันทึกไว้"
                  >
                    <option value="">
                      -- เลือกจากรายชื่อที่บันทึกไว้ ({vendors.length} ราย) หรือระบุเองด้านล่าง --
                    </option>
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                        {v.phone ? ` (${v.phone})` : ''}
                      </option>
                    ))}
                  </select>

                  {selectedVendor && (
                    <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-3 gap-y-0.5 px-0.5">
                      {selectedVendor.taxId && (
                        <span>
                          เลขผู้เสียภาษี:{' '}
                          <span className="font-mono-tabular font-medium text-slate-800">
                            {selectedVendor.taxId}
                          </span>
                        </span>
                      )}
                      {selectedVendor.contactPerson && (
                        <span>ผู้ติดต่อ: {selectedVendor.contactPerson}</span>
                      )}
                      {selectedVendor.phone && (
                        <span className="font-mono-tabular">
                          โทร: {selectedVendor.phone}
                        </span>
                      )}
                    </div>
                  )}

                  {!selectedVendor && (
                    <div className="space-y-1.5">
                      <input
                        type="text"
                        value={counterparty}
                        onChange={(e) => {
                          setCounterparty(e.target.value);
                          setSavedVendorNotice(null);
                        }}
                        placeholder="หรือพิมพ์ชื่อร้านค้า / บริษัท / แหล่งที่มา (เช่น รับจัดสรรจากกรม)"
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
                      />
                      {isCustomNameNotSaved && (
                        <button
                          type="button"
                          onClick={handleQuickSaveTypedVendor}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:text-teal-800"
                        >
                          <Plus className="h-3 w-3" />
                          บันทึกรายชื่อ &ldquo;{customNameTrimmed}&rdquo; ไว้เลือกใช้ครั้งถัดไป
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-lg border border-teal-200 bg-white p-3 space-y-2.5">
                  <div className="text-xs font-medium text-slate-800">
                    เพิ่มข้อมูลผู้จัดจำหน่ายใหม่
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <input
                        type="text"
                        value={newVendorName}
                        onChange={(e) => {
                          setNewVendorName(e.target.value);
                          setVendorError(null);
                        }}
                        placeholder="ชื่อบริษัท / ห้างหุ้นส่วน / ร้านค้า *"
                        className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                    <input
                      type="text"
                      value={newVendorTaxId}
                      onChange={(e) => setNewVendorTaxId(e.target.value)}
                      placeholder="เลขประจำตัวผู้เสียภาษี (ไม่บังคับ)"
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-mono-tabular text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={newVendorPhone}
                      onChange={(e) => setNewVendorPhone(e.target.value)}
                      placeholder="เบอร์โทรศัพท์ (ไม่บังคับ)"
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-mono-tabular text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                    <div className="sm:col-span-2">
                      <input
                        type="text"
                        value={newVendorContact}
                        onChange={(e) => setNewVendorContact(e.target.value)}
                        placeholder="ชื่อผู้ติดต่อ (ไม่บังคับ)"
                        className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                  </div>
                  {vendorError && (
                    <div className="text-[11px] text-red-600">{vendorError}</div>
                  )}
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAddingVendor(false);
                        setVendorError(null);
                      }}
                      className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                    >
                      ยกเลิก
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveInlineVendor}
                      className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-3 py-1 text-xs font-medium text-white hover:bg-teal-800"
                    >
                      <Check className="h-3 w-3" />
                      บันทึกและเลือกใช้
                    </button>
                  </div>
                </div>
              )}

              {savedVendorNotice && (
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  <span>{savedVendorNotice}</span>
                </div>
              )}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {type === 'use' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  จ่ายให้ (ฝ่าย / ผู้เบิก)
                </label>
                <input
                  type="text"
                  value={counterparty}
                  onChange={(e) => setCounterparty(e.target.value)}
                  placeholder="เช่น ฝ่ายบริหารทั่วไป"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
            )}
            <div className={type === 'purchase' ? 'sm:col-span-2' : ''}>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                เลขที่เอกสาร ({type === 'purchase' ? 'ใบสั่งซื้อ / PO / ใบส่งของ' : 'ใบเบิกวัสดุ'})
              </label>
              <input
                type="text"
                value={docNo}
                onChange={(e) => setDocNo(e.target.value)}
                placeholder={
                  type === 'purchase' ? 'เช่น PO-2569/015 หรือ สซ.015/2569' : 'เช่น บว.003/2569'
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono-tabular focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              หมายเหตุ / รายละเอียดเพิ่มเติม
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-600">
              มูลค่ารายการ:{' '}
              <strong className="font-mono-tabular text-slate-900">
                {formatCurrency(totalAmount)} บาท
              </strong>
            </span>
            <span className="text-slate-600">
              คงเหลือหลังบันทึก:{' '}
              <strong
                className={`font-mono-tabular ${
                  projectedRemaining < 0 ? 'text-red-600' : 'text-teal-700'
                }`}
              >
                {projectedRemaining.toLocaleString('th-TH')} {material.unit}
              </strong>
            </span>
          </div>

          {type === 'use' && projectedRemaining < 0 && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              คำเตือน: จำนวนที่เบิกใช้มากกว่ายอดคงเหลือในคลังปัจจุบัน
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 whitespace-nowrap"
            >
              บันทึกรายการ
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
