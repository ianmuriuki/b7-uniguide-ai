/** Minimal test harness: suites, assertions, pass/fail reporting, JSON loading. */
export function createSuite(name) {
  const tests = [];
  return {
    name,
    test(testName, fn) { tests.push({ testName, fn }); },
    async run() {
      const results = [];
      for (const { testName, fn } of tests) {
        try { await fn(); results.push({ name: testName, passed: true }); } catch (error) { results.push({ name: testName, passed: false, error: error.message }); }
      }
      const passed = results.filter((r) => r.passed).length;
      console.group(`${name}: ${passed}/${results.length} passed`);
      results.forEach((r) => (r.passed ? console.log(`PASS  ${r.name}`) : console.error(`FAIL  ${r.name} — ${r.error}`)));
      console.groupEnd();
      return { suite: name, total: results.length, passed, failed: results.length - passed, results };
    },
  };
}

const show = (v) => { try { return JSON.stringify(v); } catch { return String(v); } };
export const assert = {
  ok(condition, message = 'expected condition to be true') { if (!condition) throw new Error(message); },
  equal(actual, expected, message = '') { if (actual !== expected) throw new Error(`${message} expected ${show(expected)} but got ${show(actual)}`.trim()); },
  deepEqual(actual, expected, message = '') { if (show(actual) !== show(expected)) throw new Error(`${message} expected ${show(expected)} but got ${show(actual)}`.trim()); },
  includes(collection, item, message = '') { if (!collection || !collection.includes(item)) throw new Error(`${message} expected ${show(collection)} to include ${show(item)}`.trim()); },
  approx(actual, expected, epsilon = 0.01, message = '') { if (typeof actual !== 'number' || Math.abs(actual - expected) > epsilon) throw new Error(`${message} expected ≈${expected} (±${epsilon}) but got ${actual}`.trim()); },
};

export async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Cannot load ${path}: HTTP ${response.status}`);
  return response.json();
}

export async function loadKnowledge(base = '../knowledge/') {
  const [kb, courses, regulations, intents] = await Promise.all(['kb.json', 'courses.json', 'regulations.json', 'intents.json'].map((f) => loadJson(base + f)));
  return { kb, courses, regulations, intents };
}