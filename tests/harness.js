// harness.js - tiny test harness shared by Node (tests/run.js) and the browser (tests/index.html).
// Defines global test() and assert helpers; no external libraries.

(function (root) {
  'use strict';

  const registered = [];

  function test(name, fn) {
    registered.push({ name, fn });
  }

  function format(value) {
    if (value instanceof Date) return value.toString();
    return JSON.stringify(value);
  }

  const assert = {
    equal(actual, expected, message) {
      if (actual !== expected) {
        throw new Error(`${message || 'equal'}: esperado ${format(expected)}, obtenido ${format(actual)}`);
      }
    },
    ok(value, message) {
      if (!value) throw new Error(message || 'se esperaba un valor verdadero');
    },
  };

  // Tests run one by one; a test may be async (return a promise).
  async function runAll() {
    const results = [];
    for (const { name, fn } of registered) {
      try {
        await fn();
        results.push({ name, passed: true });
      } catch (err) {
        results.push({ name, passed: false, error: err.message });
      }
    }
    return results;
  }

  root.test = test;
  root.assert = assert;
  root.runAll = runAll;
})(typeof globalThis !== 'undefined' ? globalThis : this);
