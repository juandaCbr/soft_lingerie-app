// Fase 14.5. Entrada transitoria del formulario al servidor. Sin dependencias, importe ni datos de tarjeta.
// Solo marcadores de simulación. Nunca persistir ni registrar esta entrada.
export type CardSubmission = Readonly<{ orderReference: string; token: string }>;
