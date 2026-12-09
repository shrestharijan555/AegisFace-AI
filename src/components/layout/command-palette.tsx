"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { globalSearchAction, type GlobalSearchResult } from "@/app/actions/search";
import { ROLE_NAV_ITEMS } from "./nav-config";
import type { UserRole } from "@/config/roles";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  role: UserRole;
}

export function CommandPalette({ open, onClose, role }: CommandPaletteProps) {
  const router = useRouter();
  const [query, setQuery] = React.useState("");
  const [results, setResults] = React.useState<GlobalSearchResult[]>([]);
  const [loading, setLoading] = React.useState(false);

  const handleClose = React.useCallback(() => {
    setQuery("");
    setResults([]);
    setLoading(false);
    onClose();
  }, [onClose]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") handleClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, handleClose]);

  React.useEffect(() => {
    if (!open || query.trim().length < 2) {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const data = await globalSearchAction(query);
        if (!cancelled) setResults(data);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]);

  if (!open) return null;

  const navMatches = ROLE_NAV_ITEMS[role].filter((item) =>
    item.title.toLowerCase().includes(query.trim().toLowerCase())
  );

  const navigateTo = (href: string) => {
    handleClose();
    router.push(href);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Global search"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-20 backdrop-blur-xs"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center border-b border-zinc-200 px-3 dark:border-zinc-800">
          <Search className="size-4 text-zinc-400" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => {
              const nextVal = e.target.value;
              setQuery(nextVal);
              if (nextVal.trim().length < 2) {
                setResults([]);
              }
            }}
            placeholder="Search pages, students, teachers, or sections..."
            className="h-12 flex-1 bg-transparent px-3 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 dark:text-zinc-100"
          />
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close search"
            className="inline-flex size-7 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {navMatches.length > 0 && (
            <div className="mb-2">
              <p className="px-2 py-1 text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                Navigation
              </p>
              {navMatches.map((item) => (
                <button
                  key={item.href}
                  type="button"
                  onClick={() => navigateTo(item.href)}
                  className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm text-zinc-800 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <span>{item.title}</span>
                  <span className="text-xs text-zinc-400">{item.href}</span>
                </button>
              ))}
            </div>
          )}

          {loading && (
            <p className="px-2.5 py-3 text-xs text-zinc-500">Searching authorized records...</p>
          )}

          {!loading && results.length > 0 && (
            <div>
              <p className="px-2 py-1 text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                Records
              </p>
              {results.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => navigateTo(r.href)}
                  className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <div>
                    <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      {r.title}
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">{r.subtitle}</p>
                  </div>
                  <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600 capitalize dark:bg-zinc-800 dark:text-zinc-300">
                    {r.category}
                  </span>
                </button>
              ))}
            </div>
          )}

          {!loading && query.trim().length >= 2 && navMatches.length === 0 && results.length === 0 && (
            <p className="px-2.5 py-6 text-center text-sm text-zinc-500">
              No matching records found within your access scope.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
