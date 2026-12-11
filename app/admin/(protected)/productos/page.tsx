'use client'

import { useEffect, useState, useCallback, useMemo } from 'react'
import { supabase } from '@/lib/supabase'
import { deleteCatalogImages } from '@/lib/catalogImages'
import { getProductVideos } from '@/lib/productVideos'
import { Producto } from '@/types'
import Modal from '@/components/ui/Modal'
import Button from '@/components/ui/Button'
import ProductForm from '@/components/admin/ProductForm'
import {
  AdminTable,
  AdminTableHead,
  AdminTableHeaderRow,
  AdminTableTh,
  AdminTableBody,
  AdminTableRow,
  AdminTableTd,
  AdminTableEmpty,
  AdminTableImage,
  AdminTablePrimary,
  AdminTableCategory,
  AdminTableCategoryEmpty,
  AdminTablePrice,
  AdminTableStatus,
  AdminTableActions,
  AdminTableSkeletonRow,
  AdminListToolbar,
  AdminListMeta,
  AdminTablePagination,
} from '@/components/admin/AdminTable'
import {
  ADMIN_TABLE_PAGE_SIZE,
  clampPage,
  paginateItems,
} from '@/lib/pagination'
import toast from 'react-hot-toast'
import {
  Loader2,
  Plus,
  Star,
  Package,
} from 'lucide-react'
import MobileAdminToolbar from '@/components/admin/mobile/MobileAdminToolbar'
import MobileProductCard from '@/components/admin/mobile/MobileProductCard'
import { MobileEmptyState } from '@/components/admin/mobile/MobileAdminPrimitives'
import AdminLoadError from '@/components/admin/AdminLoadError'
import CategoryFilter, { type CategoryOption } from '@/components/admin/CategoryFilter'

type CategoriaInfo = { nombre: string; padre_id: string | null }

type SortMode = 'recientes' | 'catalogo' | 'nombre'

const SORT_OPTIONS: { id: SortMode; label: string }[] = [
  { id: 'recientes', label: 'Más recientes' },
  { id: 'catalogo', label: 'Orden del catálogo' },
  { id: 'nombre', label: 'A–Z' },
]

/** Columns for the list (no long description: the full product is loaded when editing). */
const LIST_COLUMNS =
  'id, nombre, slug, sku, precio, precio_antes, precio_mayoreo, precio_antes_mayoreo, disponible, disponible_detal, disponible_mayoreo, agotado, destacado, imagenes, video_url, video_tipo, videos, categoria_id, orden, created_at, updated_at, categoria:categorias(id, nombre, slug)'

