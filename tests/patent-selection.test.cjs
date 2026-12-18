const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const ts = require('typescript');
// Load the existing pure TypeScript helpers without a second test dependency.
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename);
const { patentHolders, patentSummary, supportsPatentFilter } = require('../src/lib/patentFilter.ts');
const { aggregateGeo } = require('../src/lib/geoAggregate.ts');
const { filterByTimeWindow } = require('../src/lib/people.ts');
const people = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/data/people_viz.json'), 'utf8')).people;
const person = people.find(p => p.total_patents > 0);

test('all five views expose the selection; current non-Domains populations agree', () => {
  for (const view of ['geo', 'taxonomy', 'cartesian', 'domains', 'list']) assert.equal(supportsPatentFilter(view), true);
  const expected = patentHolders(people, 'cartesian').map(p => p.id);
  assert.equal(expected.length, 624);
  for (const view of ['geo', 'taxonomy', 'list']) assert.deepEqual(patentHolders(people, view).map(p => p.id), expected);
});
test('current export uses reported-count fallback, not verified distinct patents', () => {
  assert.equal(people.some(p => p.patents?.length), false);
  assert.equal(aggregateGeo(people).patents, 3084);
  assert.equal(patentSummary(patentHolders(people, 'geo')).patents, 3084);
});
test('shared record IDs count once within the selected group', () => {
  const a = { ...person, id: 'a', total_patents: 2, patents: [{ epo_id: 'one' }, { epo_id: 'shared' }] };
  const b = { ...person, id: 'b', total_patents: 1, patents: [{ epo_id: 'shared' }] };
  assert.equal(aggregateGeo([a, b]).patents, 2);
  assert.equal(aggregateGeo([b]).patents, 1);
});
test('missing records and an empty population remain defined', () => {
  const fallback = { ...person, id: 'fallback', total_patents: 3, patents: [] };
  assert.equal(aggregateGeo([fallback, fallback]).patents, 3);
  assert.equal(aggregateGeo([]).patents, 0);
  assert.deepEqual(patentSummary([]), { people: 0, patents: 0 });
});
test('period selects researchers, not patent dates', () => {
  const active = { ...person, last_year: new Date().getFullYear(), patents: [{ epo_id: 'old', year: 1980 }] };
  const selected = filterByTimeWindow([active], 'last5');
  assert.equal(selected.length, 1);
  assert.equal(aggregateGeo(selected).patents, 1);
});
