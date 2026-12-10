// parse.test.js - tests for parse.js (works in Node and in the browser).
(function () {
  'use strict';

  const { parseJiraDate, splitCsv, toDatetimeLocalValue, parseDatetimeLocalValue } =
    typeof require !== 'undefined' ? require('../parse.js') : window;

  test('splitCsv: comillas, comas, comillas escapadas y saltos dentro de un campo', () => {
    const rows = splitCsv('﻿a,b,c\r\n"uno, dos","dice ""hola""","línea 1\nlínea 2"\r\n,,\r\n');
    assert.equal(rows.length, 3, 'filas');
    assert.equal(rows[0][0], 'a', 'BOM quitado');
    assert.equal(rows[1][0], 'uno, dos', 'coma dentro de comillas');
    assert.equal(rows[1][1], 'dice "hola"', 'comillas escapadas');
    assert.equal(rows[1][2], 'línea 1\nlínea 2', 'salto dentro de comillas');
    assert.equal(rows[2].length, 3, 'campos vacíos');
  });

  test('splitCsv: texto vacío y última línea sin salto', () => {
    assert.equal(splitCsv('').length, 0, 'vacío');
    assert.equal(splitCsv('a,b\n1,2')[1][1], '2', 'sin salto final');
  });

  test('Campo de fecha y hora: ida y vuelta en hora local', () => {
    const date = new Date(2026, 11, 24, 6, 50);
    assert.equal(toDatetimeLocalValue(date), '2026-12-24T06:50', 'a texto');
    assert.equal(parseDatetimeLocalValue('2026-12-24T06:50').getTime(), date.getTime(), 'a fecha');
    assert.equal(parseDatetimeLocalValue('2026-12-24T18:00:00').getHours(), 18, 'con segundos');
    assert.equal(toDatetimeLocalValue(null), '', 'null');
    ['', '2026-12-24', '2026-02-31T10:00', '2026-12-24T25:00', 'hola'].forEach((v) =>
      assert.equal(parseDatetimeLocalValue(v), null, `"${v}"`));
  });

  function expectDate(text, y, mo, d, h, mi, hasTime) {
    const result = parseJiraDate(text);
    assert.ok(result, `"${text}" debería leerse`);
    const dt = result.date;
    assert.equal(dt.getFullYear(), y, `${text} año`);
    assert.equal(dt.getMonth(), mo, `${text} mes`);
    assert.equal(dt.getDate(), d, `${text} día`);
    assert.equal(dt.getHours(), h, `${text} hora`);
    assert.equal(dt.getMinutes(), mi, `${text} minutos`);
    assert.equal(result.hasTime, hasTime, `${text} hasTime`);
  }

  test('parseJiraDate: formato del brief (10/Dec/26 8:30 AM)', () => {
    expectDate('10/Dec/26 8:30 AM', 2026, 11, 10, 8, 30, true);
  });

  test('parseJiraDate: día de un dígito y hora PM (9/Dec/26 2:30 PM)', () => {
    expectDate('9/Dec/26 2:30 PM', 2026, 11, 9, 14, 30, true);
  });

  test('parseJiraDate: 12 AM es medianoche (22/Dec/26 12:01 AM)', () => {
    expectDate('22/Dec/26 12:01 AM', 2026, 11, 22, 0, 1, true);
  });

  test('parseJiraDate: 12 PM es mediodía (14/Dec/26 12:00 PM)', () => {
    expectDate('14/Dec/26 12:00 PM', 2026, 11, 14, 12, 0, true);
  });

  test('parseJiraDate: fecha sin hora (11/Dec/26) queda marcada', () => {
    expectDate('11/Dec/26', 2026, 11, 11, 0, 0, false);
  });

  test('parseJiraDate: tolera espacios alrededor', () => {
    expectDate('  15/Dec/26 6:30 PM ', 2026, 11, 15, 18, 30, true);
  });

  test('parseJiraDate: vacío o inválido devuelve null', () => {
    ['', '   ', 'mañana', '2026-12-10', '10/Dic/26 8:30 AM', '31/Feb/26', '10/Dec/26 13:00 PM', '10/Dec/26 8:61 AM', null, undefined]
      .forEach((text) => assert.equal(parseJiraDate(text), null, `"${text}"`));
  });

  test('parseJiraDate: diferencia exacta de 24 h entre dos fechas', () => {
    const a = parseJiraDate('10/Dec/26 6:30 PM').date;
    const b = parseJiraDate('11/Dec/26 6:30 PM').date;
    assert.equal((b - a) / 3600000, 24, 'horas');
  });
})();
