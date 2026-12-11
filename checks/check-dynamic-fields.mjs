import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
const server = await createServer({ configLoader: "runner", cacheDir: "/tmp/openalice-fields-check-cache", optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
try {
  const { buildFieldScene, interpolateFieldScene, sceneMosaic } = await server.ssrLoadModule('/src/lib/dynamicFields.ts');
  const { filterByTimeWindow, personPaperCountForWindow } = await server.ssrLoadModule('/src/lib/people.ts');
  const { computeRings, TAX_UNI_COUNTRY } = await server.ssrLoadModule('/src/lib/taxonomy.ts');
  const data = JSON.parse(readFileSync('public/data/people_taxonomy.json','utf8'));
  const {people, taxonomy} = data;
  const report=[];
  const scenes=[];
  for(const scope of ['Nordics','country:SE','country:FI','KTH','Stockholm University','Karolinska Institutet','Copenhagen Business School (CBS)']) {
    for(const period of ['all','last5']) {
      const population=filterByTimeWindow(people.filter(p=>scope==='Nordics' || (scope.startsWith('country:') ? TAX_UNI_COUNTRY.get(p.university)===scope.slice(8) : p.university===scope)),period);
      const scene=buildFieldScene(taxonomy,people,population,period,scope==='Nordics'||scope.startsWith('country:'));
      scenes.push(scene);
      const major=scene.arcs.filter(n=>n.depth===1);
      assert.equal(scene.classified,population.filter(p=>p.tax_path?.length).length);
      assert.ok(Math.abs(major.reduce((s,n)=>s+n.x1-n.x0,0)-2*Math.PI)<1e-10);
      assert.deepEqual(major.map(n=>n.data.name),taxonomy.children.map(n=>n.name));
      const groups=Map.groupBy([...scene.blocks.values()].filter(b=>b.weight>0), b=>b.path);
      for(const blocks of groups.values()) {
        const total=blocks.reduce((s,b)=>s+b.weight,0);
        assert.ok(Math.abs(blocks.reduce((s,b)=>s+(b.u1-b.u0)*(b.v1-b.v0),0)-1)<1e-10);
        for(const b of blocks) {
          assert.ok(Math.abs((b.u1-b.u0)*(b.v1-b.v0)-b.weight/total)<1e-10,'polar area proportional to period weight');
          assert.ok(Math.abs(b.shares.reduce((a,b)=>a+b,0)-1)<1e-10);
          if(!b.owner.isUni) assert.equal(b.weight,personPaperCountForWindow(b.owner,period));
        }
      }
      report.push({scope,period,classified:scene.classified,leading:major.filter(n=>n.value>0).sort((a,b)=>b.value-a.value).slice(0,3).map(n=>({field:n.data.name,people:n.value,share:(100*n.value/scene.classified).toFixed(2)}))});
    }
  }
  const from=scenes[6], to=scenes[10]; // KTH -> Karolinska
  const rings=computeRings(900,900);
  const t0=performance.now();
  for(const t of [0,.15,.5,.85,1]) {
    const frame=interpolateFieldScene(from,to,t);
    const majors=frame.arcs.filter(n=>n.depth===1);
    assert.ok(Math.abs(majors.reduce((s,n)=>s+n.x1-n.x0,0)-2*Math.PI)<1e-10);
    for(const b of frame.blocks.values()) {
      assert.ok(b.u0<=b.u1 && b.v0<=b.v1,JSON.stringify({t,id:b.id,u0:b.u0,u1:b.u1,v0:b.v0,v1:b.v1}));
      assert.ok(b.u0>=0 && b.u1<=1 && b.v0>=0 && b.v1<=1,'inside field');
    }
    const mosaic=sceneMosaic(frame,rings);
    assert.ok(mosaic.tiles.every(tile=>!tile.d.includes('NaN')));
  }
  const midpoint=interpolateFieldScene(from,to,.5);
  const interrupted=interpolateFieldScene(midpoint,scenes[8],0);
  assert.deepEqual(interrupted.arcs.map(n=>[n.x0,n.x1]),midpoint.arcs.map(n=>[n.x0,n.x1]));
  // Multiple interrupted reversals must start exactly at the last displayed geometry,
  // including temporarily invisible blocks, rather than snapping to any old target.
  let displayed=midpoint;
  for (const destination of [from, to, scenes[0], scenes[8]]) {
    const restart=interpolateFieldScene(displayed,destination,0);
    assert.deepEqual(sceneMosaic(restart,rings),sceneMosaic(displayed,rings));
    displayed=interpolateFieldScene(displayed,destination,.37);
    assert.ok(sceneMosaic(displayed,rings).tiles.every(tile=>!/(NaN|Infinity)/.test(tile.d)));
  }
  const empty=buildFieldScene(taxonomy,people,[],'all',false);
  assert.equal(empty.classified,0); assert.equal(sceneMosaic(empty,rings).tiles.length,0);
  const {disciplineSelection,leadingCountriesInArea,leadingInstitutionsInArea}=await server.ssrLoadModule('/src/lib/disciplineSelection.ts');
  const area='Physics and Astronomy›Atomic and Molecular Physics, and Optics›Quantum and electron transport phenomena';
  assert.deepEqual(leadingCountriesInArea(people,area),[{country:'SE',count:183}]);
  assert.equal(leadingInstitutionsInArea(people,area)[0].count,65);
  const se=[...TAX_UNI_COUNTRY].filter(([,country])=>country==='SE').map(([uni])=>uni);
  const dk=[...TAX_UNI_COUNTRY].find(([,country])=>country==='DK')[0];
  const sample=(university,count)=>Array.from({length:count},()=>({university,tax_path:area.split('›')}));
  const independent=[...sample(se[0],3),...sample(se[1],3),...sample(dk,5)];
  assert.deepEqual(leadingCountriesInArea(independent,area),[{country:'SE',count:6}]);
  assert.deepEqual(leadingInstitutionsInArea(independent,area),[{university:dk,count:5}]);
  assert.equal(leadingCountriesInArea([...sample(se[0],3),...sample(dk,3)],area).length,2,'retain tied countries');
  assert.deepEqual(leadingCountriesInArea([],area),[]);
  assert.deepEqual(leadingInstitutionsInArea(people,'Missing field'),[]);
  const geometryBefore=from.arcs.map(n=>[n.x0,n.x1,n.value]);
  assert.equal(disciplineSelection(from,area,rings).count,14);
  assert.equal(disciplineSelection(scenes[2],area,rings).count,183);
  assert.equal(disciplineSelection(to,area,rings).count,0);
  assert.equal(disciplineSelection(to,area,rings).outline,null,'empty selection keeps identity without fake area');
  assert.equal(disciplineSelection(empty,area,rings).share,0);
  assert.deepEqual(from.arcs.map(n=>[n.x0,n.x1,n.value]),geometryBefore,'pin does not reweight the map');
  const selectionStart=disciplineSelection(from,area,rings);
  const selectionMid=disciplineSelection(midpoint,area,rings);
  assert.notEqual(selectionStart.outline,selectionMid.outline,'pin outline follows interpolated geometry');
  assert.ok(selectionMid.outline && !selectionMid.outline.includes('NaN'));
  console.log(JSON.stringify({checks:'pass',average_math_frame_ms:(performance.now()-t0)/5,profiles:report},null,2));
} finally { await server.close(); }
