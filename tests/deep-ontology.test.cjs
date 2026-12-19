const fs = require('node:fs');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const ts = require('typescript');

// Load the same pure TypeScript helpers used by the views.
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, filename);

const { mockShards, shardWindow } = require('../src/fields/mockShards.ts');
const { buildIndex, layerKeys, layers, matchesInPeriod, readLayer } = require('../src/fields/layers.ts');
const { domainPolygon } = require('../src/fields/domainPolygon.ts');
const { universityCountryMap, NORDICS_SCOPE } = require('../src/lib/institutions.ts');
const { filterByTimeWindow, personPaperCountForWindow } = require('../src/lib/people.ts');
const dataset = require('../public/data/people_viz.json');
const { photonics, nanofab } = mockShards(dataset);
const cohorts = {
  quantum: dataset.people,
  photonics: photonics.dataset.people,
  nanofab: nanofab.dataset.people,
};
const countries = universityCountryMap(cohorts.quantum);

test('simulated profiles use aliases for borrowed identities and retain stable IDs', () => {
  const quantumIds = new Set(cohorts.quantum.map(p => p.id));
  const aliases = new Map();
  for (const mock of [photonics, nanofab]) {
    assert.equal(mock.dataset.meta.simulated, true);
    for (const p of mock.dataset.people) {
      if (quantumIds.has(p.id)) {
        assert.match(p.name, /^Demo researcher \d+$/);
        assert.ok(mock.shared.has(p.id));
      }
      if (aliases.has(p.id)) assert.equal(p.name, aliases.get(p.id));
      aliases.set(p.id, p.name);
      assert.ok(p.shardProfile.papers.every(w => w.wid < 0));
    }
  }
  assert.ok([...aliases.keys()].some(id => quantumIds.has(id)));
});

test('one-year windows require activity in that year and include both boundaries', () => {
  const p = { first_year: 1990, last_year: 2005, yearly: { 1990: { papers: 2 }, 2005: { papers: 1 } } };
  assert.deepEqual(filterByTimeWindow([p], '1991-2004'), []);
  assert.equal(personPaperCountForWindow(p, '1990-2005'), 3);
  assert.equal(personPaperCountForWindow(p, '2005-2005'), 1);
  const recent = shardWindow(cohorts.photonics, '2022-2022');
  assert.ok(recent.length && recent.length < cohorts.photonics.length);
  for (const person of recent) {
    assert.equal(person.quantum_papers, person.yearly[2022].papers);
    assert.ok(person.shardProfile.papers.every(work => work.year === 2022));
  }
});

test('layers highlight a subset, while the combined count deduplicates all three fields', () => {
  assert.equal(layerKeys.length, 12);
  assert.deepEqual(new Set(layerKeys.map(key => layers[key].group)), new Set(['Methods', 'Modalities', 'Materials']));
  const matches = matchesInPeriod(buildIndex(cohorts, 'graphene'), 'all');
  const selected = cohorts.quantum.slice(0, 100);
  const reading = readLayer('graphene', matches, cohorts, countries, selected, 'quantum', NORDICS_SCOPE, false);
  assert.equal(reading.total, selected.length);
  assert.deepEqual([...reading.works.keys()], selected.filter(p => matches.quantum.has(p.id)).map(p => p.id));
  const ids = new Set();
  for (const [field, people] of Object.entries(cohorts)) {
    const matched = people.filter(p => matches[field].has(p.id));
    assert.equal(reading.fields[field], matched.length);
    for (const p of matched) ids.add(p.id);
  }
  assert.equal(reading.distinct, ids.size);
  assert.ok(reading.distinct < Object.values(reading.fields).reduce((a, b) => a + b));
});

test('all layers respect geography, years and patent-holder selection across fields', () => {
  for (const key of layerKeys) {
    const index = buildIndex(cohorts, key);
    const hits = matchesInPeriod(index, '2017-2022');
    const included = p => countries.get(p.university) === 'SE' && p.total_patents > 0;
    const reading = readLayer(key, hits, cohorts, countries, cohorts.quantum.filter(included), 'quantum', 'country:SE', true);
    for (const [field, people] of Object.entries(cohorts)) {
      const expected = people.filter(p => included(p) &&
        index[field].get(p.id)?.some(([year]) => year >= 2017 && year <= 2022));
      assert.equal(reading.fields[field], expected.length);
    }
  }
});

test('the cluster polygon has one vertex per field domain', () => {
  for (const [slug, n] of [['photonics', 4], ['nanofab', 5]]) {
    const shape = domainPolygon(slug, 1200, 900, false);
    assert.equal(shape.vertices.length, n);
    for (const p of cohorts[slug]) {
      assert.equal(p.shardProfile.shares.length, n);
      assert.ok(Math.abs(p.shardProfile.shares.reduce((a, b) => a + b) - 1) < 1e-8);
      const { cx, cy } = shape.project(p);
      assert.ok(Number.isFinite(cx) && Number.isFinite(cy));
    }
  }
});
