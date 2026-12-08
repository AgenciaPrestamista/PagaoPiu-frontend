import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';

// Colores de la cartera (definidos por negocio):
// ROJO = moroso, AMARILLO = vence hoy, VERDE = vence esta semana, NEGRO = ya pagado.
const SEMAFORO = {
  ROJO: { etiqueta: 'Moroso', fila: 'bg-red-50/70 text-red-700', punto: 'bg-red-600' },
  AMARILLO: { etiqueta: 'Vence hoy', fila: 'bg-yellow-50 text-yellow-800', punto: 'bg-yellow-400' },
  VERDE: { etiqueta: 'Vence esta semana', fila: 'bg-green-50/70 text-green-700', punto: 'bg-green-600' },
  NEGRO: { etiqueta: 'Pagado', fila: 'text-black', punto: 'bg-black' },
  NINGUNO: { etiqueta: 'Al día', fila: 'text-[#6E625B]', punto: 'bg-stone-300' },
};

const ORDEN = { ROJO: 0, AMARILLO: 1, VERDE: 2, NINGUNO: 3, NEGRO: 4 };

const ESTADOS_BUSQUEDA = ['', 'VIGENTE', 'MOROSO', 'CANCELADO', 'EXTRAJUDICIAL', 'EN_ESPERA', 'ANULADO'];

const moneda = (v) => `S/ ${Number(v || 0).toFixed(2)}`;
const fecha = (iso) => (iso ? iso.split('-').reverse().join('/') : '—');

