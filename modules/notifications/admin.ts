// Fase 5. Contratos del panel y validación de entradas. Sin secretos ni datos de clientes.
export const states = ['PENDIENTE','PROCESANDO','ENVIADO','REINTENTO','FALLIDO','CANCELADO','REVISION'];
export type Kind = {
  id: number; nombre: string; activo: boolean; prioridad: number; max_intentos: number; asunto: string;
};
export type History = {
  id: number; tipo_id: number; referencia: string | null; estado: string; intentos: number;
  creado_en: string; enviado_en: string | null; ultimo_error: string | null; reactivado_en: string | null;
};
export type Dashboard = {
  types: Kind[]; rows: History[]; total: number; used: number; limit: number; warning: number;
  mode: string; canTest: boolean;
};
export function settings(value: Partial<Kind>) {
  const { activo, prioridad, max_intentos, asunto } = value;
  if (typeof activo !== 'boolean' || typeof asunto !== 'string' || !asunto.trim() ||
      asunto.length > 120 || /[\r\n]/.test(asunto) ||
      typeof prioridad !== 'number' || !Number.isInteger(prioridad) || prioridad < 1 || prioridad > 99 ||
      typeof max_intentos !== 'number' || !Number.isInteger(max_intentos) || max_intentos < 1 || max_intentos > 5) return null;
  return { activo, prioridad, max_intentos, asunto: asunto.trim() };
}