function SortChips({ value, onChange }: { value: SortMode; onChange: (v: SortMode) => void }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Ordenar productos">
      <span className="mr-1 text-[11px] font-bold text-[var(--text-muted)]">Ordenar:</span>
      {SORT_OPTIONS.map(o => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={`rounded-full border px-3 py-1.5 text-[11px] font-bold transition-colors ${
            value === o.id
              ? 'border-[var(--accent-primary)] bg-[rgba(169,137,224,0.12)] text-[var(--accent-deep)]'
              : 'border-[var(--border)] text-[var(--text-muted)] hover:border-[var(--accent-primary)]'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export default function ProductosPage() {
  const [productos, setProductos] = useState<Producto[]>([])
  const [categoriasMap, setCategoriasMap] = useState<Record<string, CategoriaInfo>>({})
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [formModal, setFormModal] = useState(false)
  const [deleteModal, setDeleteModal] = useState(false)
  const [selected, setSelected] = useState<Producto | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [search, setSearch] = useState('')
  const [filtroDisponible, setFiltroDisponible] = useState<'todos' | 'disponible' | 'agotado'>('todos')
  const [page, setPage] = useState(1)
  // Newest first by default: a product she just created shows up on page 1.
  const [sortMode, setSortMode] = useState<SortMode>('recientes')
  const [loadingEdit, setLoadingEdit] = useState(false)
  // Category / brand filter (also opened from Admin → Categorías with ?categoria=<id>).
  const [categoriaFiltro, setCategoriaFiltro] = useState<string | null>(null)
  const [categoriasDeProducto, setCategoriasDeProducto] = useState<Record<string, string[]>>({})

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('categoria')
    if (id && /^[0-9a-f-]{36}$/i.test(id)) setCategoriaFiltro(id)
  }, [])

  const cambiarCategoriaFiltro = (id: string | null) => {
    setCategoriaFiltro(id)
    const url = new URL(window.location.href)
    if (id) url.searchParams.set('categoria', id)
    else url.searchParams.delete('categoria')
    window.history.replaceState(null, '', url.toString())
  }

  const fetchProductos = useCallback(async () => {
    setLoading(true)
    let query = supabase
      .from('productos')
      .select(LIST_COLUMNS)
      .order('created_at', { ascending: false })

    if (filtroDisponible === 'disponible') query = query.eq('agotado', false)
    if (filtroDisponible === 'agotado') query = query.eq('agotado', true)

    const [{ data, error }, { data: cats }, { data: links }] = await Promise.all([
      query,
      supabase.from('categorias').select('id, nombre, padre_id'),
      supabase.from('producto_categorias').select('producto_id, categoria_id'),
    ])
    const byProduct: Record<string, string[]> = {}
    ;(links || []).forEach((r: { producto_id: string; categoria_id: string }) => {
      ;(byProduct[r.producto_id] ??= []).push(r.categoria_id)
    })
    setCategoriasDeProducto(byProduct)

    if (error) {
      toast.error('Error al cargar productos')
      setLoadError(true)
    } else {
      setProductos(data || [])
      const map: Record<string, CategoriaInfo> = {}
      ;(cats || []).forEach((c: { id: string; nombre: string; padre_id: string | null }) => {
        map[c.id] = { nombre: c.nombre, padre_id: c.padre_id ?? null }
      })
      setCategoriasMap(map)
      setLoadError(false)
    }
    setLoading(false)
  }, [filtroDisponible])

  useEffect(() => {
    fetchProductos()
  }, [fetchProductos])

  const productosOrdenados = useMemo(() => {
    const list = [...productos]
    if (sortMode === 'catalogo') {
      list.sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0) || b.created_at.localeCompare(a.created_at))
    } else if (sortMode === 'nombre') {
      list.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }))
    } else {
      list.sort((a, b) => b.created_at.localeCompare(a.created_at))
    }
    return list
  }, [productos, sortMode])

  // Selected category + its subcategories.
  const categoriasSeleccionadas = useMemo(() => {
    if (!categoriaFiltro) return null
    const ids = new Set([categoriaFiltro])
    Object.entries(categoriasMap).forEach(([id, c]) => {
      if (c.padre_id === categoriaFiltro) ids.add(id)
    })
    return ids
  }, [categoriaFiltro, categoriasMap])

  const categoryOptions: CategoryOption[] = useMemo(() => {
    const counts: Record<string, number> = {}
    productos.forEach(p => {
      const ids = new Set([...(p.categoria_id ? [p.categoria_id] : []), ...(categoriasDeProducto[p.id] ?? [])])
      ids.forEach(id => (counts[id] = (counts[id] ?? 0) + 1))
    })
    return Object.entries(categoriasMap).map(([id, c]) => ({ id, nombre: c.nombre, padre_id: c.padre_id, count: counts[id] ?? 0 }))
  }, [productos, categoriasMap, categoriasDeProducto])

  const productosFiltrados = productosOrdenados.filter(p => {
    if (categoriasSeleccionadas) {
      const ids = [...(p.categoria_id ? [p.categoria_id] : []), ...(categoriasDeProducto[p.id] ?? [])]
      if (!ids.some(id => categoriasSeleccionadas.has(id))) return false
    }
    const q = search.trim()
    if (!q) return true
    const fold = (s: string) =>
      s
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
    const needle = fold(q)
    return (
      fold(p.nombre).includes(needle) ||
      (p.sku ? fold(p.sku).includes(needle) : false)
    )
  })

  useEffect(() => {
    setPage(1)
  }, [search, filtroDisponible, sortMode, categoriaFiltro])

  const currentPage = clampPage(page, productosFiltrados.length, ADMIN_TABLE_PAGE_SIZE)

  const productosPaginados = useMemo(
    () => paginateItems(productosFiltrados, currentPage, ADMIN_TABLE_PAGE_SIZE),
    [productosFiltrados, currentPage],
  )

  const abrirCrear = () => {
    setSelected(null)
    setLoadingEdit(false)
    setFormModal(true)
  }
  /** The list has light columns only: load the complete product before editing. */
  const abrirEditar = async (p: Producto) => {
    setSelected(null)
    setLoadingEdit(true)
    setFormModal(true)
    const { data, error } = await supabase
      .from('productos')
      .select('*, categoria:categorias(id, nombre, slug)')
      .eq('id', p.id)
      .maybeSingle()
    if (error || !data) {
      toast.error('No se pudo abrir el producto. Intenta de nuevo.')
      setFormModal(false)
    } else {
      setSelected(data as Producto)
    }
    setLoadingEdit(false)
  }

  const handleEliminar = async () => {
    if (!selected) return
    setDeleting(true)
    const productoId = selected.id

    try {
      // Quitar relaciones primero (FKs bloquean el DELETE del producto).
      const { data: tipos, error: tiposErr } = await supabase
        .from('variacion_tipos')
        .select('id')
        .eq('producto_id', productoId)
      if (tiposErr) throw tiposErr

      const tipoIds = ((tipos || []) as { id: string }[]).map(t => t.id)
      if (tipoIds.length > 0) {
        const { error } = await supabase
          .from('variacion_opciones')
          .delete()
          .in('tipo_id', tipoIds)
        if (error) throw error
      }

      const relatedDeletes = await Promise.all([
        supabase.from('variacion_tipos').delete().eq('producto_id', productoId),
        supabase.from('producto_secciones').delete().eq('producto_id', productoId),
        supabase.from('producto_categorias').delete().eq('producto_id', productoId),
      ])
      const relatedError = relatedDeletes.find(r => r.error)?.error
      if (relatedError) throw relatedError

      // Si el anuncio apunta a este producto, soltar la referencia (no bloquear si falla).
      await supabase
        .from('anuncio_modal')
        .update({ producto_id: null })
        .eq('producto_id', productoId)

      const { error } = await supabase.from('productos').delete().eq('id', productoId)
      if (error) throw error

      // Files are removed only after the product is gone (legacy Supabase URLs are skipped):
      // its photos plus the videos uploaded to R2 (links to TikTok/YouTube are not files).
      const files = [
        ...(selected.imagenes ?? []),
        ...getProductVideos(selected).filter(v => v.tipo === 'archivo').map(v => v.url),
      ]
      if (files.length) {
        await deleteCatalogImages(files).catch(err =>
          console.error('[admin] Eliminar archivos:', err),
        )
      }

      toast.success('Producto eliminado')
      setDeleteModal(false)
      fetchProductos()
    } catch (err) {
      const message =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: string }).message)
          : 'Error al eliminar'
      console.error('[admin] Eliminar producto:', err)
      toast.error(
        message.includes('foreign key') || message.includes('violates')
          ? 'No se pudo eliminar: hay datos relacionados. Intenta de nuevo.'
          : 'Error al eliminar el producto',
      )
    } finally {
      setDeleting(false)
    }
  }

  /** "id:campo" of the toggle that is saving (shows a spinner and blocks double clicks). */
  const [pendingToggle, setPendingToggle] = useState<string | null>(null)

  const toggleAgotado = async (p: Producto) => {
    const key = `${p.id}:agotado`
    if (pendingToggle) return
    setPendingToggle(key)
    const nuevoValor = !p.agotado
    const { error } = await supabase
      .from('productos')
      .update({ agotado: nuevoValor })
      .eq('id', p.id)

    if (error) toast.error('Error al actualizar')
    else {
      toast.success(
        nuevoValor
          ? 'Marcado como agotado — sigue visible, pero no se puede comprar'
          : 'Marcado como disponible',
      )
      await fetchProductos()
    }
    setPendingToggle(null)
  }

  const toggleCatalogo = async (
    p: Producto,
    campo: 'disponible_detal' | 'disponible_mayoreo',
  ) => {
    if (pendingToggle) return
    setPendingToggle(`${p.id}:${campo}`)
    const nuevoValor = !p[campo]
    const detal = campo === 'disponible_detal' ? nuevoValor : p.disponible_detal
    const mayoreo = campo === 'disponible_mayoreo' ? nuevoValor : p.disponible_mayoreo

    const { error } = await supabase
      .from('productos')
      .update({
        [campo]: nuevoValor,
        disponible: detal || mayoreo,
      })
      .eq('id', p.id)

    if (error) toast.error('Error al actualizar')
    else {
      const etiqueta = campo === 'disponible_detal' ? 'Detal' : 'Mayorista'
      toast.success(`${etiqueta} ${nuevoValor ? 'activado' : 'desactivado'}`)
      await fetchProductos()
    }
    setPendingToggle(null)
  }

  const formatPrecio = (precio: number) =>
    new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      minimumFractionDigits: 0,
    }).format(precio)

  /** Nombre de la categoría padre si la categoría del producto es una subcategoría. */
  const getCategoriaPadre = (categoriaId?: string | null): string | null => {
    if (!categoriaId) return null
    const padreId = categoriasMap[categoriaId]?.padre_id
    if (!padreId) return null
    return categoriasMap[padreId]?.nombre ?? null
  }

  const filtroLabels: Record<typeof filtroDisponible, string> = {
    todos: 'Todos',
    disponible: 'Disponibles',
    agotado: 'Agotados',
  }

  return (
    <>
    <div className="hidden min-h-screen bg-[var(--bg-base)] p-6 sm:p-8 lg:p-10 md:block">
      {/* Header */}
      <div className="mb-8 flex flex-col gap-5 border-b border-[rgba(169,137,224,0.16)] pb-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-3 flex items-center gap-3">
            <div className="h-px w-8 bg-[var(--accent-secondary)]" />
            <p className="text-[12px] font-bold text-[var(--accent-deep)]">
              Gestión
            </p>
          </div>
          <h1 className="text-3xl font-semibold tracking-normal text-[var(--text-primary)] sm:text-4xl">
            Productos
          </h1>
          <p className="mt-2 text-[14px] font-medium text-[var(--text-secondary)]">
            Administra el catálogo de la tienda
          </p>
        </div>
        <Button onClick={abrirCrear} size="sm" className="self-start sm:self-auto">
          <Plus size={13} />
          Nuevo producto
        </Button>
      </div>

      <AdminListToolbar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Buscar por nombre o SKU..."
        filters={[
          { id: 'todos' as const, label: 'Todos' },
          { id: 'disponible' as const, label: 'Disponibles' },
          { id: 'agotado' as const, label: 'Agotados' },
        ]}
        activeFilter={filtroDisponible}
        onFilterChange={setFiltroDisponible}
      />

      <CategoryFilter options={categoryOptions} value={categoriaFiltro} onChange={cambiarCategoriaFiltro} />
      <SortChips value={sortMode} onChange={setSortMode} />

      <AdminListMeta
        count={productosFiltrados.length}
        noun="producto"
        search={search || undefined}
        activeFilterLabel={filtroDisponible !== 'todos' ? filtroLabels[filtroDisponible] : undefined}
      />

      {/* Tabla */}
      {loadError && !loading ? (
        <AdminLoadError
          onRetry={fetchProductos}
          title="No se pudieron cargar los productos"
        />
      ) : (
      <AdminTable
        minWidth="1280px"
        footer={
          <AdminTablePagination
            page={currentPage}
            pageSize={ADMIN_TABLE_PAGE_SIZE}
            totalItems={productosFiltrados.length}
            onPageChange={setPage}
          />
        }
      >
        <AdminTableHead>
          <AdminTableHeaderRow>
            <AdminTableTh className="min-w-[6.5rem]">Imagen</AdminTableTh>
            <AdminTableTh className="min-w-[14rem]">Producto</AdminTableTh>
            <AdminTableTh className="min-w-[12rem]">Categoría</AdminTableTh>
            <AdminTableTh className="min-w-[8rem]">Precio detal</AdminTableTh>
            <AdminTableTh className="min-w-[9rem]">Precio mayorista</AdminTableTh>
            <AdminTableTh className="min-w-[8rem]">Estado</AdminTableTh>
            <AdminTableTh className="min-w-[7.5rem]">Destacado</AdminTableTh>
            <AdminTableTh className="min-w-[5.5rem] text-center">Acciones</AdminTableTh>
          </AdminTableHeaderRow>
        </AdminTableHead>
        <AdminTableBody>
          {loading ? (
            Array.from({ length: 6 }).map((_, i) => <AdminTableSkeletonRow key={i} cols={9} />)
          ) : productosFiltrados.length === 0 ? (
            <AdminTableEmpty
              colSpan={9}
              icon={Package}
              title={
                search
                  ? 'No se encontraron productos con esa búsqueda'
                  : filtroDisponible !== 'todos'
                    ? `No hay productos ${filtroLabels[filtroDisponible].toLowerCase()}`
                    : 'Aún no hay productos en el catálogo'
              }
              description={
                search || filtroDisponible !== 'todos'
                  ? 'Prueba con otros filtros o términos de búsqueda'
                  : 'Crea el primer producto para empezar a vender'
              }
              action={
                !search && filtroDisponible === 'todos' ? (
                  <Button onClick={abrirCrear} size="sm" className="">
                    <Plus size={13} />
                    Crear producto
                  </Button>
                ) : undefined
              }
            />
          ) : (
            productosPaginados.map((p, i) => (
              <AdminTableRow key={p.id} index={i}>
                <AdminTableTd>
                  <AdminTableImage src={p.imagenes?.[0]} alt={p.nombre} />
                </AdminTableTd>

                <AdminTableTd>
                  <AdminTablePrimary
                    title={p.nombre}
                    subtitle={p.sku ? `SKU · ${p.sku}` : undefined}
                  />
                </AdminTableTd>

                <AdminTableTd>
                  {p.categoria ? (
                    <AdminTableCategory
                      name={p.categoria.nombre}
                      parent={getCategoriaPadre(p.categoria.id)}
                    />
                  ) : (
                    <AdminTableCategoryEmpty />
                  )}
                </AdminTableTd>


                <AdminTableTd>
                  <AdminTablePrice
                    value={formatPrecio(p.precio)}
                    previous={p.precio_antes ? formatPrecio(p.precio_antes) : null}
                    tone="detal"
                  />
                </AdminTableTd>

                <AdminTableTd>
                  {p.precio_mayoreo != null ? (
                    <AdminTablePrice
                      value={formatPrecio(p.precio_mayoreo)}
                      previous={
                        p.precio_antes_mayoreo ? formatPrecio(p.precio_antes_mayoreo) : null
                      }
                      tone="mayoreo"
                    />
                  ) : (
                    <AdminTablePrice value="—" tone="muted" />
                  )}
                </AdminTableTd>

                <AdminTableTd>
                  <div className="flex flex-col gap-1.5">
                    <CatalogToggle
                      label="Detal"
                      active={p.disponible_detal}
                      tone="detal"
                      loading={pendingToggle === `${p.id}:disponible_detal`}
                      onClick={() => toggleCatalogo(p, 'disponible_detal')}
                    />
                    <CatalogToggle
                      label="Mayorista"
                      active={p.disponible_mayoreo}
                      tone="mayoreo"
                      loading={pendingToggle === `${p.id}:disponible_mayoreo`}
                      onClick={() => toggleCatalogo(p, 'disponible_mayoreo')}
                    />
                    <CatalogToggle
                      label="Agotado"
                      active={Boolean(p.agotado)}
                      tone="agotado"
                      loading={pendingToggle === `${p.id}:agotado`}
                      onClick={() => toggleAgotado(p)}
                      title={
                        p.agotado
                          ? 'Agotado: visible pero no se puede comprar — click para marcar disponible'
                          : 'Click para marcar como agotado (seguirá visible en el catálogo)'
                      }
                    />
                  </div>
                </AdminTableTd>

                <AdminTableTd>
                  {p.destacado ? (
                    <AdminTableStatus
                      label="Destacado"
                      icon={Star}
                      variant="gold"
                      iconClassName="fill-[var(--accent-secondary)]"
                    />
                  ) : (
                    <span className="text-[11px] font-light text-[var(--text-faint)]">—</span>
                  )}
                </AdminTableTd>

                <AdminTableTd className="text-center">
                  <AdminTableActions
                    onEdit={() => void abrirEditar(p)}
                    onDelete={() => {
                      setSelected(p)
                      setDeleteModal(true)
                    }}
                  />
                </AdminTableTd>
              </AdminTableRow>
            ))
          )}
        </AdminTableBody>
      </AdminTable>
      )}
    </div>

    <div className="mobile-admin-page px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] md:hidden">
      <p className="mb-4 text-[12px] font-light text-[var(--text-muted)]">
        Administra el catálogo de la tienda
      </p>

      <MobileAdminToolbar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Buscar por nombre o SKU..."
        filters={[
          { id: 'todos' as const, label: 'Todos' },
          { id: 'disponible' as const, label: 'Disponibles' },
          { id: 'agotado' as const, label: 'Agotados' },
        ]}
        activeFilter={filtroDisponible}
        onFilterChange={setFiltroDisponible}
      />

      <CategoryFilter options={categoryOptions} value={categoriaFiltro} onChange={cambiarCategoriaFiltro} />
      <SortChips value={sortMode} onChange={setSortMode} />

      <p className="mb-3 text-[11px] text-[var(--text-subtle)]">
        {productosFiltrados.length} producto{productosFiltrados.length !== 1 ? 's' : ''}
        {search ? ` · "${search}"` : ''}
        {filtroDisponible !== 'todos' ? ` · ${filtroLabels[filtroDisponible]}` : ''}
      </p>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-32 animate-pulse rounded-xl bg-[var(--bg-card)]" />
          ))}
        </div>
      ) : loadError ? (
        <AdminLoadError
          onRetry={fetchProductos}
          title="No se pudieron cargar los productos"
        />
      ) : productosFiltrados.length === 0 ? (
        <MobileEmptyState
          icon={Package}
          title={
            search
              ? 'No se encontraron productos'
              : filtroDisponible !== 'todos'
                ? `No hay productos ${filtroLabels[filtroDisponible].toLowerCase()}`
                : 'Aún no hay productos'
          }
          description={
            search || filtroDisponible !== 'todos'
              ? 'Prueba con otros filtros'
              : 'Crea el primer producto para empezar'
          }
          action={
            !search && filtroDisponible === 'todos' ? (
              <Button onClick={abrirCrear} size="sm">
                <Plus size={13} />
                Crear producto
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-3">
          {productosPaginados.map(p => (
            <MobileProductCard
              key={p.id}
              producto={p}
              formatPrecio={formatPrecio}
              parentCategoria={getCategoriaPadre(p.categoria?.id)}
              onEdit={() => void abrirEditar(p)}
              onDelete={() => {
                setSelected(p)
                setDeleteModal(true)
              }}
              onToggleAgotado={() => toggleAgotado(p)}
              togglingAgotado={pendingToggle === `${p.id}:agotado`}
            />
          ))}
        </div>
      )}

      <AdminTablePagination
        page={currentPage}
        pageSize={ADMIN_TABLE_PAGE_SIZE}
        totalItems={productosFiltrados.length}
        onPageChange={setPage}
        compact
      />

      <button
        type="button"
        onClick={abrirCrear}
        className="mobile-admin-fab fixed z-40 flex h-14 w-14 items-center justify-center rounded-full border border-[rgba(169,137,224,0.45)] bg-[var(--accent-secondary)] text-[var(--bg-base)] shadow-lg md:hidden"
        aria-label="Nuevo producto"
      >
        <Plus size={22} strokeWidth={1.75} />
      </button>
    </div>

      <Modal
        open={formModal}
        onClose={() => setFormModal(false)}
        title={selected || loadingEdit ? 'Editar producto' : 'Nuevo producto'}
        size="xl"
      >
        {loadingEdit ? (
          <div className="space-y-4" aria-busy="true">
            <span role="status" className="sr-only">Cargando producto…</span>
            {[56, 160, 120, 90].map((h, i) => (
              <div key={i} style={{ height: h }} className="animate-pulse rounded-xl bg-[var(--bg-muted)]" />
            ))}
          </div>
        ) : (
        <ProductForm
          key={selected?.id ?? 'new'}
          producto={selected}
          onSuccess={() => {
            setFormModal(false)
            fetchProductos()
          }}
          onCancel={() => setFormModal(false)}
        />
        )}
      </Modal>

      <Modal open={deleteModal} onClose={() => setDeleteModal(false)} title="Eliminar producto" size="sm">
        <div className="space-y-5">
          <p className="text-[13px] font-light leading-relaxed text-[var(--text-secondary)]">
            ¿Estás seguro de eliminar{' '}
            <span className="text-[var(--accent-secondary)]">{selected?.nombre}</span>? También se eliminarán todas
            sus imágenes. Esta acción no se puede deshacer.
          </p>
          <div className="flex gap-3">
            <Button variant="outline" onClick={() => setDeleteModal(false)} fullWidth>
              Cancelar
            </Button>
            <Button variant="danger" onClick={handleEliminar} loading={deleting} fullWidth>
              Eliminar
            </Button>
          </div>
        </div>
      </Modal>
    </>
  )
}

type CatalogToggleTone = 'detal' | 'mayoreo' | 'agotado'

const CATALOG_TOGGLE_STYLES: Record<CatalogToggleTone, string> = {
  agotado:
    'border-[rgba(248,113,113,0.4)] bg-[rgba(248,113,113,0.1)] text-red-400 shadow-[0_0_0_1px_rgba(248,113,113,0.06),inset_0_1px_0_rgba(248,113,113,0.12)]',
  detal:
    'border-[rgba(52,211,153,0.35)] bg-[rgba(52,211,153,0.1)] text-emerald-400 shadow-[0_0_0_1px_rgba(52,211,153,0.06),inset_0_1px_0_rgba(52,211,153,0.12)]',
  mayoreo:
    'border-[rgba(96,165,250,0.35)] bg-[rgba(96,165,250,0.1)] text-blue-400 shadow-[0_0_0_1px_rgba(96,165,250,0.06),inset_0_1px_0_rgba(96,165,250,0.12)]',
}

function CatalogToggle({
  label,
  active,
  tone,
  onClick,
  loading = false,
  title,
}: {
  label: string
  active: boolean
  tone: CatalogToggleTone
  onClick: () => void
  loading?: boolean
  title?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      aria-busy={loading}
      title={
        title ??
        (active
          ? `Visible en ${label.toLowerCase()} — click para ocultar`
          : `Oculto en ${label.toLowerCase()} — click para mostrar`)
      }
      aria-pressed={active}
      className={`relative inline-flex w-[5rem] items-center justify-center rounded-full disabled:cursor-wait border px-2.5 py-1 text-[10px] font-light uppercase tracking-[1.2px] transition-all duration-200 ${
        active
          ? CATALOG_TOGGLE_STYLES[tone]
          : 'border-[var(--border-subtle)] bg-transparent text-[var(--text-faint)] hover:border-[rgba(248,246,241,0.18)] hover:text-[var(--text-muted)]'
      }`}
    >
      <span className={loading ? 'invisible' : undefined}>{label}</span>
      {loading ? (
        <Loader2 size={11} className="absolute animate-spin" aria-hidden />
      ) : null}
    </button>
  )
}
