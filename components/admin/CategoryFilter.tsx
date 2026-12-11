'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Search, X } from 'lucide-react'

export type CategoryOption = { id: string; nombre: string; padre_id: string | null; count: number }

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Searchable category picker (custom dropdown, no native select). */
export default function CategoryFilter({
  options,
  value,
  onChange,
}: {
  options: CategoryOption[]
  value: string | null
  onChange: (id: string | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)
  const selected = options.find(o => o.id === value) ?? null

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const list = useMemo(() => {
    const needle = fold(q.trim())
    return options
      .filter(o => !needle || fold(o.nombre).includes(needle))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }))
  }, [options, q])

  return (
    <div ref={rootRef} className="relative mb-4 max-w-sm">
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen(v => !v)}
          className={`flex min-w-0 flex-1 items-center justify-between gap-2 rounded-full border px-4 py-2 text-left text-[12px] font-bold transition-colors ${
            selected
              ? 'border-[var(--accent-primary)] bg-[rgba(169,137,224,0.12)] text-[var(--accent-deep)]'
              : 'border-[var(--border)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:border-[var(--accent-primary)]'
          }`}
        >
          <span className="truncate">{selected ? `Categoría: ${selected.nombre}` : 'Todas las categorías y marcas'}</span>
          <ChevronDown size={14} className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
        </button>
        {selected ? (
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-label="Quitar filtro de categoría"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--accent-deep)]"
          >
            <X size={14} />
          </button>
        ) : null}
      </div>

      {open ? (
        <div className="absolute left-0 right-0 z-30 mt-2 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)] shadow-[0_16px_40px_rgba(42,34,64,0.14)]">
          <div className="relative border-b border-[var(--border)] p-2">
            <Search size={13} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--text-subtle)]" />
            <input
              autoFocus
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder="Buscar categoría o marca…"
              className="w-full rounded-xl bg-[var(--bg-muted)] py-2 pl-8 pr-3 text-[12px] text-[var(--text-primary)] outline-none"
            />
          </div>
          <ul role="listbox" className="max-h-72 overflow-y-auto overscroll-contain p-1">
            {list.length === 0 ? (
              <li className="px-3 py-3 text-[12px] text-[var(--text-muted)]">Sin resultados</li>
            ) : (
              list.map(o => (
                <li key={o.id} role="option" aria-selected={o.id === value}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange(o.id)
                      setOpen(false)
                      setQ('')
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-[12px] hover:bg-[var(--bg-muted)]"
                  >
                    <span className={`min-w-0 truncate ${o.padre_id ? 'pl-3 text-[var(--text-secondary)]' : 'font-semibold text-[var(--text-primary)]'}`}>
                      {o.nombre}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                      {o.count}
                      {o.id === value ? <Check size={13} className="text-[var(--accent-deep)]" /> : null}
                    </span>
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
