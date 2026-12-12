import React, { useState, useEffect, useRef } from 'react';
import { api } from '../api';
import { hoyLima } from '../fechas';
import ComprobanteModal from './ComprobanteModal';

const MEDIOS_PAGO = [
  { valor: 'EFECTIVO', etiqueta: 'Efectivo', icono: 'bi-cash' },
  { valor: 'YAPE', etiqueta: 'Yape', icono: 'bi-phone' },
  { valor: 'TRANSFERENCIA', etiqueta: 'Transferencia', icono: 'bi-bank' },
];

const ETIQUETA_TIPO_PAGO = {
  CUOTA: 'Cuota',
  ABONO_PARCIAL: 'Abono parcial',
  CANCELACION_ANTICIPADA: 'Liquidación anticipada',
};

export default function CobranzaPagos({ usuario, prestamoInicialId, onVerDetalleCompleto, onRetomarContrato, onVolverCartera }) {
  const [criterioBusqueda, setCriterioBusqueda] = useState('');
  const [tipoBusqueda, setTipoBusqueda] = useState('dni'); // 'dni' o 'id'
  const [prestamosEncontrados, setPrestamosEncontrados] = useState([]);
  const [prestamoSeleccionado, setPrestamoSeleccionado] = useState(null);
  const [pagos, setPagos] = useState([]);
  const [comprobanteSeleccionado, setComprobanteSeleccionado] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [procesandoPago, setProcesandoPago] = useState(false);
  const [mensajeExito, setMensajeExito] = useState('');
  const [error, setError] = useState('');
  const [alertaReactivacion, setAlertaReactivacion] = useState(false);
  // Formulario de cobro
  const [modoPago, setModoPago] = useState('cuota'); // 'cuota' | 'aldia' | 'abono' | 'cancelacion'
  const [montoAbono, setMontoAbono] = useState('');
  const [medioPago, setMedioPago] = useState('EFECTIVO');
  const [numeroOperacion, setNumeroOperacion] = useState('');
  const cargaSeq = useRef(0);


  const cargarPrestamoPorId = async (id) => {
    // Solo la última selección puede pintar la pantalla: una respuesta lenta de otro préstamo se descarta
    const seq = ++cargaSeq.current;
    try {
      setCargando(true);
      setError('');
      setMensajeExito('');
      setAlertaReactivacion(false);
      // Cada préstamo empieza con el formulario de cobro limpio
      setModoPago('cuota');
      setMontoAbono('');
      setMedioPago('EFECTIVO');
      setNumeroOperacion('');

      const [dataPrestamo, dataPagos] = await Promise.all([
        api.prestamo.obtener(id),
        api.pago.listarPorPrestamo(id),
      ]);
      if (seq !== cargaSeq.current) return;
      setPrestamoSeleccionado(dataPrestamo);
      setPagos(dataPagos || []);
    } catch (err) {
      if (seq !== cargaSeq.current) return;
      setError(err.message || 'No fue posible cargar el préstamo');
      setPrestamoSeleccionado(null);
    } finally {
      if (seq === cargaSeq.current) setCargando(false);
    }
  };

  useEffect(() => {
    if (prestamoInicialId) {
      cargarPrestamoPorId(prestamoInicialId);
    }
  }, [prestamoInicialId]);

  const handleBuscar = async (e) => {
    if (e) e.preventDefault();
    const query = criterioBusqueda.trim();
    if (!query) {
      setError('Por favor ingrese un número de DNI o ID de préstamo para buscar.');
      return;
    }

    setError('');
    setMensajeExito('');
    setCargando(true);
    setPrestamosEncontrados([]);
    setPrestamoSeleccionado(null);

    // Validar según el tipo elegido: un DNI incompleto no debe tratarse como ID de préstamo
    if (tipoBusqueda === 'id' && !/^\d+$/.test(query)) {
      setError('El ID de préstamo debe ser un número.');
      setCargando(false);
      return;
    }
    if (tipoBusqueda !== 'id' && !/^(\d{8}|\d{11})$/.test(query)) {
      setError('Ingrese un DNI de 8 dígitos o un RUC de 11 dígitos.');
      setCargando(false);
      return;
    }

    try {
      if (tipoBusqueda === 'id') {
        await cargarPrestamoPorId(Number(query));
      } else {
        const prestamos = await api.prestamo.listarPorClienteDni(query);
        if (!prestamos || prestamos.length === 0) {
          setError(`No se encontraron préstamos registrados para el DNI ${query}.`);
        } else if (prestamos.length === 1) {
          await cargarPrestamoPorId(prestamos[0].id);
        } else {
          setPrestamosEncontrados(prestamos);
        }
      }
    } catch (err) {
      setError(err.message || 'Error al buscar préstamos');
    } finally {
      setCargando(false);
    }
  };



  // Cobro: cuota siguiente (R10), ponerse al día, abono libre o liquidación anticipada (R12).
  // El backend aplica el pago primero a la mora y luego a las cuotas en orden.
  const handleRegistrarPago = async (e) => {
    if (e) e.preventDefault();
    if (!prestamoSeleccionado) return;

    if (prestamoSeleccionado.estado === 'EXTRAJUDICIAL') {
      setError('Operación denegada: El préstamo está en estado EXTRAJUDICIAL y no admite pagos en ventanilla.');
      return;
    }

    const monto = montoACobrar;
    if (!(monto > 0)) {
      setError('Ingrese un monto mayor a cero.');
      return;
    }
    if (modoActivo === 'abono' && monto > Number(prestamoSeleccionado.montoCancelacion || 0)) {
      setError(`El monto excede la deuda total del préstamo (S/ ${Number(prestamoSeleccionado.montoCancelacion).toFixed(2)}).`);
      return;
    }
    if (medioPago !== 'EFECTIVO' && !numeroOperacion.trim()) {
      setError(`Para pagos por ${medioPago === 'YAPE' ? 'Yape' : 'transferencia'} ingrese el número de operación.`);
      return;
    }

    const medioTexto = MEDIOS_PAGO.find((m) => m.valor === medioPago)?.etiqueta;
    const detalleMora = moraPendiente > 0 ? `
Incluye mora: S/ ${moraPendiente.toFixed(2)} (se cobra primero)` : '';
    if (!window.confirm(`¿Confirmar ${tituloModo.toLowerCase()} por S/ ${monto.toFixed(2)}?

Medio de pago: ${medioTexto}${numeroOperacion.trim() ? ` (Op. ${numeroOperacion.trim()})` : ''}${detalleMora}
Sucursal de cobro: ${usuario?.sucursalNombre || 'Agencia actual'}`)) {
      return;
    }

    const estadoPrevioCliente = prestamoSeleccionado.clienteEstado;
    const estadoPrevioPrestamo = prestamoSeleccionado.estado;
    // Deuda total que el cajero tiene en pantalla: si cambió (mora de un nuevo día, o un cobro que ya se
    // registró por un doble envío o un reintento), el backend rechaza el cobro en vez de cobrar otro monto.
    const datos = {
      medioPago,
      numeroOperacion: numeroOperacion.trim() || null,
      deudaEsperada: prestamoSeleccionado.montoCancelacion ?? null,
    };

    setError('');
    setMensajeExito('');
    setProcesandoPago(true);

    try {
      let pago;
      if (modoActivo === 'cuota') {
        pago = await api.pago.pagarCuota(prestamoSeleccionado.id, datos);
      } else if (modoActivo === 'cancelacion') {
        pago = await api.pago.cancelarAnticipado(prestamoSeleccionado.id, datos);
      } else {
        pago = await api.pago.abonar(prestamoSeleccionado.id, { ...datos, monto: Number(monto.toFixed(2)) });
      }

      setMensajeExito(
        `Comprobante ${pago.numeroComprobante || '#' + pago.id} emitido. Monto cobrado: S/ ${Number(pago.monto).toFixed(2)} (${medioTexto})` +
        (Number(pago.montoMora) > 0 ? `, de los cuales S/ ${Number(pago.montoMora).toFixed(2)} corresponden a mora` : '') + '.'
      );

      setComprobanteSeleccionado({
        ...pago,
        clienteNombre: prestamoSeleccionado.clienteNombre,
        clienteDocumento: prestamoSeleccionado.clienteDni,
        prestamoId: prestamoSeleccionado.id,
      });

      // El pago ya quedó registrado: el formulario se limpia aunque falle la recarga, para evitar un doble cobro
      setMontoAbono('');
      setNumeroOperacion('');
      setModoPago('cuota');
    } catch (err) {
      // Con un corte de red no se sabe si el cobro llegó: se recargan los datos antes de permitir otro intento.
      // Si la deuda cambió, el backend también lo rechaza; en ambos casos el cajero ve el estado real.
      const sinRespuesta = err instanceof TypeError;
      try {
        const [prestamoActual, pagosActuales] = await Promise.all([
          api.prestamo.obtener(prestamoSeleccionado.id),
          api.pago.listarPorPrestamo(prestamoSeleccionado.id),
        ]);
        setPrestamoSeleccionado(prestamoActual);
        setPagos(pagosActuales || []);
      } catch {
        // Se mantiene el mensaje original; el cajero debe reabrir el préstamo
      }
      setError(sinRespuesta
        ? 'No se pudo confirmar el cobro por un problema de conexión. Revise el historial de pagos antes de volver a cobrar.'
        : (err.message || 'No fue posible registrar el pago'));
      setProcesandoPago(false);
      return;
    }

    try {
      const prestamoActualizado = await api.prestamo.obtener(prestamoSeleccionado.id);
      const pagosActualizados = await api.pago.listarPorPrestamo(prestamoSeleccionado.id);
      setPrestamoSeleccionado(prestamoActualizado);
      setPagos(pagosActualizados || []);

      if ((estadoPrevioPrestamo === 'MOROSO' || estadoPrevioCliente === 'MOROSO') &&
          prestamoActualizado.estado === 'VIGENTE' &&
          prestamoActualizado.clienteEstado === 'ACTIVO') {
        setAlertaReactivacion(true);
      }
    } catch {
      setError('El pago se registró correctamente, pero no se pudo actualizar la pantalla. Vuelva a abrir el préstamo antes de realizar otro cobro.');
    } finally {
      setProcesandoPago(false);
    }
  };

  const cuotas = prestamoSeleccionado?.cuotas || [];
  const cuotasPendientes = cuotas.filter((c) => c.estado === 'PENDIENTE');
  const cuotasPagadas = cuotas.filter((c) => c.estado === 'PAGADA');
  const siguienteCuota = cuotasPendientes.length > 0 ? cuotasPendientes[0] : null;
  // Montos calculados por el backend a la fecha de hoy (incluyen la mora del 1% diario)
  const totalPendienteCancelar = Number(
    prestamoSeleccionado?.montoCancelacion ??
    cuotasPendientes.reduce((acc, c) => acc + Number(c.saldoCuota ?? c.monto), 0)
  );
  const moraPendiente = Number(prestamoSeleccionado?.moraPendiente || 0);
  const montoSiguienteCuota = Number(prestamoSeleccionado?.montoSiguienteCuota ?? siguienteCuota?.monto ?? 0);
  const montoParaAlDia = Number(prestamoSeleccionado?.montoParaAlDia || 0);
  // Si la opción elegida ya no aplica (p. ej. ya no hay deuda vencida), se vuelve a "cuota"
  const opcionVisible =
    modoPago === 'abono' ||
    (modoPago === 'cuota' && Boolean(siguienteCuota)) ||
    (modoPago === 'aldia' && montoParaAlDia > 0 && montoParaAlDia !== montoSiguienteCuota) ||
    (modoPago === 'cancelacion' && cuotasPendientes.length > 0);
  const modoActivo = opcionVisible ? modoPago : 'cuota';
  const montoACobrar =
    modoActivo === 'cuota' ? montoSiguienteCuota :
    modoActivo === 'aldia' ? montoParaAlDia :
    modoActivo === 'cancelacion' ? totalPendienteCancelar :
    Number(montoAbono || 0);
  const tituloModo =
    modoActivo === 'cuota' ? `Cobro de la cuota N° ${siguienteCuota?.numero ?? ''}` :
    modoActivo === 'aldia' ? 'Cobro para ponerse al día' :
    modoActivo === 'cancelacion' ? 'Liquidación total anticipada' :
    'Abono parcial';
  const esCancelado = prestamoSeleccionado?.estado === 'CANCELADO';
  const esExtrajudicial = prestamoSeleccionado?.estado === 'EXTRAJUDICIAL';
  const esMoroso = prestamoSeleccionado?.estado === 'MOROSO';

  // Fecha actual para verificar cuotas vencidas
  // Fecha local (YYYY-MM-DD): toISOString() usa UTC y en Perú adelanta el día después de las 19:00
  const hoyStr = hoyLima();

  return (
    <div className="max-w-5xl mx-auto px-6 py-8">
      {/* Encabezado */}
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <span className="text-[11px] font-semibold text-[#6E625B] uppercase tracking-wider block">
            Módulo de Ventanilla y Caja
          </span>
          <h1 className="text-xl font-bold tracking-tight text-[#2A2220] mt-0.5">
            Cobranza y pagos de préstamos
          </h1>
          <p className="text-xs text-[#6E625B] mt-0.5">
            Cobro de cuotas con mora (1% diario), abonos parciales, liquidación anticipada y medios de pago: efectivo, Yape o transferencia.
          </p>
        </div>

        <div className="flex items-center gap-2">
        {onVolverCartera && (
          <button
            type="button"
            onClick={onVolverCartera}
            className="h-8 px-3 text-xs font-semibold rounded-lg border border-[#E3D3C2] bg-white text-[#2A2220] hover:bg-[#FBF6F0] transition cursor-pointer inline-flex items-center gap-1.5"
          >
            <i className="bi bi-arrow-left"></i>
            Cartera de la agencia
          </button>
        )}
        {usuario?.sucursalNombre && (
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#E3D3C2] bg-white text-xs">
            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
            <span className="text-[#6E625B]">Punto de cobro:</span>
            <span className="font-semibold text-[#2A2220]">Agencia {usuario.sucursalNombre}</span>
          </div>
        )}
        </div>
      </div>



      {/* Barra de Búsqueda */}
      <div className="bg-white rounded-xl border border-[#E3D3C2] p-5 mb-6 shadow-2xs">
        <form onSubmit={handleBuscar} className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
          <div className="flex rounded-lg border border-[#E3D3C2] p-0.5 bg-[#FBF6F0] shrink-0">
            <button
              type="button"
              onClick={() => setTipoBusqueda('dni')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition cursor-pointer ${
                tipoBusqueda === 'dni' ? 'bg-white text-[#2A2220] shadow-xs font-semibold' : 'text-[#6E625B]'
              }`}
            >
              Buscar por DNI
            </button>
            <button
              type="button"
              onClick={() => setTipoBusqueda('id')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition cursor-pointer ${
                tipoBusqueda === 'id' ? 'bg-white text-[#1F1B1A] shadow-xs font-semibold' : 'text-stone-500'
              }`}
            >
              Por N° Préstamo
            </button>
          </div>

          <div className="flex-1 relative">
            <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-stone-400">
              <i className="bi bi-search text-xs"></i>
            </span>
            <input
              type="text"
              placeholder={tipoBusqueda === 'dni' ? 'Ingrese número de DNI del cliente (8 dígitos)' : 'Ingrese número de préstamo'}
              value={criterioBusqueda}
              onChange={(e) => setCriterioBusqueda(e.target.value)}
              className="w-full h-10 pl-8 pr-3 text-xs rounded-xl border border-stone-300 bg-white text-[#1F1B1A] placeholder:text-stone-400 focus:outline-none focus:border-[#752F17] transition font-mono"
            />
          </div>

          <button
            type="submit"
            disabled={cargando}
            className="h-10 px-5 text-xs font-semibold rounded-xl bg-[#752F17] hover:bg-[#5C220E] text-white transition disabled:opacity-50 cursor-pointer shrink-0 shadow-xs inline-flex items-center gap-1.5"
          >
            {cargando ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                <span>Buscando...</span>
              </>
            ) : (
              <>
                <i className="bi bi-search text-xs"></i>
                <span>Buscar préstamo</span>
              </>
            )}
          </button>
        </form>

        {error && (
          <div role="alert" className="mt-3.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
            <i className="bi bi-exclamation-circle-fill text-rose-600 shrink-0"></i>
            <span>{error}</span>
          </div>
        )}

        {mensajeExito && (
          <div role="status" className="mt-3.5 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
            <i className="bi bi-check-circle-fill text-emerald-600 shrink-0"></i>
            <span>{mensajeExito}</span>
          </div>
        )}

        {alertaReactivacion && (
          <div className="mt-3.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 text-xs text-emerald-900 font-medium flex items-center gap-2">
            <i className="bi bi-check-circle-fill text-emerald-600 shrink-0"></i>
            <span>DEUDA REGULARIZADA: Al saldar las cuotas morosas, el crédito y el cliente han revertido automáticamente a estado <strong>ACTIVO / VIGENTE</strong>.</span>
          </div>
        )}
      </div>

      {/* Lista de Préstamos múltiples encontrados si un DNI tiene más de 1 préstamo */}
      {prestamosEncontrados.length > 1 && !prestamoSeleccionado && (
        <div className="bg-white rounded-2xl border border-stone-200/90 p-5 mb-6 shadow-xs">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#1F1B1A] mb-3">
            El cliente tiene {prestamosEncontrados.length} préstamos registrados. Seleccione uno para cobrar:
          </h2>
          <div className="divide-y divide-stone-100">
            {prestamosEncontrados.map((p) => (
              <div key={p.id} className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="font-semibold text-xs text-[#1F1B1A]">
                    Préstamo #{p.id} — S/ {Number(p.capital).toFixed(2)} ({p.plazoMeses} meses)
                  </div>
                  <div className="text-[11px] text-stone-500">
                    Agencia: {p.sucursalNombre} · Asesor: {p.asesorNombre} · Fecha: {p.fechaPrestamo}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                    p.estado === 'VIGENTE' ? 'bg-emerald-100 text-emerald-800' :
                    p.estado === 'MOROSO' ? 'bg-amber-100 text-amber-800' :
                    p.estado === 'EXTRAJUDICIAL' ? 'bg-red-100 text-red-800' :
                    p.estado === 'EN_ESPERA' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                    p.estado === 'ANULADO' ? 'bg-gray-100 text-gray-700' :
                    'bg-slate-100 text-slate-700'
                  }`}>
                    {p.estado}
                  </span>
                  <button
                    type="button"
                    onClick={() => cargarPrestamoPorId(p.id)}
                    className="h-8 px-3 text-xs font-semibold rounded-lg bg-[#752F17] hover:bg-[#5C220E] text-white transition cursor-pointer shadow-xs"
                  >
                    Seleccionar
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Expediente del Préstamo Seleccionado */}
      {prestamoSeleccionado && (
        <div className="space-y-6">
          {/* Ficha Resumen */}
          <div className="bg-white rounded-2xl border border-stone-200/90 p-5 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-4 border-b border-stone-100 gap-3">
              <div>
                <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider block">
                  Expediente de crédito para cobranza
                </span>
                <h2 className="text-base font-bold text-[#1F1B1A] mt-0.5">
                  Préstamo #{prestamoSeleccionado.id} — {prestamoSeleccionado.clienteNombre}
                </h2>
                <div className="text-xs text-stone-500 mt-0.5 font-mono">
                  DNI: {prestamoSeleccionado.clienteDni} · Agencia Origen: {prestamoSeleccionado.sucursalNombre}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className={`text-xs font-semibold px-3 py-1 rounded-full ${
                  prestamoSeleccionado.estado === 'EN_ESPERA' ? 'bg-amber-100 text-amber-800 border border-amber-300' :
                  prestamoSeleccionado.estado === 'ANULADO' ? 'bg-red-100 text-red-800 border border-red-300' :
                  esCancelado ? 'bg-slate-100 text-slate-700' :
                  esMoroso ? 'bg-amber-100 text-amber-800 border border-amber-300' :
                  esExtrajudicial ? 'bg-red-100 text-red-800 border border-red-300' :
                  'bg-emerald-100 text-emerald-800 border border-emerald-300'
                }`}>
                  Estado: {prestamoSeleccionado.estado}
                </span>

                <span className="text-xs px-2.5 py-1 rounded-full bg-stone-100 border border-stone-200 text-stone-600 font-medium">
                  Cliente: {prestamoSeleccionado.clienteEstado}
                </span>
              </div>
            </div>

            {/* Métricas clave */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 text-xs">
              <div>
                <span className="text-stone-400 block text-[10px] font-bold uppercase tracking-wider mb-0.5">Capital otorgado</span>
                <span className="font-bold text-[#1F1B1A] font-mono text-sm">
                  S/ {Number(prestamoSeleccionado.capital).toFixed(2)}
                </span>
                <span className="text-[#6E625B] block text-[11px]">{prestamoSeleccionado.plazoMeses} meses</span>
              </div>

              <div>
                <span className="text-[#6E625B] block text-[11px]">Cuota fija mensual</span>
                <span className="font-bold text-[#2A2220] font-mono text-sm">
                  S/ {Number(prestamoSeleccionado.cuotaFija).toFixed(2)}
                </span>
                <span className="text-[#6E625B] block text-[11px]">TEA: {(Number(prestamoSeleccionado.tea) * 100).toFixed(2)}%</span>
              </div>

              <div>
                <span className="text-[#6E625B] block text-[11px]">Avance de pagos</span>
                <span className="font-bold text-[#2A2220] text-sm">
                  {cuotasPagadas.length} de {cuotas.length} cuotas
                </span>
                <span className="text-[#6E625B] block text-[11px]">{cuotasPendientes.length} cuotas pendientes</span>
              </div>

              <div>
                <span className="text-[#6E625B] block text-[11px]">Deuda total (incluye mora)</span>
                <span className="font-bold text-[#9C4A2B] font-mono text-sm">
                  S/ {totalPendienteCancelar.toFixed(2)}
                </span>
                <span className="text-[#6E625B] block text-[11px]">{esCancelado ? 'Totalmente pagado' : 'Por liquidar'}</span>
              </div>
            </div>
          </div>

          {/* Panel de Operaciones de Pago */}
          <div className="bg-white rounded-xl border border-[#E3D3C2] p-5 shadow-2xs">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#2A2220]">
                  Acciones de caja
                </h3>
                <p className="text-xs text-[#6E625B] mt-0.5">
                  Ejecute el cobro de la siguiente cuota secuencial o la liquidación anticipada
                </p>
              </div>

              <div className="text-[11px] text-[#6E625B]">
                Recaudación asignada a: <strong>Agencia {usuario?.sucursalNombre || 'Ventanilla'}</strong> (R11)
              </div>
            </div>

            {prestamoSeleccionado.estado === 'EN_ESPERA' ? (
              <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <div className="font-bold mb-1">PRÉSTAMO EN ESPERA DE CONTRATO FIRMADO</div>
                  <p>
                    Este crédito se encuentra en estado <strong>EN_ESPERA</strong> ({prestamoSeleccionado.numeroContrato || 'sin contrato'}). No admite pagos en ventanilla hasta ser formalizado con la subida del contrato firmado.
                  </p>
                </div>
                {onRetomarContrato && (
                  <button
                    type="button"
                    onClick={() => onRetomarContrato(prestamoSeleccionado)}
                    className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#9C4A2B] text-white hover:bg-[#823B20] transition whitespace-nowrap cursor-pointer shrink-0"
                  >
                    Retomar contrato
                  </button>
                )}
              </div>
            ) : prestamoSeleccionado.estado === 'ANULADO' ? (
              <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                <div className="font-bold mb-1">PRÉSTAMO ANULADO</div>
                <p>
                  Este préstamo fue <strong>ANULADO</strong>{prestamoSeleccionado.motivoAnulacion ? `: ${prestamoSeleccionado.motivoAnulacion}` : ''}. No registra saldos pendientes ni admite operaciones de cobranza.
                </p>
              </div>
            ) : esCancelado ? (
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                Este crédito se encuentra totalmente <strong>CANCELADO</strong>. No registra saldos pendientes de cobro.
              </div>
            ) : esExtrajudicial ? (
              <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                <div className="font-bold mb-1">CRÉDITO EN COBRANZA EXTRAJUDICIAL (Atraso ≥ 365 días)</div>
                <p>
                  Conforme a las reglas R10 y R13, este préstamo se encuentra derivado a cobranza legal y <strong>NO ADMITE pagos ordinarios en ventanilla</strong>. Requiere gestión por el área de cobranza jurídica especializada.
                </p>
              </div>
            ) : (
              <form onSubmit={handleRegistrarPago} className="space-y-4 pt-1">
                {/* Resumen de deuda a hoy */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className={`rounded-lg border p-3 ${moraPendiente > 0 ? 'border-red-200 bg-red-50' : 'border-[#E3D3C2] bg-[#FBF6F0]'}`}>
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#6E625B]">Mora a hoy</span>
                    <span className={`font-mono font-bold text-sm ${moraPendiente > 0 ? 'text-red-700' : 'text-[#2A2220]'}`}>S/ {moraPendiente.toFixed(2)}</span>
                    <span className="block text-[10px] text-[#6E625B]">
                      {(Number(prestamoSeleccionado.tasaMoraDiaria || 0.01) * 100).toFixed(0)}% diario sobre cuota vencida
                    </span>
                  </div>
                  <div className="rounded-lg border border-[#E3D3C2] bg-[#FBF6F0] p-3">
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#6E625B]">Cuotas vencidas</span>
                    <span className="font-mono font-bold text-sm text-[#2A2220]">S/ {Number(prestamoSeleccionado.deudaVencida || 0).toFixed(2)}</span>
                    <span className="block text-[10px] text-[#6E625B]">{prestamoSeleccionado.cuotasVencidas || 0} cuota(s)</span>
                  </div>
                  <div className="rounded-lg border border-[#E3D3C2] bg-[#FBF6F0] p-3">
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#6E625B]">Para ponerse al día</span>
                    <span className="font-mono font-bold text-sm text-[#2A2220]">S/ {montoParaAlDia.toFixed(2)}</span>
                    <span className="block text-[10px] text-[#6E625B]">Mora + cuotas vencidas</span>
                  </div>
                  <div className="rounded-lg border border-[#E3D3C2] bg-[#FBF6F0] p-3">
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#6E625B]">Deuda total</span>
                    <span className="font-mono font-bold text-sm text-[#9C4A2B]">S/ {totalPendienteCancelar.toFixed(2)}</span>
                    <span className="block text-[10px] text-[#6E625B]">Cancela el préstamo</span>
                  </div>
                </div>

                {prestamoSeleccionado.moraSuspendidaHasta && prestamoSeleccionado.moraSuspendidaHasta >= hoyStr && (
                  <div className="p-2.5 rounded-lg bg-sky-50 border border-sky-200 text-[11px] text-sky-800 flex items-center gap-2">
                    <i className="bi bi-pause-circle-fill shrink-0"></i>
                    <span>
                      El cliente realizó un abono este mes: la mora está detenida hasta el {prestamoSeleccionado.moraSuspendidaHasta.split('-').reverse().join('/')} y se vuelve a aplicar sobre el saldo desde el mes siguiente.
                    </span>
                  </div>
                )}

                {/* Tipo de cobro */}
                <fieldset>
                  <legend className="text-[11px] font-semibold uppercase tracking-wider text-[#6E625B] mb-2">Qué desea cobrar</legend>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    {[
                      { valor: 'cuota', titulo: `Cuota N° ${siguienteCuota?.numero ?? '—'}`, monto: montoSiguienteCuota, visible: Boolean(siguienteCuota) },
                      { valor: 'aldia', titulo: 'Ponerse al día', monto: montoParaAlDia, visible: montoParaAlDia > 0 && montoParaAlDia !== montoSiguienteCuota },
                      { valor: 'abono', titulo: 'Abono parcial', monto: null, visible: true },
                      { valor: 'cancelacion', titulo: 'Liquidación total', monto: totalPendienteCancelar, visible: cuotasPendientes.length > 0 },
                    ].filter((o) => o.visible).map((o) => (
                      <label
                        key={o.valor}
                        className={`cursor-pointer rounded-lg border p-3 text-xs transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#752F17] ${
                          modoActivo === o.valor ? 'border-[#9C4A2B] bg-[#FFF4E6] ring-1 ring-[#9C4A2B]' : 'border-[#E3D3C2] bg-white hover:bg-[#FBF6F0]'
                        }`}
                      >
                        <input
                          type="radio"
                          name="modoPago"
                          value={o.valor}
                          checked={modoActivo === o.valor}
                          onChange={() => setModoPago(o.valor)}
                          className="sr-only"
                        />
                        <span className="block font-semibold text-[#2A2220]">{o.titulo}</span>
                        <span className="block font-mono text-[#6E625B] mt-0.5">
                          {o.monto != null ? `S/ ${Number(o.monto).toFixed(2)}` : 'Monto libre'}
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                  {modoActivo === 'abono' && (
                    <label className="block text-xs">
                      <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E625B] mb-1">Monto del abono (S/)</span>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        max={totalPendienteCancelar.toFixed(2)}
                        required
                        value={montoAbono}
                        onChange={(e) => setMontoAbono(e.target.value)}
                        placeholder="0.00"
                        className="w-full h-10 px-3 text-xs rounded-lg border border-stone-300 bg-white font-mono focus:outline-none focus:border-[#752F17]"
                      />
                    </label>
                  )}

                  <fieldset className="text-xs">
                    <legend className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E625B] mb-1">Medio de pago</legend>
                    <div className="flex rounded-lg border border-[#E3D3C2] p-0.5 bg-[#FBF6F0]">
                      {MEDIOS_PAGO.map((m) => (
                        <label
                          key={m.valor}
                          className={`flex-1 h-9 inline-flex items-center justify-center gap-1.5 rounded-md cursor-pointer transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#752F17] ${
                            medioPago === m.valor ? 'bg-white text-[#2A2220] font-semibold shadow-xs' : 'text-[#6E625B]'
                          }`}
                        >
                          <input
                            type="radio"
                            name="medioPago"
                            value={m.valor}
                            checked={medioPago === m.valor}
                            onChange={() => setMedioPago(m.valor)}
                            className="sr-only"
                          />
                          <i className={`bi ${m.icono}`}></i>
                          {m.etiqueta}
                        </label>
                      ))}
                    </div>
                  </fieldset>

                  {medioPago !== 'EFECTIVO' && (
                    <label className="block text-xs">
                      <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E625B] mb-1">N° de operación</span>
                      <input
                        type="text"
                        maxLength={50}
                        required
                        value={numeroOperacion}
                        onChange={(e) => setNumeroOperacion(e.target.value)}
                        placeholder={medioPago === 'YAPE' ? 'Código de operación Yape' : 'N° de operación bancaria'}
                        className="w-full h-10 px-3 text-xs rounded-lg border border-stone-300 bg-white font-mono focus:outline-none focus:border-[#752F17]"
                      />
                    </label>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <button
                    type="submit"
                    disabled={procesandoPago || !(montoACobrar > 0)}
                    className="h-11 px-5 text-xs font-bold rounded-lg bg-[#9C4A2B] text-white hover:bg-[#823B20] transition disabled:opacity-50 cursor-pointer shadow-xs inline-flex items-center justify-center gap-2"
                  >
                    {procesandoPago ? (
                      <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                    ) : (
                      <i className="bi bi-receipt"></i>
                    )}
                    <span>Registrar pago y emitir comprobante</span>
                    <span className="font-mono bg-[#823B20] px-2 py-0.5 rounded text-[11px]">S/ {montoACobrar.toFixed(2)}</span>
                  </button>
                  {error && (
                    <span role="alert" className="text-[11px] font-semibold text-rose-700">{error}</span>
                  )}
                  <span className="text-[11px] text-[#6E625B]">
                    El pago se aplica primero a la mora y luego a las cuotas, de la más antigua a la más reciente.
                  </span>
                </div>
              </form>
            )}
          </div>

          {/* Tabla de Cronograma de Cuotas */}
          <div className="bg-white rounded-xl border border-[#E3D3C2] overflow-hidden shadow-2xs">
            <div className="px-5 py-3.5 border-b border-[#E3D3C2] flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#2A2220]">
                Cronograma de amortización francés
              </h3>
              <span className="text-[11px] text-[#6E625B]">Regla R10: Cobro secuencial estricto</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F1E4D6] border-b border-[#E3D3C2] text-[11px] font-semibold text-[#2A2220] uppercase tracking-wider">
                    <th className="py-2.5 px-4 text-center">N°</th>
                    <th className="py-2.5 px-4">Vencimiento</th>
                    <th className="py-2.5 px-4 text-end">Saldo inicial</th>
                    <th className="py-2.5 px-4 text-end">Capital</th>
                    <th className="py-2.5 px-4 text-end">Interés</th>
                    <th className="py-2.5 px-4 text-end">Cuota fija</th>
                    <th className="py-2.5 px-4 text-end">Saldo capital</th>
                    <th className="py-2.5 px-4 text-end">Pagado</th>
                    <th className="py-2.5 px-4 text-end">Mora</th>
                    <th className="py-2.5 px-4 text-center">Estado</th>
                    <th className="py-2.5 px-4 text-center">Recibo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3D3C2]/40">
                  {cuotas.map((c) => {
                    const estaVencida = c.estado === 'PENDIENTE' && c.fechaVencimiento < hoyStr;
                    const esLaSiguiente = siguienteCuota && siguienteCuota.id === c.id;

                    return (
                      <tr
                        key={c.id}
                        className={`transition ${
                          esLaSiguiente ? 'bg-[#FFF4E6] font-medium' : 'hover:bg-[#FBF6F0]/60'
                        }`}
                      >
                        <td className="py-2 px-4 text-center font-mono">
                          {c.numero}
                          {esLaSiguiente && (
                            <span className="ml-1.5 text-[10px] font-bold text-[#9C4A2B]">▶</span>
                          )}
                        </td>
                        <td className="py-2 px-4 font-mono">
                          {c.fechaVencimiento}
                          {estaVencida && (
                            <span className="ml-1.5 text-[10px] font-bold text-red-600 uppercase">
                              (Vencida)
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-4 text-end font-mono">
                          S/ {(c.saldoInicial != null ? Number(c.saldoInicial) : ((Number(c.saldoCapital) || 0) + (Number(c.capital) || 0))).toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-end font-mono">S/ {Number(c.capital).toFixed(2)}</td>
                        <td className="py-2 px-4 text-end font-mono">S/ {Number(c.interes).toFixed(2)}</td>
                        <td className="py-2 px-4 text-end font-mono font-bold text-[#2A2220]">
                          S/ {Number(c.monto).toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-end font-mono text-[#6E625B]">
                          S/ {Number(c.saldoCapital).toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-end font-mono text-[#6E625B]">
                          {Number(c.montoPagado) > 0 ? `S/ ${Number(c.montoPagado).toFixed(2)}` : '—'}
                        </td>
                        <td className={`py-2 px-4 text-end font-mono ${Number(c.moraPendiente) > 0 ? 'text-red-700 font-semibold' : 'text-[#6E625B]'}`}>
                          {Number(c.moraPendiente) > 0 ? `S/ ${Number(c.moraPendiente).toFixed(2)}` : '—'}
                        </td>
                        <td className="py-2 px-4 text-center">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            c.estado === 'PAGADA' ? 'bg-emerald-100 text-emerald-800' :
                            estaVencida ? 'bg-red-100 text-red-800 animate-pulse' :
                            'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}>
                            {c.estado === 'PAGADA' ? 'PAGADA' : estaVencida ? 'EN MORA' : Number(c.montoPagado) > 0 ? 'PAGO PARCIAL' : 'PENDIENTE'}
                          </span>
                        </td>
                        <td className="py-2 px-4 text-center font-mono text-[11px] text-[#6E625B]">
                          {c.pagoId ? `#${c.pagoId}` : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Historial de Recibos de Pago */}
          {pagos.length > 0 && (
            <div className="bg-white rounded-xl border border-[#E3D3C2] overflow-hidden shadow-2xs">
              <div className="px-5 py-3.5 border-b border-[#E3D3C2]">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#2A2220]">
                  Historial de pagos recaudados para este préstamo
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F1E4D6] border-b border-[#E3D3C2] text-[11px] font-semibold text-[#2A2220] uppercase tracking-wider">
                      <th className="py-2.5 px-4 text-center">N° Comprobante</th>
                      <th className="py-2.5 px-4">Fecha</th>
                      <th className="py-2.5 px-4">Tipo</th>
                      <th className="py-2.5 px-4">Medio</th>
                      <th className="py-2.5 px-4 text-end">Monto cobrado</th>
                      <th className="py-2.5 px-4">Agencia recaudadora</th>
                      <th className="py-2.5 px-4">Asesor</th>
                      <th className="py-2.5 px-4 text-center no-print">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E3D3C2]/40">
                    {pagos.map((p) => (
                      <tr key={p.id} className="hover:bg-[#FBF6F0]/60 transition">
                        <td className="py-2 px-4 text-center font-mono font-bold text-[#2A2220]">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold ${
                            p.tipoComprobante === 'FACTURA' ? 'bg-indigo-50 text-indigo-800 border border-indigo-200' : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}>
                            {p.numeroComprobante || `#${p.id}`}
                          </span>
                        </td>
                        <td className="py-2 px-4 text-[#6E625B] font-mono">{p.fechaPago}</td>
                        <td className="py-2 px-4">
                          <span className="text-[11px] font-medium text-[#2A2220]">
                            {ETIQUETA_TIPO_PAGO[p.tipo] || p.tipo}
                          </span>
                        </td>
                        <td className="py-2 px-4 text-[#6E625B]">
                          {MEDIOS_PAGO.find((m) => m.valor === p.medioPago)?.etiqueta || 'Efectivo'}
                          {p.numeroOperacion && <span className="block font-mono text-[10px]">Op. {p.numeroOperacion}</span>}
                        </td>
                        <td className="py-2 px-4 text-end font-mono font-bold text-[#2A2220]">
                          S/ {Number(p.monto).toFixed(2)}
                          {Number(p.montoMora) > 0 && (
                            <span className="block text-[10px] font-normal text-red-700">mora S/ {Number(p.montoMora).toFixed(2)}</span>
                          )}
                        </td>
                        <td className="py-2 px-4 text-[#6E625B] font-medium">{p.sucursalNombre}</td>
                        <td className="py-2 px-4 text-[#6E625B]">{p.asesorNombre}</td>
                        <td className="py-2 px-4 text-center no-print">
                          <button
                            type="button"
                            onClick={() => setComprobanteSeleccionado({
                              ...p,
                              clienteNombre: prestamoSeleccionado?.clienteNombre,
                              clienteDocumento: prestamoSeleccionado?.clienteDni,
                              prestamoId: prestamoSeleccionado?.id,
                            })}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded bg-[#9C4A2B] text-white hover:bg-[#823B20] transition cursor-pointer shadow-2xs"
                          >
                            <span>Ver</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal de Comprobante / Voucher de Pago */}
      {comprobanteSeleccionado && (
        <ComprobanteModal
          pago={comprobanteSeleccionado}
          onCerrar={() => setComprobanteSeleccionado(null)}
        />
      )}
    </div>
  );
}
