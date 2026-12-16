// Fase 14.6. Proceso efímero del ensayo PostgreSQL 17. Solo datos sintéticos y psql local.
// El arnés suministra el puerto y la contraseña aleatoria. Ningún acceso a Apify ni a .env.
// Fase 14.7. Recibe la petición ficticia por stdin. Nunca pasar la sesión ni el token como argumentos.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { issueSession } from '../../modules/checkout/server/session';
import { localCardProcessor } from '../../modules/payments/server/local-card';
import { postgresCardHistory } from '../../modules/payments/server/postgres-card';
import { testReconciler } from '../../modules/payments/server/reconcile';

const [mode, reference] = process.argv.slice(2);
const merchantId = 'local14';
let sends = 0;
const history = postgresCardHistory(merchantId, async (sql, params) => {
  // PREPARE verifica la inferencia de tipos. Codificar argumentos de prueba sin interpolar texto libre.
  const args = params.map(value => value === null ? 'null'
    : "'" + String(value).replaceAll("'", "''") + "'").join(',');
  const input = `set role service_role; set standard_conforming_strings=on;
    prepare run as select row_to_json(r) from (${sql}) r;
    execute run(${args});`;
  const out = execFileSync('C:/Program Files/PostgreSQL/17/bin/psql.exe',
    ['-XqAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p',process.env.PGPORT,
      '-U','phase13','-d','postgres','-f','-'], { input, windowsHide:true, timeout:10000,
      encoding:'utf8', stdio:['pipe','pipe','pipe'] }).trim();
  if (mode === 'lost' && sql.includes('iniciar_intento')) throw Error('Confirmación perdida');
  return out ? out.split(/\r?\n/).map(line => JSON.parse(line)) : [];
});

async function run() {
  if (mode === 'recover') {
    const reader = testReconciler({
      account: { provider:'davipay', environment:'test', merchantId },
      async getPaymentStatus(key) {
        if (reference === 'unknown') throw Error('Sin evidencia del proveedor');
        return { ...key, amount:{ currency:'COP', pesos:7500 }, transactionId:key.transactionId ?? process.argv[3],
          outcome:{ status:'APPROVED' } };
      },
    }, history);
    const results = [];
    for (const ref of await history.pending()) results.push(await reader.recover(ref));
    return results;
  }
  // LEGACY-WOMPI | FASE 14.7 | INICIO · Separar emisión y verificación para la prueba del navegador.
  // const order = await history.order(reference);
  // const cookie = 'soft_checkout_' + reference + '=' + issueSession(reference, order);
  // LEGACY-WOMPI | FASE 14.7 | FIN
  if (mode === 'session') return issueSession(reference, await history.order(reference));
  const submit = localCardProcessor(merchantId, history, {
    async createPayment(attempt, input) {
      sends++;
      if (mode === 'browser') {
        if (input.token !== 'sim_result') throw Error('Marcador inesperado');
        return { ...attempt, transactionId:'903', outcome:{ status:'PENDING', reason:'PROCESSING' } };
      }
      if (mode === 'crash') process.exit(42);
      if (mode === 'timeout') throw Error('Sin respuesta');
      return { ...attempt, transactionId:'902', outcome:{ status:'PENDING', reason:'PROCESSING' } };
    },
  });
  if (mode === 'browser') {
    const { cookie, body } = JSON.parse(readFileSync(0,'utf8'));
    const req = new Request('http://localhost:3000/preview/card', {
      method:'POST', headers:{cookie,'content-type':'application/json'}, body:JSON.stringify(body),
    });
    return submit(req, await req.json());
  }
  const cookie = 'soft_checkout_' + reference + '=' + issueSession(reference, await history.order(reference));
  return submit(new Request('http://localhost/', { headers:{cookie} }),
    {orderReference:reference, token:'sim_local'});
}
run().then(result => console.log(JSON.stringify({result,sends}))).catch(error => {
  if (mode === 'lost' && error.message.startsWith('Reserva sin confirmar')) {
    console.log(JSON.stringify({result:'UNKNOWN',sends}));
  } else {
    console.error(error.message);
    process.exitCode = 1;
  }
});
