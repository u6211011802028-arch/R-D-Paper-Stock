import React, { useRef } from 'react';
import { Calendar } from 'lucide-react';
import { formatDateDmy } from '../data/initialData';

interface DateInputDmyProps {
  value: string; // Canonical YYYY-MM-DD (or '')
  onChange: (isoDate: string) => void;
  ariaLabel?: string;
  placeholder?: string;
  allowEmpty?: boolean;
  className?: string;
  compact?: boolean;
}

/**
 * Displays dates strictly as DD-MM-YYYY regardless of browser/OS locale,
 * while opening the native calendar picker on click/tap.
 */
export const DateInputDmy: React.FC<DateInputDmyProps> = ({
  value,
  onChange,
  ariaLabel,
  placeholder = 'DD-MM-YYYY',
  allowEmpty = false,
  className = '',
  compact = false,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const displayValue = value ? formatDateDmy(value) : '';

  const openPicker = () => {
    const el = inputRef.current;
    if (!el) return;
    try {
      el.focus();
      if (typeof el.showPicker === 'function') {
        el.showPicker();
      }
    } catch {
      // iOS Safari / browsers without showPicker open automatically via overlaid input
    }
  };

  return (
    <div
      onClick={openPicker}
      className={`relative inline-flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white font-mono tabular-nums transition-colors focus-within:border-[#0F4C81] focus-within:ring-2 focus-within:ring-[#0F4C81]/15 hover:border-slate-300 ${
        compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-1.5 text-sm'
      } ${className}`}
    >
      <span
        className={
          displayValue
            ? 'select-none whitespace-nowrap text-slate-900'
            : 'select-none whitespace-nowrap text-slate-400'
        }
      >
        {displayValue || placeholder}
      </span>
      <Calendar
        className={`${compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} shrink-0 text-slate-400`}
        aria-hidden="true"
      />
      <input
        ref={inputRef}
        type="date"
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => {
          const next = e.target.value;
          if (next || allowEmpty) {
            onChange(next);
          }
        }}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      />
    </div>
  );
};
