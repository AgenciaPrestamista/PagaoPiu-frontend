// Fechas de calendario (YYYY-MM-DD) en la zona de negocio, America/Lima.
// toISOString() usa UTC: en Perú, desde las 19:00 ya devuelve el día siguiente.

const ZONA_NEGOCIO = 'America/Lima';

export const hoyLima = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA_NEGOCIO,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

/** La fecha de hoy (en Lima) hace {@code anios} años; un 29 de febrero pasa a 28 si el año no es bisiesto. */
export const fechaHaceAnios = (anios) => {
  const [y, m, d] = hoyLima().split('-').map(Number);
  const anio = y - anios;
  const ultimoDiaDelMes = new Date(Date.UTC(anio, m, 0)).getUTCDate();
  const dia = Math.min(d, ultimoDiaDelMes);
  return `${anio}-${String(m).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
};
