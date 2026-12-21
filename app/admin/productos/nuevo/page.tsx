'use client';

// Fase 7. Alta de productos con Supabase Storage; conserva el flujo existente de imágenes y publicación.
import { useState, useEffect } from 'react';
import { supabase } from '@/app/lib/supabase';
import { useRouter } from 'next/navigation';
import {
  Upload,
  Loader2,
  Tag,
  ArrowLeft,
  X,
  Palette,
  Hash,
  DollarSign,
  List,
  Ruler,
  Plus,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { uploadConReintento, limpiarImagenesProducto } from '@/app/lib/upload-with-retry';
import type { ImagenLocal } from '@/app/lib/image-helper';
import { prepararImagenesProducto, validarImagenesProducto } from '@/app/lib/product-image-client';
import { slugify } from '@/app/lib/utils';
import CrearCategoriaInline, { agregarCategoria } from '@/components/admin/CrearCategoriaInline';
import {
  camposSoloCatalogo,
  SoloCatalogoSelector,
  useSoloCatalogoDisponible,
} from '@/components/admin/SoloCatalogo';

/** Agrega una categoría recién creada a la lista del selector, en orden alfabético */

export default function NuevoProductoPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  // Estados para imágenes
  const [archivosImagenes, setArchivosImagenes] = useState<File[]>([]);
  const [previsualizaciones, setPrevisualizaciones] = useState<string[]>([]);

  // Estados para colores y tallas
  const [coloresDB, setColoresDB] = useState<any[]>([]);
  const [tallasDB, setTallasDB] = useState<any[]>([]);
  const [categoriasDB, setCategoriasDB] = useState<any[]>([]);
  const [colorSeleccionado, setColorSeleccionado] = useState<string>('');
  const [stocksPorTalla, setStocksPorTalla] = useState<{ [key: string]: number }>({});

  const [formData, setFormData] = useState({
    nombre: '',
    descripcion: '',
    precio: '',
    categoria: '',
    grupo_id: '',
    destacado_home: false,
    solo_catalogo: false,
  });
  const soloCatalogoDisponible = useSoloCatalogoDisponible();

  useEffect(() => {
    const fetchDatos = async () => {
      const { data: colores } = await supabase
        .from('colores')
        .select('*')
        .eq('activo', true)
        .order('nombre');
      if (colores) setColoresDB(colores);

      const { data: tallas } = await supabase.from('tallas').select('*').order('orden');
      if (tallas) setTallasDB(tallas);

      const { data: categorias, error: catError } = await supabase
        .from('categorias')
        .select('*')
        .order('nombre');
      if (categorias && !catError) {
        setCategoriasDB(categorias);
      } else {
        // Fallback en caso de que la tabla no exista o este vacia
        setCategoriasDB([
          { id: 'conjuntos', nombre: 'Conjuntos' },
          { id: 'bodys', nombre: 'Bodys' },
          { id: 'brasieres', nombre: 'Brasieres' },
          { id: 'pantis', nombre: 'Pantis' },
          { id: 'pijamas', nombre: 'Pijamas' },
          { id: 'baby-dolls', nombre: 'Baby-dolls' },
          { id: 'batas', nombre: 'Batas' },
          { id: 'accesorios', nombre: 'Accesorios / Ligas' },
          { id: 'cuidado', nombre: 'Cuidado Corporal' },
        ]);
      }
    };
    fetchDatos();
  }, []);

  const resetFormulario = () => {
    setFormData({
      nombre: '',
      descripcion: '',
      precio: '',
      categoria: '',
      grupo_id: '',
      destacado_home: false,
      solo_catalogo: false,
    });
    setArchivosImagenes([]);
    setPrevisualizaciones([]);
    setColorSeleccionado('');
    setStocksPorTalla({});
  };

  // Nueva talla arranca con stock 0 para evitar crear inventario fantasma si el
  // admin se olvida de ajustar el campo tras activar la talla.
  const handleTallaToggle = (id: string) => {
    setStocksPorTalla((prev) => {
      const newStocks = { ...prev };
      if (id in newStocks) {
        delete newStocks[id];
      } else {
        newStocks[id] = 0;
      }
      return newStocks;
    });
  };

  const handleStockChange = (id: string, value: string) => {
    if (value === '') {
      setStocksPorTalla((prev) => ({ ...prev, [id]: '' as any }));
      return;
    }
    const val = parseInt(value, 10);
    if (!isNaN(val)) {
      setStocksPorTalla((prev) => ({ ...prev, [id]: val }));
    }
  };

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const files = Array.from(input.files || []);
    if (!files.length || loading) return;
    setLoading(true);
    toast.loading('Preparando fotos...', { id: 'img-opt' });
    try {
      const optimizedFiles = await prepararImagenesProducto(files, archivosImagenes);
      setArchivosImagenes((prev) => [...prev, ...optimizedFiles]);
      const nuevasPrev = optimizedFiles.map((file) => URL.createObjectURL(file));
      setPrevisualizaciones((prev) => [...prev, ...nuevasPrev]);
      toast.success('Imágenes listas', { id: 'img-opt' });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudieron preparar las fotos.', {
        id: 'img-opt',
        duration: 7000,
      });
    } finally {
      input.value = '';
      setLoading(false);
    }
  };

  const quitarImagen = (index: number) => {
    // Liberar memoria del navegador
    if (previsualizaciones[index]) {
      URL.revokeObjectURL(previsualizaciones[index]);
    }
    setArchivosImagenes((prev) => prev.filter((_, i) => i !== index));
    setPrevisualizaciones((prev) => prev.filter((_, i) => i !== index));
  };

  /**
   * Alta: insert mínimo en `productos` para obtener id → /api/upload con ese id → update con imagenes_locales.
   * Guarda color y tallas antes de subir; publica solo cuando las referencias quedan listas.
   *
   * Si el upload falla DESPUÉS de que el producto ya fue insertado en Supabase, no tiramos
   * error genérico (el usuario podría volver a hacer submit y crear un duplicado). En su lugar
   * redirigimos al formulario de edición del producto recién creado para que añada las imágenes allí.
   */
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (archivosImagenes.length === 0) {
      toast.error('¡Sube al menos una foto!');
      return;
    }
    if (!colorSeleccionado) {
      toast.error('¡Selecciona un color para esta variante!');
      return;
    }
    if (Object.keys(stocksPorTalla).length === 0) {
      toast.error('¡Selecciona al menos una talla!');
      return;
    }

    setLoading(true);

    // Guardamos el id del producto recién creado; si falla algo posterior
    // redirigimos a editar en vez de lanzar un error que provoque re-submit duplicado.
    let productoRecienCreado: string | null = null;
    let imagenesSubidas: ImagenLocal[] = [];

    try {
      // Validar límites reales antes del INSERT: un problema de fotos no debe crear un borrador.
      await validarImagenesProducto(archivosImagenes);
      const stockTotal = Object.values(stocksPorTalla).reduce(
        (a, b) => Number(a) + Number(b || 0),
        0,
      );

      const { data: nuevoProducto, error: dbError } = await supabase
        .from('productos')
        .insert([
          {
            nombre: formData.nombre,
            descripcion: formData.descripcion,
            precio: Math.round(parseFloat(formData.precio)),
            stock: stockTotal,
            categoria: formData.categoria,
            grupo_id: formData.grupo_id.trim() || null,
            destacado_home: formData.destacado_home,
            ...camposSoloCatalogo({ disponible: soloCatalogoDisponible, solo: false }),
            // Una subida fallida nunca debe publicar un producto incompleto.
            activo: false,
            imagenes_urls: [],
            imagenes_locales: [],
          },
        ])
        .select()
        .single();

      if (dbError) throw dbError;

      productoRecienCreado = String(nuevoProducto.id);

      // --- Color ---
      const { error: colorError } = await supabase
        .from('producto_colores')
        .insert([{ producto_id: nuevoProducto.id, color_id: colorSeleccionado }]);

      if (colorError) throw colorError;

      // --- Tallas (talla_id como entero para coincidir con el tipo de la columna) ---
      const insertTallas = Object.entries(stocksPorTalla).map(([tallaId, stockVal]) => ({
        producto_id: nuevoProducto.id,
        talla_id: parseInt(tallaId, 10),
        stock_talla: Number(stockVal || 0),
      }));

      const { error: tallasError } = await supabase.from('producto_tallas').insert(insertTallas);

      if (tallasError) throw tallasError;

      // Los bytes van únicamente al disco; Supabase almacena las rutas públicas.
      const fd = new FormData();
      fd.append('nombre_producto', formData.nombre);
      fd.append('producto_id', productoRecienCreado);
      fd.append('indice_inicio', '1');
      archivosImagenes.forEach((file) => fd.append('files', file));
      const { ok, json } = await uploadConReintento(fd);
      if (!ok || !json.success || !json.imagenes_locales?.length) {
        throw new Error(json.error || 'El servidor no devolvió las imágenes subidas');
      }
      imagenesSubidas = json.imagenes_locales;
      const { error: referenciasError } = await supabase
        .from('productos')
        .update({
          imagenes_locales: imagenesSubidas,
          imagenes_urls: [],
          activo: !formData.solo_catalogo,
          ...camposSoloCatalogo({
            disponible: soloCatalogoDisponible,
            solo: formData.solo_catalogo,
          }),
        })
        .eq('id', nuevoProducto.id)
        .select('id')
        .single();
      if (referenciasError) {
        console.error('[nuevo producto] Error al guardar referencias:', referenciasError);
        throw new Error(
          'Las fotos se subieron al disco, pero no se pudieron guardar sus referencias: ' +
            referenciasError.message,
        );
      }

      try {
        const productPath = `/productos/${slugify(formData.nombre.trim())}-${nuevoProducto.id}`;
        await fetch('/api/admin/revalidate-display', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ productPath }),
        });
      } catch (revErr) {
        console.warn('[nuevo producto] revalidate-display:', revErr);
      }

      toast.success('¡Producto publicado con éxito! Formulario listo para el siguiente.', {
        duration: 4000,
      });
      resetFormulario();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error: any) {
      console.error('[nuevo producto] Error al completar el producto:', error);
      // Si el producto ya fue creado, redirigir a edición en lugar de dejar el formulario
      // en estado que permita un segundo submit (y un duplicado).
      if (productoRecienCreado) {
        // Ante un fallo, solo descartar esta subida. La API conserva fotos ya referenciadas.
        try {
          await limpiarImagenesProducto(productoRecienCreado, imagenesSubidas);
        } catch (cleanupError) {
          console.warn('[nuevo producto] Limpieza pendiente:', cleanupError);
        }
        toast.error(
          `Producto ${productoRecienCreado}: ${error.message || 'Error desconocido'}. Revisa el borrador en edición.`,
          { duration: 5000 },
        );
        router.push(`/admin/productos/editar/${productoRecienCreado}`);
      } else {
        toast.error(error.message || 'Error al publicar');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-cream p-4 md:p-8 text-ink">
      <div className="max-w-2xl mx-auto">
        <button
          onClick={() => router.push('/admin')}
          className="flex items-center gap-3 mb-6 group"
        >
          <div className="p-2 bg-white rounded-full shadow-sm group-hover:shadow-md transition-all">
            <ArrowLeft size={18} />
          </div>
          <span className="text-[12px] font-black uppercase tracking-widest opacity-50">
            Volver al Panel
          </span>
        </button>

        <div className="bg-white rounded-[2.5rem] p-8 md:p-12 shadow-sm border border-ink/5">
          <h1 className="text-3xl font-black font-display mb-8 text-ink">Nuevo Producto</h1>

          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="space-y-3">
              <label className="text-[12px] font-black uppercase tracking-widest opacity-40 ml-2">
                Fotos del Producto
              </label>
              <div className="grid grid-cols-3 gap-4">
                {previsualizaciones.map((url, i) => (
                  <div
                    key={i}
                    className="relative aspect-square rounded-2xl overflow-hidden border border-[#4a1d44]/10"
                  >
                    <img src={url} className="w-full h-full object-cover" alt="Preview" />
                    <button
                      type="button"
                      onClick={() => quitarImagen(i)}
                      className="absolute top-1 right-1 bg-red-500 text-white rounded-full p-1 shadow-lg hover:scale-110 transition-transform"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
                <label className="aspect-square rounded-2xl border-2 border-dashed border-[#4a1d44]/20 flex flex-col items-center justify-center cursor-pointer hover:bg-[#fdf8f6] transition-colors">
                  <Upload size={24} className="opacity-30" />
                  <span className="text-[12px] font-bold mt-2 uppercase">Añadir</span>
                  <input
                    type="file"
                    multiple
                    accept="image/*"
                    disabled={loading}
                    onChange={handleImageChange}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-[12px] font-black uppercase tracking-widest text-pink-600 ml-2">
                  ID de Grupo (Agrupar colores)
                </label>
                <div className="relative">
                  <Hash className="absolute left-4 top-1/2 -translate-y-1/2 opacity-20" size={18} />
                  <input
                    type="text"
                    className="w-full pl-12 pr-4 py-3.5 bg-[#fdf8f6] rounded-2xl outline-none text-sm border border-pink-100 focus:border-pink-300 transition-colors"
                    placeholder="Ej: conjunto-seda"
                    value={formData.grupo_id}
                    onChange={(e) => setFormData({ ...formData, grupo_id: e.target.value })}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-[12px] font-black uppercase tracking-widest opacity-40 ml-2">
                  Color
                </label>
                <div className="relative">
                  <Palette
                    className="absolute left-4 top-1/2 -translate-y-1/2 opacity-20"
                    size={18}
                  />
                  <select
                    required
                    className="w-full pl-12 pr-4 py-3.5 bg-[#fdf8f6] rounded-2xl outline-none text-sm appearance-none cursor-pointer border border-transparent focus:border-[#4a1d44]/10 transition-colors"
                    value={colorSeleccionado}
                    onChange={(e) => setColorSeleccionado(e.target.value)}
                  >
                    <option value="">Elegir color...</option>
                    {coloresDB.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {soloCatalogoDisponible && (
              <SoloCatalogoSelector
                solo={formData.solo_catalogo}
                onChange={(solo) => setFormData((prev) => ({ ...prev, solo_catalogo: solo }))}
              />
            )}

            {/* Destacar en la home solo aplica a lo que se vende en la tienda */}
            {!formData.solo_catalogo && (
              <div className="space-y-2">
                <label className="text-[12px] font-black uppercase tracking-widest opacity-40 ml-2">
                  ¿Producto destacado?
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setFormData((prev) => ({ ...prev, destacado_home: !prev.destacado_home }))
                  }
                  className="w-full flex items-center justify-between bg-[#fdf8f6] border border-[#4a1d44]/10 rounded-2xl px-4 py-3.5"
                  aria-pressed={formData.destacado_home}
                >
                  <span className="text-sm font-bold text-[#4a1d44]">
                    {formData.destacado_home ? 'Sí, mostrar como destacado' : 'No destacado'}
                  </span>
                  <span
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                      formData.destacado_home ? 'bg-[#4a1d44]' : 'bg-[#4a1d44]/20'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                        formData.destacado_home ? 'translate-x-5' : 'translate-x-1'
                      }`}
                    />
                  </span>
                </button>
              </div>
            )}

            <div className="space-y-4">
              <label className="text-[12px] font-black uppercase tracking-widest opacity-40 ml-2 flex items-center gap-2">
                <Ruler size={14} /> Gestión de Inventario por Talla
              </label>

              <div className="grid grid-cols-1 gap-3">
                {tallasDB.map((t) => {
                  const isSelected = t.id.toString() in stocksPorTalla;
                  return (
                    <div
                      key={t.id}
                      className={`flex items-center justify-between p-3 rounded-2xl border transition-all ${isSelected ? 'bg-[#4a1d44]/5 border-[#4a1d44]/20' : 'bg-white border-[#4a1d44]/5'}`}
                    >
                      <button
                        type="button"
                        onClick={() => handleTallaToggle(t.id.toString())}
                        className={`flex items-center gap-3 font-bold text-sm ${isSelected ? 'text-[#4a1d44]' : 'text-[#4a1d44]/40'}`}
                      >
                        <div
                          className={`w-5 h-5 rounded-md border flex items-center justify-center transition-all ${isSelected ? 'bg-[#4a1d44] border-[#4a1d44]' : 'border-[#4a1d44]/20'}`}
                        >
                          {isSelected && <Plus size={12} className="text-white" />}
                        </div>
                        Talla {t.nombre}
                      </button>

                      {isSelected && (
                        <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-xl border border-[#4a1d44]/10 shadow-sm">
                          <Hash size={12} className="opacity-30" />
                          <span className="text-[12px] font-bold uppercase opacity-40">Stock:</span>
                          <input
                            type="number"
                            min="0"
                            value={stocksPorTalla[t.id.toString()]}
                            onChange={(e) => handleStockChange(t.id.toString(), e.target.value)}
                            className="w-12 bg-transparent outline-none font-black text-sm text-[#4a1d44]"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-[12px] font-black uppercase tracking-widest opacity-40 ml-2">
                Nombre del Producto
              </label>
              <div className="relative">
                <Tag className="absolute left-4 top-1/2 -translate-y-1/2 opacity-20" size={18} />
                <input
                  required
                  type="text"
                  className="w-full pl-12 pr-4 py-3.5 bg-[#fdf8f6] rounded-2xl outline-none text-sm"
                  placeholder="Ej: Conjunto Encaje Rojo"
                  value={formData.nombre}
                  onChange={(e) => setFormData({ ...formData, nombre: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-[12px] font-black uppercase tracking-widest opacity-40 ml-2">
                  Precio
                </label>
                <div className="relative">
                  <DollarSign
                    className="absolute left-4 top-1/2 -translate-y-1/2 opacity-20"
                    size={18}
                  />
                  <input
                    required
                    type="number"
                    className="w-full pl-12 pr-4 py-3.5 bg-[#fdf8f6] rounded-2xl outline-none text-sm"
                    placeholder="0.00"
                    value={formData.precio}
                    onChange={(e) => setFormData({ ...formData, precio: e.target.value })}
                    onWheel={(e) => e.currentTarget.blur()}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-[12px] font-black uppercase tracking-widest opacity-40 ml-2">
                  Categoría
                </label>
                <div className="relative">
                  <List className="absolute left-4 top-1/2 -translate-y-1/2 opacity-20" size={18} />
                  <select
                    required
                    className="w-full pl-12 pr-4 py-3.5 bg-[#fdf8f6] rounded-2xl outline-none text-sm appearance-none cursor-pointer"
                    value={formData.categoria}
                    onChange={(e) => setFormData({ ...formData, categoria: e.target.value })}
                  >
                    <option value="">Seleccionar...</option>
                    {categoriasDB.map((cat) => (
                      <option key={cat.id || cat.nombre} value={cat.nombre}>
                        {cat.nombre}
                      </option>
                    ))}
                  </select>
                </div>
                <CrearCategoriaInline
                  onCreada={(c) => {
                    setCategoriasDB((prev) => agregarCategoria(prev, c));
                    setFormData((prev) => ({ ...prev, categoria: c.nombre }));
                  }}
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-[12px] font-black uppercase tracking-widest opacity-40 ml-2">
                Descripción
              </label>
              <textarea
                required
                className="w-full px-4 py-3.5 bg-[#fdf8f6] rounded-2xl outline-none text-sm min-h-[120px] resize-none border border-transparent focus:border-[#4a1d44]/10 transition-colors"
                placeholder="Describe los detalles de la prenda..."
                value={formData.descripcion}
                onChange={(e) => setFormData({ ...formData, descripcion: e.target.value })}
              />
            </div>

            <button
              disabled={loading}
              className="w-full bg-[#4a1d44] text-white py-4 rounded-2xl font-bold flex items-center justify-center gap-3 hover:bg-[#5d2555] transition-all disabled:opacity-50 shadow-lg shadow-[#4a1d44]/20"
            >
              {loading ? <Loader2 className="animate-spin" /> : 'Publicar Producto'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
