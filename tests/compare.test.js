// compare.test.js - tests for comparing Jira exports (HU5, second half). Works in Node and in the browser.
(function () {
  'use strict';

  const isNode = typeof require !== 'undefined';
  const P = isNode ? require('../parse.js') : window;
  const M = isNode ? require('../metrics.js') : window;
  const FIXTURES = isNode ? require('./fixtures.js') : window.FIXTURES;

  const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute);
  const same = (a, b) => a instanceof Date && b instanceof Date && a.getTime() === b.getTime();

  function snapshot(name) {
    const data = P.normalizeJiraRows(P.splitCsv(FIXTURES[name]), name);
    const reference = M.defaultReferenceTime(data.exportDate, data.referenceTime).time;
    return { fileName: name, exportDate: data.exportDate, latestUpdated: data.referenceTime, sessions: data.sessions, reference };
  }
  const row = (r, id) => r.rows.find((x) => x.id === id);

  // --- Reference time at 9:00 a. m. -------------------------------------------

  test('Referencia: fecha del nombre a las 9:00 a. m.', () => {
    const r = M.defaultReferenceTime(at(24, 0), at(24, 6, 50));
    assert.ok(same(r.time, at(24, 9)), '24-dic 9:00');
    assert.equal(r.source, 'file_date', 'origen');
  });

  test('Referencia: sin fecha en el nombre usa el último Updated y lo avisa', () => {
    const r = M.defaultReferenceTime(null, at(24, 6, 50));
    assert.ok(same(r.time, at(24, 6, 50)), 'último Updated');
    assert.equal(r.source, 'latest_update', 'origen');
    assert.equal(M.defaultReferenceTime(null, null).time, null, 'sin nada');
  });

  test('Referencia: un Updated después de las 9:00 gana (no se exporta antes de la última actualización)', () => {
    const r = M.defaultReferenceTime(at(24, 0), at(24, 10, 15));
    assert.ok(same(r.time, at(24, 10, 15)), 'último Updated');
    assert.equal(r.source, 'updated_after_follow_up', 'origen');
    assert.equal(M.defaultReferenceTime(at(17, 0), at(17, 9)).source, 'file_date', 'Updated justo a las 9:00');
  });

  test('Referencia real: los 4 exports quedan a las 9:00 de su fecha', () => {
    ['14', '17', '21', '24'].forEach((d) => {
      const s = snapshot(`jira_export_2026-12-${d}.csv`);
      assert.ok(same(s.reference, at(Number(d), 9)), `export ${d}`);
    });
  });

  // --- Order of the exports ---------------------------------------------------

  test('Exports: se ordenan por fecha y una misma fecha reemplaza a la anterior', () => {
    const e = (fileName, exportDate, referenceTime) => ({ fileName, exportDate, referenceTime });
    const list = M.orderExports([
      e('b_2026-12-24.csv', at(24, 0), at(24, 6)),
      e('a_2026-12-21.csv', at(21, 0), at(21, 6)),
      e('c_2026-12-24.csv', at(24, 0), at(24, 7)),
      e('sin_fecha.csv', null, at(18, 5)),
    ]);
    assert.equal(list.map((x) => x.fileName).join(','), 'sin_fecha.csv,a_2026-12-21.csv,c_2026-12-24.csv', 'orden');
    // Same day: a dated export (9:00) is newer than an undated one updated at 6:50.
    const sameDay = M.orderExports([e('2026-12-24.csv', at(24, 0), at(24, 6, 50)), e('sin_fecha.csv', null, at(24, 6, 50))]);
    assert.equal(sameDay.map((x) => x.fileName).join(','), 'sin_fecha.csv,2026-12-24.csv', 'orden por referencia propuesta');
  });

  // --- Comparison (cumulative) ------------------------------------------------

  test('Comparación real 21 → 24: acumulados', () => {
    const r = M.compareSnapshots(snapshot('jira_export_2026-12-21.csv'), snapshot('jira_export_2026-12-24.csv'));
    const tab = row(r, 'tabulation');
    assert.equal(`${tab.previousDetail.compliant}/${tab.previousDetail.denominator}`, '20/26', 'anterior');
    assert.equal(`${tab.currentDetail.compliant}/${tab.currentDetail.denominator}`, '28/37', 'actual');
    assert.equal((tab.delta * 100).toFixed(1), '-1.2', 'variación en puntos');
    const pairs = ['late', 'overdue', 'pending', 'exceptions', 'returned', 'rescheduled', 'cancelled', 'sessions', 'unscheduled']
      .map((id) => `${id} ${row(r, id).previous}→${row(r, id).current} (${row(r, id).delta})`);
    assert.equal(pairs.join(' | '), [
      'late 6→8 (2)', 'overdue 0→1 (1)', 'pending 1→2 (1)', 'exceptions 2→2 (0)', 'returned 3→3 (0)',
      'rescheduled 3→4 (1)', 'cancelled 3→3 (0)', 'sessions 43→48 (5)', 'unscheduled 4→4 (0)',
    ].join(' | '), 'conteos');
    const val = row(r, 'validation');
    assert.equal(`${val.previous.toFixed(2)} ${val.current.toFixed(2)}`, '14.68 14.68', 'mediana de validación');
    assert.equal(`${val.previousDetail.count} ${val.currentDetail.count}`, '24 34', 'n de la mediana');
  });

  test('Comparación: sin tasa en un export la variación es null', () => {
    const empty = { sessions: [], reference: at(10, 9) };
    const r = M.compareSnapshots(empty, snapshot('jira_export_2026-12-14.csv'));
    assert.equal(row(r, 'tabulation').previous, null, 'sin tasa anterior');
    assert.equal(row(r, 'tabulation').delta, null, 'sin variación');
  });

  // --- Period between the two exports -----------------------------------------

  test('Periodo real 21 → 24: 7 de 10 en 24 h, sin porcentaje (n < 15)', () => {
    const r = M.compareSnapshots(snapshot('jira_export_2026-12-21.csv'), snapshot('jira_export_2026-12-24.csv'));
    const p = r.period;
    assert.ok(same(p.from, at(21, 9)) && same(p.to, at(24, 9)), 'de 21-dic 9:00 a 24-dic 9:00');
    assert.equal(`${p.compliant} de ${p.total}`, '7 de 10', 'cumplidas del periodo');
    assert.equal(p.rate, null, 'sin porcentaje con n = 10');
    assert.equal(p.minForRate, 15, 'mínimo para porcentaje');
    assert.equal(p.keys.late.join(','), 'IMP-135,IMP-142', 'tarde');
    assert.equal(p.keys.overdue.join(','), 'IMP-150', 'vencida');
    assert.equal(p.keys.pending.join(','), 'IMP-143,IMP-145', 'pendientes, fuera del cálculo');
  });

  test('Periodo: Hora realizada en (anterior, actual]; porcentaje solo con n ≥ 15', () => {
    const mk = (key, realized, tabHours) => ({
      key, status: 'Validada', labels: [], reason: '', isDuplicate: false, incompleteTimes: [],
      realizedAt: realized, tabulatedAt: new Date(realized.getTime() + tabHours * 3600000),
    });
    const from = at(10, 9);
    const to = at(20, 9);
    const inside = Array.from({ length: 14 }, (_, i) => mk(`S${i + 1}`, at(11 + (i % 8), 10), i < 12 ? 3 : 30));
    // Realized exactly at the previous reference (out) and exactly at the current one (in, tabulated at once).
    const edges = [mk('EN-ANTERIOR', from, 3), mk('EN-ACTUAL', to, 0)];
    const p14 = M.periodTabulation(inside.concat(edges.slice(0, 1)), to, from, to);
    assert.equal(`${p14.compliant} de ${p14.total}`, '12 de 14', 'el límite anterior queda fuera');
    assert.equal(p14.rate, null, 'n = 14 sin porcentaje');
    const p15 = M.periodTabulation(inside.concat(edges), to, from, to);
    assert.equal(`${p15.compliant} de ${p15.total}`, '13 de 15', 'el límite actual entra');
    assert.equal(p15.rate.toFixed(3), '0.867', 'n = 15 con porcentaje');
  });
})();
