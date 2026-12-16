// Fase 14.1. Habilitación exclusiva de las pruebas aisladas de Node. Restaurar el entorno del proceso.
import { after, before } from 'node:test';

export function enableLocalSimulation() {
  const env: NodeJS.ProcessEnv = process.env;
  const saved = new Map(['NODE_ENV', 'DAVIPAY_PAYMENT_MODE', 'NEXT_PHASE'].map(key => [key, env[key]]));
  before(() => {
    Reflect.set(env, 'NODE_ENV', 'test');
    env.DAVIPAY_PAYMENT_MODE = 'simulation';
    delete env.NEXT_PHASE;
  });
  after(() => {
    for (const [key, value] of saved) {
      if (value === undefined) delete env[key];
      else env[key] = value;
    }
  });
}
