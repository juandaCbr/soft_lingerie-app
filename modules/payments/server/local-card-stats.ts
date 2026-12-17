// Fase 14.8. Diagnóstico de solo lectura del clúster efímero. Usa psql 17 y el rol de simulación.
// Solo loopback. No heredar variables PG ni exponer consultas, contraseñas o datos de contacto.
import 'server-only';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { assertSimulation } from '../adapters/davipay/policy';

export async function localCardStats() {
  assertSimulation();
  const port = process.env.LOCAL_CARD_PG_PORT;
  const password = process.env.LOCAL_CARD_PG_PASSWORD;
  if (!port || !/^\d{1,5}$/.test(port) || Number(port) < 1024 || Number(port) > 65535 ||
      !password || !/^[a-f0-9]{64}$/.test(password) ||
      process.env.NEXT_PUBLIC_SUPABASE_URL !== 'http://127.0.0.1:1' || process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw Error('Configuración local inválida.');
  }
  const sql = `select (select count(*) from productos), (select sum(stock_talla) from producto_tallas),
    (select count(*) from ventas_realizadas) where current_user='service_role'
    and exists(select from ventas_realizadas where referencia_pedido='SOFT-1796396400000-local')`;
  const { stdout } = await promisify(execFile)('C:/Program Files/PostgreSQL/17/bin/psql.exe',
    ['-XqAt','-w','-h','127.0.0.1','-p',port,'-U','service_role','-d','postgres','-c',sql],
    { windowsHide:true,timeout:4000,env:{NODE_ENV:process.env.NODE_ENV,SystemRoot:process.env.SystemRoot,PGPASSWORD:password} });
  const parts = stdout.trim().split('|');
  if (parts.length !== 3 || !parts.every(value => /^\d+$/.test(value))) throw Error('Base local inválida.');
  const [products,units,orders] = parts.map(Number);
  return {products,units,orders};
}
