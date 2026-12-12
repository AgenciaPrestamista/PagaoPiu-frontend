const envBase = (import.meta.env.VITE_API_BASE_URL || import.meta.env.API_BASE_URL || '').replace(/\/+$/, '');
const BASE_URL = envBase ? (envBase.endsWith('/api') ? envBase : `${envBase}/api`) : '/api';

export const SESION_EXPIRADA_EVENTO = 'pagaopiu:sesion-expirada';

// El backend exige este header en todo POST/PUT/DELETE de /api (protección CSRF): un sitio ajeno no puede
// enviarlo sin pasar el preflight CORS, que solo se acepta desde el origen del frontend.
const CSRF_HEADERS = { 'X-Requested-With': 'XMLHttpRequest' };

// Sesión vencida o perdida (p. ej. el servidor se reinició): avisar a la app para volver al login.
// /auth/login y /auth/me quedan fuera porque allí un 401 es una respuesta esperada.
function verificarSesion(response, endpoint) {
  if (response.status === 401 && !endpoint.startsWith('/auth/login') && !endpoint.startsWith('/auth/me')) {
    window.dispatchEvent(new CustomEvent(SESION_EXPIRADA_EVENTO));
    throw new Error('Su sesión expiró. Inicie sesión nuevamente.');
  }
}

async function request(endpoint, options = {}) {
  const isFormData = options.body instanceof FormData;
  // Content-Type solo cuando hay cuerpo JSON: en un GET obligaría a un preflight innecesario
  const contentType = options.body && !isFormData ? { 'Content-Type': 'application/json' } : {};

  const metodo = (options.method || 'GET').toUpperCase();
  const csrf = metodo === 'GET' || metodo === 'HEAD' ? {} : CSRF_HEADERS;

  const config = {
    ...options,
    headers: {
      ...csrf,
      ...contentType,
      ...options.headers,
    },
    credentials: 'include',
    // El estado (caja, préstamos, etc.) cambia en el servidor: nunca servir respuestas GET desde el caché del navegador
    cache: 'no-store',
  };

  const response = await fetch(`${BASE_URL}${endpoint}`, config);
  verificarSesion(response, endpoint);

  if (response.status === 204) {
    return null;
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const errorMsg = (data && data.error) || (data && data.message) || `Error ${response.status}: ${response.statusText}`;
    throw new Error(errorMsg);
  }

  return data;
}

