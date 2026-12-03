import React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

export type SortDirection = 'asc' | 'desc';

export interface SortState<K extends string> {
  key: K;
  dir: SortDirection;
}

export function toggleSort<K extends string>(
  current: SortState<K>,
  nextKey: K,
  defaultDir: SortDirection = 'asc'
): SortState<K> {
  if (current.key === nextKey) {
    return { key: nextKey, dir: current.dir === 'asc' ? 'desc' : 'asc' };
  }
  return { key: nextKey, dir: defaultDir };
}

interface SortableThProps<K extends string> {
  label: string;
  sortKey: K;
  currentSort: SortState<K>;
  onSort: (key: K) => void;
  align?: 'left' | 'right';
  className?: string;
}

export function SortableTh<K extends string>({
  label,
  sortKey,
  currentSort,
  onSort,
  align = 'left',
  className = '',
}: SortableThProps<K>) {
  const isActive = currentSort.key === sortKey;
  const Icon = !isActive ? ArrowUpDown : currentSort.dir === 'asc' ? ArrowUp : ArrowDown;

  return (
    <th
      aria-sort={isActive ? (currentSort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={`py-3 px-4 select-none ${align === 'right' ? 'text-right' : 'text-left'} ${className}`}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`inline-flex items-center gap-1.5 font-semibold transition-colors hover:text-slate-900 ${
          isActive ? 'text-emerald-700' : 'text-inherit'
        } ${align === 'right' ? 'flex-row-reverse' : ''}`}
      >
        <span>{label}</span>
        <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-emerald-600' : 'text-slate-400'}`} />
      </button>
    </th>
  );
}
