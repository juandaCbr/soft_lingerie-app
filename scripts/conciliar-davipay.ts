// Conciliación DaviPay · CLI privada con Node y tsx. Solo consulta por defecto. No imprimir datos del pago.
// La escritura exige evidencia del comercio, permiso por pedido, versión revisada y SQL instalado.
import { dbClient } from '../modules/payments/server/smart-checkout';
import { smartConfig } from '../modules/payments/server/smart-config';
import { conciliar } from '../modules/payments/server/conciliacion';
import { VerificationError } from '../modules/payments/adapters/davipay/verification-error';

async function main() {
  const [id,version,monto,flag,...extra]=process.argv.slice(2);
  const config=smartConfig();
  const aplicar=flag==='--conciliar-cobro-unico-confirmado';
  if (!config || config.origin!=='https://soft-lingerie.com' || ![id,version,monto].every(s=>/^[1-9]\d*$/.test(s))
    || extra.length || (flag!==undefined && !aplicar) || process.env.DAVIPAY_QUEUE_ENABLED!=='true')
    throw Error('Configuración o parámetros inválidos');
  console.log(await conciliar(dbClient(),config,{id:Number(id),version:Number(version),monto:Number(monto),aplicar}));
}
void main().catch((e:unknown)=>{
  console.error('Conciliación detenida. Verificar estado antes de continuar.',e instanceof VerificationError?e.reason:'revisar_caso');
  process.exitCode=1;
});
