type WompiSession = { sessionId: string; deviceData?: { deviceID?: string } };

declare global {
  interface Window {
    $wompi?: { initialize: (callback: (data: WompiSession | null, error: unknown) => void) => void };
  }
}

export function getWompiSession(): Promise<WompiSession> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('No se pudo validar la sesión segura. Recarga la página e intenta de nuevo.')), 15_000);
    if (!window.$wompi) {
      clearTimeout(timeout);
      reject(new Error('La verificación de seguridad no cargó. Recarga la página y permite los servicios de Wompi.'));
      return;
    }
    window.$wompi.initialize((data, error) => {
      clearTimeout(timeout);
      if (error || !data?.sessionId) reject(new Error('No se pudo validar la sesión segura de Wompi. Intenta de nuevo.'));
      else resolve(data);
    });
  });
}
