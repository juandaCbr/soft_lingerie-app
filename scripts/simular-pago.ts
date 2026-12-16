// Fase 4. Comando de consola para pruebas locales. Solo acepta nombres de escenarios ficticios.
import { scenarios } from '../tests/payments/simulator/provider';
import { runScenario } from '../tests/payments/simulator/run';

async function main() {
  const args = process.argv.slice(2);
  const scenario = scenarios.find(name => args[0] === name);
  if (!scenario || args.length !== 1) {
    console.log('Uso: node --import tsx scripts/simular-pago.ts <escenario>');
    console.log('Escenarios disponibles:', scenarios.join(', '));
    if (args.length) process.exitCode = 1;
    return;
  }
  console.log('Simulación local sin dinero real ·', scenario);
  console.table(await runScenario(scenario));
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
