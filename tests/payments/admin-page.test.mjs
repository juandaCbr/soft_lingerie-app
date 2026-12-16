// Fase 12. Renderiza el componente de servidor con esbuild, React y dobles locales. Sin sesión ni red.
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const result = await build({ entryPoints: ['app/admin/pedidos/pagos/page.tsx'], bundle: true,
  write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
  external: ['next/*','react/*','@/app/lib/admin-auth'] });

async function render(enabled, admin, count = 1, version = 1) {
  const mod = {};
  const row = { referencia_intento: 'A', version, estado: 'DECLINED', en_revision: true, monto_cop: 7500,
    ambiente: 'test', eventos_pago: [{ version: 1, registrado_en: '2026-12-15T16:00:00Z', estado_observado: 'APPROVED', revision: 'CONFLICT' }] };
  const db = {
    from() { return this; }, select() { return this; }, eq() { return this; },
    maybeSingle() { return { data: { estado_pago: 'PENDIENTE' } }; },
    order() { return { data: [row], count }; },
  };
  const auth = {
    assertAdminSession() { assert.ok(enabled); return { ok: admin }; },
    getServiceClient() { assert.ok(admin); return db; },
  };
  function resolve(name) {
    if (name === '@/app/lib/admin-auth') return auth;
    if (name === 'next/navigation') return { notFound() { throw new Error('404'); } };
    if (name === 'next/link') return 'a';
    assert.equal(name, 'react/jsx-runtime');
    return require(name);
  }
  // Solo se evalúa el componente del repositorio con sus dependencias controladas.
  new Function('module', 'require', 'process', result.outputFiles[0].text)(mod, resolve,
    { env: { NEXT_PUBLIC_ADMIN_PAYMENT_HISTORY: enabled ? 'true' : undefined } });
  return renderToStaticMarkup(await mod.exports.default({ searchParams: Promise.resolve({ pedido: 'demo' }) }));
}

test('la opción apagada y la sesión sin permisos impiden acceder al historial', async () => {
  await assert.rejects(render(false, true), /404/);
  await assert.rejects(render(true, false), /404/);
});
test('no interpreta respuestas truncadas como historial completo', async () => {
  assert.match(await render(true, true, 2), /No se pudo verificar/);
  assert.match(await render(true, true, 1, 2), /No se pudo verificar/);
});
test('muestra la discrepancia y distingue el ambiente de prueba', async () => {
  const html = await render(true, true);
  assert.match(html, /Revisión requerida/);
  assert.match(html, /Pruebas/);
  assert.match(html, /CONFLICT/);
});
