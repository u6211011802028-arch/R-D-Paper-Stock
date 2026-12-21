import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { getStockStatusLabel } from '../data/initialData';
import { StockStatus } from '../types/stock';

interface StatusLabelProps {
  status: StockStatus;
}

/**
 * Clean unboxed semantic status label pairing icon + text + color (no pill capsules).
 */
export const StatusLabel: React.FC<StatusLabelProps> = ({ status }) => {
  const label = getStockStatusLabel(status);

  if (status === 'out') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
        <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }

  if (status === 'low') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
};