export default function CarteraPrestamos({ usuario, onCobrar }) {
  const [prestamos, setPrestamos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [documento, setDocumento] = useState('');
  const [estado, setEstado] = useState('');
  const [todasSucursales, setTodasSucursales] = useState(false);
  const [modoBusqueda, setModoBusqueda] = useState(false);
  // Solo la última consulta actualiza la tabla (evita que una respuesta lenta pise a una más reciente)
  const ultimaConsulta = useRef(0);

  const cargar = async (filtros = {}) => {
    const consulta = ++ultimaConsulta.current;
    setCargando(true);
    setError('');
    try {
      const data = await api.prestamo.cartera(filtros);
      if (consulta === ultimaConsulta.current) setPrestamos(data || []);
    } catch (err) {
      if (consulta === ultimaConsulta.current) {
        setError(err.message || 'No fue posible cargar la cartera');
        setPrestamos([]);
      }
    } finally {
      if (consulta === ultimaConsulta.current) setCargando(false);
    }
  };

  useEffect(() => {
    cargar();
  }, []);

  const handleBuscar = (e) => {
    e.preventDefault();
    const doc = documento.trim();
    if (doc && !/^\d{8}$|^\d{11}$/.test(doc)) {
      setError('El documento debe tener 8 dígitos (DNI) u 11 dígitos (RUC).');
      setPrestamos([]);
      return;
    }
    setModoBusqueda(Boolean(doc || estado || todasSucursales));
    cargar({ documento: doc, estado, todasSucursales });
  };

  const handleLimpiar = () => {
    setDocumento('');
    setEstado('');
    setTodasSucursales(false);
    setModoBusqueda(false);
    cargar();
  };

  const ordenados = useMemo(
    () =>
      [...prestamos].sort((a, b) => {
        const pa = ORDEN[a.semaforo] ?? 9;
        const pb = ORDEN[b.semaforo] ?? 9;
        if (pa !== pb) return pa - pb;
        return (a.proximoVencimiento || '9999').localeCompare(b.proximoVencimiento || '9999');
      }),
    [prestamos]
  );

  const conteo = useMemo(() => {
    const c = { ROJO: 0, AMARILLO: 0, VERDE: 0, NEGRO: 0 };
    prestamos.forEach((p) => {
      if (c[p.semaforo] !== undefined) c[p.semaforo] += 1;
    });
    return c;
  }, [prestamos]);

  return (
    <div className="max-w-6xl mx-auto px-6 py-8">
      {/* Encabezado */}
      <div className="mb-6 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <span className="text-[11px] font-semibold text-[#6E625B] uppercase tracking-wider block">
            Cartera de la agencia
          </span>
          <h1 className="text-xl font-bold tracking-tight text-[#2A2220] mt-0.5">
            {modoBusqueda ? 'Resultado de la búsqueda' : `Préstamos de la agencia ${usuario?.sucursalNombre || ''}`}
          </h1>
          <p className="text-xs text-[#6E625B] mt-0.5">
            {modoBusqueda
              ? 'Incluye préstamos cancelados, extrajudiciales o de otras agencias según el filtro aplicado.'
              : 'Vigentes con cuota en el mes actual y morosos. Los cancelados, extrajudiciales y de otras agencias se consultan con la búsqueda.'}
          </p>
        </div>

        {/* Leyenda de colores */}
        <ul className="flex flex-wrap gap-2 text-[11px]" aria-label="Leyenda de colores">
          {['ROJO', 'AMARILLO', 'VERDE', 'NEGRO'].map((k) => (
            <li key={k} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#E3D3C2] bg-white">
              <span className={`w-2.5 h-2.5 rounded-full ${SEMAFORO[k].punto}`} aria-hidden="true"></span>
              <span className="text-[#2A2220] font-medium">{SEMAFORO[k].etiqueta}</span>
              <span className="font-mono text-[#6E625B]">{conteo[k]}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Búsqueda */}
      <form
        onSubmit={handleBuscar}
        className="bg-white rounded-xl border border-[#E3D3C2] p-4 mb-5 shadow-2xs flex flex-col md:flex-row gap-3 md:items-center"
      >
        <div className="flex-1 relative">
          <label htmlFor="cartera-documento" className="sr-only">DNI o RUC del cliente</label>
          <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-stone-400">
            <i className="bi bi-search text-xs"></i>
          </span>
          <input
            id="cartera-documento"
            type="text"
            inputMode="numeric"
            placeholder="DNI o RUC del cliente (busca en todas las agencias)"
            value={documento}
            onChange={(e) => setDocumento(e.target.value.replace(/\D/g, '').slice(0, 11))}
            className="w-full h-10 pl-8 pr-3 text-xs rounded-lg border border-stone-300 bg-white text-[#1F1B1A] placeholder:text-stone-400 focus:outline-none focus:border-[#752F17] transition font-mono"
          />
        </div>

        <label className="flex items-center gap-2 text-xs text-[#2A2220]">
          <span className="text-[#6E625B]">Estado</span>
          <select
            value={estado}
            onChange={(e) => setEstado(e.target.value)}
            className="h-10 px-2 text-xs rounded-lg border border-stone-300 bg-white focus:outline-none focus:border-[#752F17]"
          >
            {ESTADOS_BUSQUEDA.map((e) => (
              <option key={e} value={e}>{e ? e.replace('_', ' ') : 'Cartera del mes'}</option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-2 text-xs text-[#2A2220] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={todasSucursales}
            onChange={(e) => setTodasSucursales(e.target.checked)}
            className="accent-[#752F17]"
          />
          Todas las agencias
        </label>

        <div className="flex gap-2">
          <button
            type="submit"
            disabled={cargando}
            className="h-10 px-4 text-xs font-semibold rounded-lg bg-[#752F17] hover:bg-[#5C220E] text-white transition disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5"
          >
            <i className="bi bi-search text-xs"></i>
            Buscar
          </button>
          {modoBusqueda && (
            <button
              type="button"
              onClick={handleLimpiar}
              className="h-10 px-4 text-xs font-semibold rounded-lg border border-[#E3D3C2] bg-white text-[#2A2220] hover:bg-[#FBF6F0] transition cursor-pointer"
            >
              Ver cartera del mes
            </button>
          )}
        </div>
      </form>

      {error && (
        <div role="alert" className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
          <i className="bi bi-exclamation-circle-fill text-rose-600 shrink-0"></i>
          <span>{error}</span>
        </div>
      )}

      {/* Tabla */}
      <div className="bg-white rounded-xl border border-[#E3D3C2] overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F1E4D6] border-b border-[#E3D3C2] text-[11px] font-semibold text-[#2A2220] uppercase tracking-wider">
                <th className="py-2.5 pl-4 pr-2 w-6"><span className="sr-only">Color</span></th>
                <th className="py-2.5 px-3">Préstamo</th>
                <th className="py-2.5 px-3">Cliente</th>
                <th className="py-2.5 px-3">Agencia</th>
                <th className="py-2.5 px-3">Estado</th>
                <th className="py-2.5 px-3">Próx. vencimiento</th>
                <th className="py-2.5 px-3 text-end">Cuota</th>
                <th className="py-2.5 px-3 text-end">Mora</th>
                <th className="py-2.5 px-3 text-end">Para ponerse al día</th>
                <th className="py-2.5 px-3 text-center"><span className="sr-only">Acción</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3D3C2]/50">
              {cargando ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-[#6E625B]">
                    <div className="inline-flex items-center gap-2">
                      <div className="w-4 h-4 border-2 border-[#E3D3C2] border-t-[#752F17] rounded-full animate-spin"></div>
                      Cargando cartera...
                    </div>
                  </td>
                </tr>
              ) : ordenados.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-[#6E625B]">
                    {modoBusqueda ? 'No se encontraron préstamos con ese criterio.' : 'No hay préstamos vigentes del mes ni morosos en esta agencia.'}
                  </td>
                </tr>
              ) : (
                ordenados.map((p) => {
                  const s = SEMAFORO[p.semaforo] || SEMAFORO.NINGUNO;
                  const siguiente = (p.cuotas || []).find((c) => c.estado === 'PENDIENTE');
                  const cobrable = p.estado === 'VIGENTE' || p.estado === 'MOROSO';
                  return (
                    <tr key={p.id} className={`transition ${s.fila}`}>
                      <td className="py-2.5 pl-4 pr-2">
                        <span className={`block w-2.5 h-2.5 rounded-full ${s.punto}`} title={s.etiqueta} aria-hidden="true"></span>
                        <span className="sr-only">{s.etiqueta}</span>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold">#{p.id}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold">{p.clienteNombre}</div>
                        <div className="font-mono text-[11px] opacity-80">{p.clienteDni}</div>
                      </td>
                      <td className="py-2.5 px-3">{p.sucursalNombre}</td>
                      <td className="py-2.5 px-3">
                        <span className="text-[10px] font-semibold uppercase">{p.estado.replace('_', ' ')}</span>
                        {p.semaforo === 'NEGRO' && (
                          <span className="ml-1.5 inline-flex items-center gap-0.5 text-[10px] font-semibold">
                            <i className="bi bi-check2-circle"></i> pagado
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono">
                        {fecha(p.proximoVencimiento)}
                        {p.cuotasVencidas > 0 && (
                          <div className="text-[10px] font-semibold">
                            {p.cuotasVencidas} cuota{p.cuotasVencidas > 1 ? 's' : ''} vencida{p.cuotasVencidas > 1 ? 's' : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-end font-mono">
                        {siguiente ? moneda(siguiente.saldoCuota ?? siguiente.monto) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-end font-mono">
                        {Number(p.moraPendiente) > 0 ? moneda(p.moraPendiente) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-end font-mono font-semibold">
                        {Number(p.montoParaAlDia) > 0 ? moneda(p.montoParaAlDia) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => onCobrar(p.id)}
                          className={`h-8 px-3 text-[11px] font-semibold rounded-lg transition cursor-pointer inline-flex items-center gap-1 ${
                            cobrable
                              ? 'bg-[#752F17] hover:bg-[#5C220E] text-white'
                              : 'border border-[#E3D3C2] bg-white text-[#2A2220] hover:bg-[#FBF6F0]'
                          }`}
                        >
                          <i className={`bi ${cobrable ? 'bi-cash-coin' : 'bi-eye'}`}></i>
                          {cobrable ? 'Cobrar' : 'Ver'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
