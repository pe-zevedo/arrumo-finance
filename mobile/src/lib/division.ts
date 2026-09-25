export interface DefaultDivisionAllocation {
  label: string;
  allocation_bps: number;
  sort_order: number;
  color: string;
}

export const DEFAULT_DIVISION_ALLOCATIONS: DefaultDivisionAllocation[] = [
  { label: 'Necessidades Básicas', allocation_bps: 5500, sort_order: 0, color: '#176B52' },
  { label: 'Lazer', allocation_bps: 1000, sort_order: 1, color: '#D96C4A' },
  { label: 'Educação', allocation_bps: 500, sort_order: 2, color: '#2F80ED' },
  { label: 'Metas (M1, M2, M3)', allocation_bps: 1500, sort_order: 3, color: '#D6A528' },
  { label: 'Liberdade financeira', allocation_bps: 1000, sort_order: 4, color: '#0E9F8A' },
  { label: 'Reserva de Emergência', allocation_bps: 500, sort_order: 5, color: '#7B61A8' },
];

export function formatAllocationPercent(allocationBps: number): string {
  return (allocationBps / 100).toFixed(2).replace('.', ',');
}

export function parseAllocationPercent(value: string): number | null {
  const normalized = value.trim().replace(',', '.');
  if (!/^\d+(?:\.\d{0,2})?$/.test(normalized)) return null;
  const percent = Number(normalized);
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) return null;
  return Math.round(percent * 100);
}
