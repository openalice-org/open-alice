// Run with the CommonJS output directory from the focused TypeScript compile.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const compiled = path.resolve(process.argv[2]);
const { scatterScopeGroups } = require(path.join(compiled, 'lib/scatterScopeGroups.js'));
const { universityCountryMap, peopleForScope } = require(path.join(compiled, 'lib/institutions.js'));
const { filterByTimeWindow } = require(path.join(compiled, 'lib/people.js'));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);
const person = (id, university, x, sensing) => ({
  id, university, country: 'SE', x, y: -x,
  sensing_share: sensing, communication_share: 0, computing_share: 1 - sensing,
});
const sample = [person('1', 'Small', -1, 1), ...['2', '3', '4'].map(id => person(id, 'Large', 1, 0))];
const mapping = new Map([['Small', 'SE'], ['Large', 'SE']]);
const axes = scatterScopeGroups(sample, 'Nordics', 'cartesian', mapping);
assert.equal(axes.length, 1);
near(axes[0].x, 0.5); // An equal university average would wrongly be zero.
near(axes[0].y, -0.5);
const domains = scatterScopeGroups(sample, 'Nordics', 'domains', mapping);
near(domains[0].x, (0.5 + 3 * 0.8) / 4);
near(domains[0].y, (0.1 + 3 * 0.86) / 4);
sample[0].country = 'CN'; // Affiliation must not override picker membership.
assert.equal(scatterScopeGroups(sample, 'Nordics', 'cartesian', mapping)[0].count, 4);
assert.deepEqual(scatterScopeGroups(sample, 'Small', 'cartesian', mapping), []);
assert.deepEqual(scatterScopeGroups([], 'Nordics', 'domains', mapping), []);
const missing = { ...person('5', 'Small', 0, 0), computing_share: null };
const partial = scatterScopeGroups([...sample, missing], 'Nordics', 'domains', mapping)[0];
assert.equal(partial.count, 4);
assert.equal(partial.totalCount, 5);
near(partial.x, domains[0].x);

const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/data/people_viz.json')));
const countries = universityCountryMap(data.people);
assert.equal(new Set(data.people.map(p => p.id)).size, data.people.length);
let cases = 0;
for (const window of ['all', 'last5', 'last10']) {
  const active = filterByTimeWindow(data.people, window);
  for (const mode of ['cartesian', 'domains']) {
    const groups = scatterScopeGroups(active, 'Nordics', mode, countries);
    assert.equal(groups.length, 8);
    for (const group of groups) {
      const members = peopleForScope(active, group.scope, countries).filter(p => mode === 'cartesian'
        ? Number.isFinite(p.x) && Number.isFinite(p.y)
        : [p.sensing_share, p.communication_share, p.computing_share].every(v => v != null && Number.isFinite(v) && v >= 0)
          && p.sensing_share + p.communication_share + p.computing_share > 0);
      assert.equal(group.count, members.length);
      // Independent direct researcher reduction, with no university centroids.
      const mean = (component) => members.reduce((sum, p) => {
        if (mode === 'cartesian') return sum + p[component];
        const total = p.sensing_share + p.communication_share + p.computing_share;
        return sum + (component === 'x'
          ? (p.sensing_share * .5 + p.communication_share * .2 + p.computing_share * .8) / total
          : (p.sensing_share * .1 + p.communication_share * .86 + p.computing_share * .86) / total);
      }, 0) / members.length;
      near(group.x, mean('x'));
      near(group.y, mean('y'));
      const universities = scatterScopeGroups(peopleForScope(active, group.scope, countries), group.scope, mode, countries);
      assert.equal(universities.reduce((sum, g) => sum + g.count, 0), group.count);
      assert.ok(universities.every(g => !g.scope.startsWith('country:')));
      cases++;
    }
  }
}
console.log(`Passed unequal-university weighting, missing data, membership, empty scopes and ${cases} real country/view/period cases.`);
