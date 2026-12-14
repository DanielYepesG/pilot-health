// config.test.js - tests for the local configuration (config.local.js). Invented keys only. Works in Node and in the browser.
(function () {
  'use strict';

  const isNode = typeof require !== 'undefined';
  const P = isNode ? require('../parse.js') : window;
  const FIXTURES = isNode ? require('./fixtures.js') : window.FIXTURES;
  const NAME = 'jira_export_2026-12-24.csv';
  const load = (...map) => P.normalizeJiraRows(P.splitCsv(FIXTURES[NAME]), NAME, ...map);

  test('Configuración: sin config.local.js se usan las claves ficticias', () => {
    const r = P.resolveCityConfig(undefined);
    assert.equal(r.source, 'default', 'origen');
    assert.equal(r.problem, null, 'sin problema');
    assert.equal(r.parentToCity, P.PARENT_TO_CITY, 'tabla ficticia');
  });

  test('Configuración: config.local.js reemplaza toda la tabla, sin mezclar claves ficticias', () => {
    const r = P.resolveCityConfig({ parentToCity: { ' ABC-1 ': ' Ciudad Uno ' } });
    assert.equal(r.source, 'local', 'origen');
    assert.equal(JSON.stringify(r.parentToCity), '{"ABC-1":"Ciudad Uno"}', 'solo las claves locales, sin espacios');
    assert.ok(P.PARENT_TO_CITY['IMP-7'] === 'Chile', 'la tabla ficticia no cambia');
  });

  test('Configuración: un config.local.js mal escrito usa las ficticias y lo avisa', () => {
    [{}, { parentToCity: {} }, { parentToCity: [] }, { parentToCity: { 'ABC-1': 7 } }, { parentToCity: { 'ABC-1': '' } }, null, 'x'].forEach((bad) => {
      const r = P.resolveCityConfig(bad);
      assert.equal(r.source, 'default', `origen con ${JSON.stringify(bad)}`);
      assert.ok(r.problem, `avisa con ${JSON.stringify(bad)}`);
    });
  });

  test('Configuración: el export usa la tabla que recibe; sin tabla, la ficticia', () => {
    const local = load({ 'IMP-7': 'Ciudad Uno' });
    const transport = local.sessions.filter((s) => s.parent === 'IMP-7');
    assert.ok(transport.length > 0 && transport.every((s) => s.city === 'Ciudad Uno'), 'clave local');
    assert.ok(local.sessions.filter((s) => s.parent !== 'IMP-7').every((s) => s.city === 'Sin ciudad'), 'claves que faltan');
    assert.ok(local.issues.some((i) => i.reason.includes('sin ciudad configurada')), 'las claves que faltan se reportan');
    assert.equal(load().sessions.filter((s) => s.city === 'Sin ciudad').length, 0, 'tabla ficticia');
  });
})();
