import type { Table } from '@tanstack/react-table';
import { useEffect, useRef } from 'react';

/**
 * For tables with `autoResetPageIndex: false`, so a background refresh leaves the user on their page.
 * Goes back to the first page when `resetKey` (search, filters, sorting) changes, and to the last page
 * when the current one no longer exists.
 */
export function useKeepTablePage<T>(table: Table<T>, resetKey = '', enabled = true) {
  const lastKey = useRef(resetKey);
  useEffect(() => {
    if (!enabled || lastKey.current === resetKey) return;
    lastKey.current = resetKey;
    table.setPageIndex(0);
  }, [table, resetKey, enabled]);

  const { pageIndex } = table.getState().pagination;
  const pageCount = table.getPageCount();
  useEffect(() => {
    if (enabled && pageIndex > 0 && pageIndex >= pageCount) table.setPageIndex(Math.max(0, pageCount - 1));
  }, [table, pageIndex, pageCount, enabled]);
}