export const api = {
  auth: {
    login: (username, password) =>
      request('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      }),
    me: () => request('/auth/me'),
    logout: () => request('/auth/logout', { method: 'POST' }),
    cambiarPassword: (passwordActual, passwordNuevo, passwordConfirmacion) =>
      request('/auth/cambiar-password', {
        method: 'POST',
        body: JSON.stringify({ passwordActual, passwordNuevo, passwordConfirmacion }),
      }),
  },
  cliente: {
    buscar: (dni) => request(`/cliente/buscar?dni=${encodeURIComponent(dni)}`),
    validarRepresentante: (ruc, dni) =>
      request(`/cliente/validar-representante?ruc=${encodeURIComponent(ruc)}&dni=${encodeURIComponent(dni)}`),
  },
  prestamo: {
    obtener: (id) => request(`/prestamo/${id}`),
    listarPorClienteDni: (dni) => request(`/prestamo/cliente/${encodeURIComponent(dni)}`),
    // Cartera de la agencia: sin filtros devuelve vigentes del mes + morosos de la sucursal del usuario
    cartera: ({ documento, estado, todasSucursales } = {}) => {
      const params = new URLSearchParams();
      if (documento) params.append('documento', documento);
      if (estado) params.append('estado', estado);
      if (todasSucursales) params.append('todasSucursales', 'true');
      const qs = params.toString() ? `?${params.toString()}` : '';
      return request(`/prestamo/cartera${qs}`);
    },
    listarRecientes: (sucursalId, estado) => {
      const params = new URLSearchParams();
      if (sucursalId) params.append('sucursalId', sucursalId);
      if (estado) params.append('estado', estado);
      const qs = params.toString() ? `?${params.toString()}` : '';
      return request(`/prestamo/recientes${qs}`);
    },
    simular: (capital, plazoMeses, fechaPrestamo) => {
      let url = `/prestamo/simular?capital=${capital}&plazoMeses=${plazoMeses}`;
      if (fechaPrestamo) {
        url += `&fechaPrestamo=${fechaPrestamo}`;
      }
      return request(url);
    },
  },
  contratos: {
    generar: (data) =>
      request('/contratos/generar', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    obtener: (id) => request(`/contratos/${id}`),
    imprimir: (id) =>
      request(`/contratos/${id}/imprimir`, {
        method: 'POST',
      }),
    cancelar: (id, motivo) =>
      request(`/contratos/${id}/cancelar`, {
        method: 'POST',
        body: JSON.stringify(motivo ? { motivo } : {}),
      }),
    subirFirmado: (id, numeroContrato, archivo) => {
      const formData = new FormData();
      formData.append('numeroContrato', numeroContrato);
      formData.append('archivo', archivo);
      return request(`/contratos/${id}/subir-firmado`, {
        method: 'POST',
        body: formData,
      });
    },
    listarEnEspera: () => request('/contratos/en-espera'),
    descargar: async (id) => {
      const response = await fetch(`${BASE_URL}/contratos/${id}/descargar`, {
        method: 'GET',
        credentials: 'include',
      });
      verificarSesion(response, '/contratos/descargar');
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        const errorMsg = (data && data.error) || (data && data.message) || `Error ${response.status}: ${response.statusText}`;
        throw new Error(errorMsg);
      }
      return await response.blob();
    },
    firmaGerenteBlob: async () => {
      const response = await fetch(`${BASE_URL}/contratos/firma-gerente`, {
        method: 'GET',
        credentials: 'include',
      });
      verificarSesion(response, '/contratos/firma-gerente');
      if (!response.ok) {
        return null;
      }
      return await response.blob();
    },
  },
  pago: {
    // datos: { medioPago: 'EFECTIVO' | 'YAPE' | 'TRANSFERENCIA', numeroOperacion, deudaEsperada }
    // deudaEsperada = montoCancelacion que vio el cajero: si la deuda cambió, el backend rechaza el cobro
    pagarCuota: (prestamoId, datos = {}) =>
      request(`/pago/cuota/${prestamoId}`, {
        method: 'POST',
        body: JSON.stringify(datos),
      }),
    cancelarAnticipado: (prestamoId, datos = {}) =>
      request(`/pago/cancelar/${prestamoId}`, {
        method: 'POST',
        body: JSON.stringify(datos),
      }),
    // datos: { monto, medioPago, numeroOperacion }. Se aplica primero a la mora y luego a las cuotas.
    abonar: (prestamoId, datos) =>
      request(`/pago/abono/${prestamoId}`, {
        method: 'POST',
        body: JSON.stringify(datos),
      }),
    listarPorPrestamo: (prestamoId) => request(`/pago/prestamo/${prestamoId}`),
    obtener: (id) => request(`/pago/${id}`),
  },
  panel: {
    obtener: () => request('/panel'),
  },
  usuarios: {
    listar: () => request('/usuarios'),
    crear: (data) =>
      request('/usuarios', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    cambiarEstado: (id, activo) =>
      request(`/usuarios/${id}/activo`, {
        method: 'PUT',
        body: JSON.stringify({ activo }),
      }),
    resetPassword: (id, nuevoPassword) =>
      request(`/usuarios/${id}/password`, {
        method: 'PUT',
        body: JSON.stringify({ nuevoPassword }),
      }),
  },
  sucursales: {
    listar: () => request('/sucursales'),
  },
  caja: {
    recepcionHermes: (data) =>
      request('/caja/hermes/recepcion', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    cerrar: (observacion, sucursalId) =>
      request('/caja/cerrar', {
        method: 'POST',
        body: JSON.stringify({ observacion, sucursalId }),
      }),
    cierres: ({ desde, hasta, sucursalId } = {}) => {
      const params = new URLSearchParams();
      if (desde) params.append('desde', desde);
      if (hasta) params.append('hasta', hasta);
      if (sucursalId) params.append('sucursalId', sucursalId);
      const qs = params.toString() ? `?${params.toString()}` : '';
      return request(`/caja/cierres${qs}`);
    },
    obtenerEstado: (sucursalId) => {
      const query = sucursalId ? `?sucursalId=${sucursalId}` : '';
      return request(`/caja/estado${query}`);
    },
  },
  incidencias: {
    listar: (sucursalId, estado) => {
      const params = new URLSearchParams();
      if (sucursalId) params.append('sucursalId', sucursalId);
      if (estado) params.append('estado', estado);
      const qs = params.toString() ? `?${params.toString()}` : '';
      return request(`/incidencias${qs}`);
    },
    cerrar: (id, resolucion) =>
      request(`/incidencias/${id}/cerrar`, {
        method: 'POST',
        body: JSON.stringify({ resolucion }),
      }),
  },
};

api.contrato = api.contratos;
api.sucursal = api.sucursales;

