// Fuente: https://www.sunat.gob.pe/orientacion/cronogramas/2026/cObligacionMensual2026.html
// Cronograma de obligaciones mensuales, ejercicio 2026. La columna de buenos contribuyentes y UESP
// no se usa. Al publicarse 2027, agrega sus filas a CRONOGRAMA_1683.

export const GRUPOS_RUC = ["0", "1", "2-3", "4-5", "6-7", "8-9"] as const;
export type GrupoRuc = (typeof GRUPOS_RUC)[number];

// Por periodo (mes 1-12), la fecha de vencimiento de cada grupo, en el orden de GRUPOS_RUC.
const CRONOGRAMA_1683: Record<number, readonly string[][]> = {
  2026: [
    ["2026-02-16", "2026-02-17", "2026-02-18", "2026-02-19", "2026-02-20", "2026-02-23"],
    ["2026-03-16", "2026-03-17", "2026-03-18", "2026-03-19", "2026-03-20", "2026-03-23"],
    ["2026-04-17", "2026-04-20", "2026-04-21", "2026-04-22", "2026-04-23", "2026-04-24"],
    ["2026-05-18", "2026-05-19", "2026-05-20", "2026-05-21", "2026-05-22", "2026-05-25"],
    ["2026-06-15", "2026-06-16", "2026-06-17", "2026-06-18", "2026-06-19", "2026-06-22"],
    ["2026-07-15", "2026-07-16", "2026-07-17", "2026-07-20", "2026-07-21", "2026-07-22"],
    ["2026-08-18", "2026-08-19", "2026-08-20", "2026-08-21", "2026-08-24", "2026-08-25"],
    ["2026-09-15", "2026-09-16", "2026-09-17", "2026-09-18", "2026-09-21", "2026-09-22"],
    ["2026-10-16", "2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23"],
    ["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-23"],
    ["2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"],
    ["2027-01-18", "2027-01-19", "2027-01-20", "2027-01-21", "2027-01-22", "2027-01-25"],
  ],
};

export function grupoRuc(ruc: string): GrupoRuc | null {
  const digito = ruc.trim().slice(-1);
  if (!/^\d$/.test(digito)) return null;
  const n = Number(digito);
  if (n <= 1) return digito as GrupoRuc;
  return GRUPOS_RUC[1 + Math.floor(n / 2)];
}

export function cronogramaPublicado(year: number): boolean {
  return year in CRONOGRAMA_1683;
}

export type VencimientoDelMes = { month: number; calculada: Date | null; manual: Date | null };

export function vencimientosDelAnio(
  ruc: string | null,
  year: number,
  manuales: ReadonlyMap<number, Date>,
): VencimientoDelMes[] {
  return Array.from({ length: 12 }, (_, i) => ({
    month: i + 1,
    calculada: ruc ? fechaCronograma1683(ruc, year, i + 1) : null,
    manual: manuales.get(i + 1) ?? null,
  }));
}

export function fechaCronograma1683(ruc: string, year: number, month: number): Date | null {
  const grupo = grupoRuc(ruc);
  const fila = CRONOGRAMA_1683[year]?.[month - 1];
  if (!grupo || !fila) return null;
  return new Date(fila[GRUPOS_RUC.indexOf(grupo)]);
}
