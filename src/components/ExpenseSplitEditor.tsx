import React, { useState } from 'react';
import { Check, Plus, UserPlus, Users, X } from 'lucide-react';
import {
  formatMoneyShort,
  SPLIT_METHOD_LABELS,
} from '../lib/expenseSplit';
import type {
  BudgetCurrency,
  ExpenseSplitEntry,
  ExpenseSplitMethod,
} from '../types/trip';

interface ExpenseSplitEditorProps {
  amount: number;
  currency: BudgetCurrency;
  paidBy: string;
  onPaidByChange: (name: string) => void;
  splitMethod: ExpenseSplitMethod;
  onSplitMethodChange: (method: ExpenseSplitMethod) => void;
  splitMembers: string[];
  onSplitMembersChange: (members: string[]) => void;
  customSplits: ExpenseSplitEntry[];
  onCustomSplitsChange: (entries: ExpenseSplitEntry[]) => void;
  availableMembers: string[];
  onAddMember: (name: string) => void;
}

const SPLIT_METHODS: ExpenseSplitMethod[] = ['equal', 'selected', 'custom'];

export const ExpenseSplitEditor: React.FC<ExpenseSplitEditorProps> = ({
  amount,
  currency,
  paidBy,
  onPaidByChange,
  splitMethod,
  onSplitMethodChange,
  splitMembers,
  onSplitMembersChange,
  customSplits,
  onCustomSplitsChange,
  availableMembers,
  onAddMember,
}) => {
  const [newMemberName, setNewMemberName] = useState('');
  const [showAddInput, setShowAddInput] = useState(false);

  const handleAddPerson = () => {
    const clean = newMemberName.trim().slice(0, 80);
    if (!clean) return;
    onAddMember(clean);
    if (!paidBy.trim()) {
      onPaidByChange(clean);
    }
    const existsInSplit = splitMembers.some(
      (m) => m.toLowerCase() === clean.toLowerCase()
    );
    if (!existsInSplit && splitMembers.length < 12) {
      onSplitMembersChange([...splitMembers, clean]);
    }
    const existsInCustom = customSplits.some(
      (c) => c.name.toLowerCase() === clean.toLowerCase()
    );
    if (!existsInCustom && customSplits.length < 12) {
      onCustomSplitsChange([...customSplits, { name: clean, amount: 0 }]);
    }
    setNewMemberName('');
    setShowAddInput(false);
  };

  const toggleSplitMember = (name: string) => {
    const exists = splitMembers.some((m) => m.toLowerCase() === name.toLowerCase());
    if (exists) {
      onSplitMembersChange(
        splitMembers.filter((m) => m.toLowerCase() !== name.toLowerCase())
      );
    } else if (splitMembers.length < 12) {
      onSplitMembersChange([...splitMembers, name]);
    }
  };

  const getCustomAmountFor = (name: string): number => {
    const match = customSplits.find((c) => c.name.toLowerCase() === name.toLowerCase());
    return match ? match.amount : 0;
  };

  const setCustomAmountFor = (name: string, rawVal: string) => {
    const parsed = rawVal === '' ? 0 : Math.max(0, Number(rawVal) || 0);
    const rounded = Math.round(parsed * 100) / 100;
    const exists = customSplits.some((c) => c.name.toLowerCase() === name.toLowerCase());
    if (exists) {
      onCustomSplitsChange(
        customSplits.map((c) =>
          c.name.toLowerCase() === name.toLowerCase()
            ? { ...c, name, amount: rounded }
            : c
        )
      );
    } else if (customSplits.length < 12) {
      onCustomSplitsChange([...customSplits, { name, amount: rounded }]);
    }
  };

  const fillEqualIntoCustom = () => {
    if (availableMembers.length === 0) return;
    const active = splitMembers.length > 0 ? splitMembers : availableMembers;
    const per = Math.round((amount / active.length) * 100) / 100;
    let allocated = 0;
    const entries: ExpenseSplitEntry[] = active.map((name, idx) => {
      if (idx === active.length - 1) {
        return { name, amount: Math.max(0, Math.round((amount - allocated) * 100) / 100) };
      }
      allocated += per;
      return { name, amount: per };
    });
    onCustomSplitsChange(entries);
  };

  const effectiveEqualMembers =
    splitMethod === 'equal'
      ? splitMembers.length > 0
        ? splitMembers
        : availableMembers
      : splitMembers;

  const perPersonAmount =
    effectiveEqualMembers.length > 0
      ? amount / effectiveEqualMembers.length
      : 0;

  const customSum = availableMembers.reduce(
    (sum, name) => sum + getCustomAmountFor(name),
    0
  );
  const customDiff = Math.round((amount - customSum) * 100) / 100;

  return (
    <div className="space-y-2.5 pt-2 border-t border-[#E6DFD7]">
      {/* Payer Picker */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-1">
          <span className="text-[11px] font-semibold text-[#3B3B5E]">คนจ่าย</span>
          {!showAddInput && (
            <button
              type="button"
              onClick={() => setShowAddInput(true)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1A1D46] hover:text-[#3B3B5E] cursor-pointer"
            >
              <UserPlus className="w-3 h-3" />
              <span>เพิ่มคน</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {availableMembers.map((name) => {
            const selected = paidBy.trim().toLowerCase() === name.toLowerCase();
            return (
              <button
                key={name}
                type="button"
                onClick={() => onPaidByChange(name)}
                className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  selected
                    ? 'bg-[#1A1D46] text-white shadow-xs'
                    : 'bg-white border border-[#DDD5CC] text-[#3B3B5E] hover:bg-[#F1E3E3]'
                }`}
              >
                {name}
              </button>
            );
          })}
          {availableMembers.length === 0 && !showAddInput && (
            <button
              type="button"
              onClick={() => setShowAddInput(true)}
              className="min-h-[30px] px-2.5 rounded-xl text-[11px] font-semibold bg-white border border-dashed border-[#D5B0B0] text-[#1A1D46] inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>เพิ่มชื่อคนในทริป</span>
            </button>
          )}
        </div>

        {showAddInput && (
          <div className="mt-1.5 flex items-center gap-1.5">
            <input
              type="text"
              value={newMemberName}
              onChange={(e) => setNewMemberName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddPerson();
                }
              }}
              maxLength={80}
              autoFocus
              placeholder="เช่น แฟน, บอส, มิน"
              className="flex-1 min-w-0 h-[38px] box-border px-3 text-[13px] font-normal font-sans text-[#1A1D46] bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
            />
            <button
              type="button"
              onClick={handleAddPerson}
              className="h-[38px] px-3 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-[13px] font-semibold shrink-0 cursor-pointer"
            >
              เพิ่ม
            </button>
            <button
              type="button"
              onClick={() => {
                setNewMemberName('');
                setShowAddInput(false);
              }}
              className="w-[38px] h-[38px] rounded-xl bg-white border border-[#DDD5CC] text-[#6E6C80] flex items-center justify-center shrink-0 cursor-pointer"
              aria-label="ยกเลิก"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Split Method Segmented Control */}
      <div>
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#3B3B5E] mb-1">
          <Users className="w-3 h-3 text-[#1A1D46]" />
          <span>วิธีหารเงิน</span>
        </div>
        <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-white border border-[#E3DCD4]">
          {SPLIT_METHODS.map((method) => {
            const active = splitMethod === method;
            return (
              <button
                key={method}
                type="button"
                onClick={() => {
                  onSplitMethodChange(method);
                  if (method === 'custom' && customSplits.length === 0 && availableMembers.length > 0 && amount > 0) {
                    fillEqualIntoCustom();
                  }
                }}
                className={`min-h-[30px] px-1 rounded-lg text-[11px] font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#F1E3E3] text-[#3B3B5E] shadow-2xs'
                    : 'text-[#6E6C80] hover:text-[#1A1D46]'
                }`}
              >
                {SPLIT_METHOD_LABELS[method]}
              </button>
            );
          })}
        </div>
      </div>

      {/* Split Method Details */}
      {splitMethod === 'equal' && availableMembers.length > 0 && (
        <div className="rounded-xl bg-white border border-[#E3DCD4] px-2.5 py-2 flex items-center justify-between gap-2 text-[11px]">
          <span className="text-[#3B3B5E] truncate">
            ทุกคน ({effectiveEqualMembers.length} คน)
          </span>
          <span className="font-bold text-[#17553B] bg-[#E5F6EE] px-2 py-0.5 rounded-md tabular-nums shrink-0">
            คนละ {formatMoneyShort(perPersonAmount, currency)}
          </span>
        </div>
      )}

      {splitMethod === 'selected' && availableMembers.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap gap-1.5">
            {availableMembers.map((name) => {
              const checked = splitMembers.some(
                (m) => m.toLowerCase() === name.toLowerCase()
              );
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => toggleSplitMember(name)}
                  className={`inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                    checked
                      ? 'bg-[#E5F6EE] text-[#17553B] border border-[#A5DDC2]'
                      : 'bg-white text-[#6E6C80] border border-[#DDD5CC] hover:bg-[#F9F6F2]'
                  }`}
                >
                  {checked && <Check className="w-3 h-3 shrink-0" />}
                  <span>{name}</span>
                </button>
              );
            })}
          </div>
          {splitMembers.length > 0 ? (
            <div className="rounded-xl bg-white border border-[#E3DCD4] px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
              <span className="text-[#3B3B5E]">หาร {splitMembers.length} คน</span>
              <span className="font-bold text-[#17553B] tabular-nums">
                คนละ {formatMoneyShort(perPersonAmount, currency)}
              </span>
            </div>
          ) : (
            <p className="text-[11px] text-[#8F243E]">แตะเลือกอย่างน้อย 1 คน</p>
          )}
        </div>
      )}

      {splitMethod === 'custom' && availableMembers.length > 0 && (
        <div className="space-y-1.5">
          <div className="space-y-1">
            {availableMembers.map((name) => {
              const current = getCustomAmountFor(name);
              return (
                <div
                  key={name}
                  className="flex items-center justify-between gap-2 bg-white border border-[#E3DCD4] rounded-xl px-2.5 py-1"
                >
                  <span className="text-[11px] font-semibold text-[#2E344A] truncate min-w-0">
                    {name}
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={current > 0 ? String(current) : ''}
                    onChange={(e) => setCustomAmountFor(name, e.target.value)}
                    placeholder="0"
                    aria-label={`จำนวนเงินของ ${name}`}
                    className="w-24 h-[38px] box-border px-3 text-right text-[13px] font-normal font-sans text-[#1A1D46] bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                  />
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] px-0.5">
            <button
              type="button"
              onClick={fillEqualIntoCustom}
              className="font-semibold text-[#1A1D46] hover:text-[#3B3B5E] cursor-pointer"
            >
              แบ่งเท่าอัตโนมัติ
            </button>
            <span
              className={`font-semibold tabular-nums ${
                Math.abs(customDiff) < 0.01
                  ? 'text-[#17553B]'
                  : customDiff > 0
                    ? 'text-[#845313]'
                    : 'text-[#8F243E]'
              }`}
            >
              {Math.abs(customDiff) < 0.01
                ? 'ครบพอดี'
                : customDiff > 0
                  ? `ยังเหลือ ${formatMoneyShort(customDiff, currency)}`
                  : `เกิน ${formatMoneyShort(Math.abs(customDiff), currency)}`}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
