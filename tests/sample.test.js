// sample.test.js - tests for the "Cargar datos de ejemplo" button (reading part). Works in Node and in the browser.
(function () {
  'use strict';

  const isNode = typeof require !== 'undefined';
  const P = isNode ? require('../parse.js') : window;
  const FIXTURES = isNode ? require('./fixtures.js') : window.FIXTURES;

  // Fake server: answers like fetch() with the fictional CSVs. No network in the tests.
  const server = (requested = []) => (url) => {
    requested.push(url);
    const text = FIXTURES[url.split('/').pop()];
    return Promise.resolve({ ok: text !== undefined, status: text !== undefined ? 200 : 404, text: () => Promise.resolve(text) });
  };
  const failure = (promise) => promise.then(() => null, (err) => err);

  test('Ejemplo: la lista son los 7 CSV de datos_ficticios/ y la app reconoce todos', () => {
    assert.equal(P.SAMPLE_FILES.slice().sort().join(','), Object.keys(FIXTURES).sort().join(','), 'archivos');
    const kinds = P.SAMPLE_FILES.map((name) => P.detectFileKind(P.splitCsv(FIXTURES[name])[0]));
    assert.equal(kinds.sort().join(','), 'hours,jira,jira,jira,jira,sus,whatsapp', 'tipos');
  });

  test('Ejemplo: lee los 7 archivos con rutas relativas (GitHub Pages los sirve en una subcarpeta)', async () => {
    const requested = [];
    const entries = await P.fetchSampleFiles(server(requested));
    assert.equal(entries.length, 7, 'archivos');
    assert.ok(requested.every((url) => url.startsWith('datos_ficticios/')), 'rutas relativas');
    assert.ok(entries.every((e) => e.text === FIXTURES[e.name]), 'cada texto con su nombre');
  });

  test('Ejemplo: si falta un archivo (404) falla completo, no carga datos a medias', async () => {
    const good = server();
    const err = await failure(P.fetchSampleFiles((url) => (
      url.endsWith('sus_respuestas.csv') ? Promise.resolve({ ok: false, status: 404, text: () => Promise.resolve('<html>') }) : good(url))));
    assert.ok(err && err.message.includes('sus_respuestas.csv'), 'el error dice qué archivo');
  });

  test('Ejemplo: si el navegador bloquea la lectura (file://) falla con un error, también sin fetch', async () => {
    assert.ok(await failure(P.fetchSampleFiles(() => Promise.reject(new TypeError('Failed to fetch')))), 'bloqueado');
    assert.ok(await failure(P.fetchSampleFiles(() => { throw new Error('blocked'); })), 'error inmediato');
    assert.ok(await failure(P.fetchSampleFiles(undefined)), 'sin fetch');
  });
})();
