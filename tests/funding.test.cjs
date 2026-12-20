const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const cache = new Map();
function load(file) {
  file = path.resolve(__dirname, '../src', file);
  if (file.endsWith('.json')) return JSON.parse(fs.readFileSync(file, 'utf8'));
  if (cache.has(file)) return cache.get(file);
  const mod = {exports:{}}; cache.set(file, mod.exports);
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
  new Function('require','exports','module',js)(name => load(path.resolve(path.dirname(file), name.endsWith('.json') ? name : name + '.ts')), mod.exports, mod);
  return mod.exports;
}
const { projects, activeProject, fundingTotal, leadIds, projectById, projectsByPerson, projectsInScope, ALL_PROJECTS, FUNDING_LAST_YEAR } = load('funding/fundingData.ts');
const graphene = projectById.get('cordis:H2020:881603');
const swedish = projectById.get('swecris:2020-00805_Vinnova');
const simone = projectById.get('swecris:2021-05624_VR');
const { timelineRow, scopedTimelineRow, hasProjectLink, projectSeries, axisScale, orderBy } = load('funding/projectTimeline.ts');
const { citationsByYear } = load('funding/projectCitations.ts');
const snapshot = load('../public/data/funding/project-citations.json');
const { portfolioTrees, sizeTrees, portfolioLayout, placeChildren, treeYears, listYears, classifyProjects, domainCounts, projectContribution, paperAddresses, outputSelection } = load('funding/portfolioTree.ts');
const treemapRows = projectsInScope(projects, 'Nordics').filter(hasProjectLink).map(timelineRow);
const leaves = root => root.tile ? [root] : root.children.flatMap(leaves);

test('treemap hints stay inside large tiles and within the chart at small edges', () => {
  const { hintPosition } = load('funding/portfolioTree.ts');
  const chart = {w:1174,h:700};
  const hint = {w:160,h:68};
  const tile = {x:0,y:0,w:412,h:352};
  const {left,top} = hintPosition(tile, hint, chart);
  assert.equal(left + hint.w/2, tile.w/2);
  assert.ok(top > tile.h/2 && top + hint.h <= tile.h);
  for (const x of [0, 1150]) for (const y of [0, 680]) {
    const pos = hintPosition({x,y,w:24,h:20},hint,chart);
    assert.ok(pos.left >= 0 && pos.left + hint.w <= chart.w);
    assert.ok(pos.top >= 0 && pos.top + hint.h <= chart.h);
    assert.ok(pos.top >= y+20 || pos.top + hint.h <= y);
  }
});

test('Sensing uses project text within its parent, with distinct totals despite overlapping matches', () => {
  const { projectSensingCounts, matchesProjectDomain, sensingTerm } = load('funding/portfolioTree.ts');
  const people = JSON.parse(fs.readFileSync(path.resolve(__dirname,'../public/data/people_viz.json'))).people;
  for (const currency of ['EUR','SEK']) {
    const rows = treemapRows.filter(r=>r.project.currency === currency && projectContribution(r,'country:SE','all')>0);
    const domains = classifyProjects(rows,people);
    const subset = area => rows.filter(r=>matchesProjectDomain(r.project.id,domains,'sensing',area));
    const parent = subset(null);
    assert.equal(parent.length,currency === 'EUR' ? 64 : 937);
    const counts = projectSensingCounts(rows,domains);
    const matched = new Set();
    for (const key of ['detection','imaging','position']) {
      const selected = subset(key);
      assert.equal(counts['sensing/'+key],selected.length);
      assert.ok(selected.length > 0);
      for (const r of selected) {
        assert.ok(parent.includes(r));
        assert.ok(sensingTerm(r.project.id,key));
        matched.add(r);
      }
    }
    assert.ok(matched.size < parent.length);
    assert.ok(matched.size < Object.values(counts).reduce((a,b)=>a+b,0));
  }
});

test('output totals and project counts match the visible treemap including shared and uncited papers', () => {
  for (const area of ['Papers','Citations']) {
   const tree = portfolioTrees(treemapRows,'Nordics',area,[],snapshot);
   for (const period of ['all','2013-2018','2026-2026','2027-2030']) {
    const summary = outputSelection(treemapRows,'Nordics',period,area,snapshot);
    const [root] = sizeTrees(tree,period);
    assert.equal(summary.total,Math.round(root.value));
    assert.deepEqual(summary.projects,new Set(leaves(root).filter(t=>t.value>0).map(t=>t.tile.row.project.id)));
   }
  }
});

test('RBI-T-WINNING retains the Danish grant and uses the publication byline for academic output', () => {
  const rows = treemapRows.filter(r=>r.project.title==='RBI-T-WINNING');
  assert.equal(rows.length,1);
  const tree = (area,scope='Nordics')=>sizeTrees(portfolioTrees(rows,scope,area,[],snapshot),'all')[0];
  assert.deepEqual(tree('Funding').children.map(n=>n.key),['DK']);
  const papers = tree('Papers'), cited = tree('Citations');
  assert.equal(papers.value,3);
  assert.equal(cited.value,127);
  assert.equal(leaves(cited).find(n=>n.tile.member.institution==='University of Iceland').value,20);
  assert.equal(leaves(cited).find(n=>n.tile.member.institution==='KTH').value,87/4);
  assert.equal(leaves(papers).find(n=>n.tile.member.institution==='KTH').value,.25);
  for (const node of [papers,cited]) {
    assert.deepEqual(node.children.map(n=>n.key).sort(),['DK','FI','IS','SE']);
    assert.ok(!leaves(node).some(n=>n.tile.member.institution==='University of Copenhagen'));
  }
  assert.ok(tree('Papers',ALL_PROJECTS).children.some(n=>n.key==='HR'));
});

test('Swedish project layouts distinguish grants with area from the full list and agree on every amount', () => {
  const scope = 'country:SE';
  for (const [currency,count,positive,amount] of [['EUR',211,204,245143086.45],['SEK',3080,3074,18438522445]]) {
    const rows = treemapRows.filter(r=>r.project.currency===currency && r.project.members.some(m=>m.country==='SE'));
    assert.equal(rows.length,count);
    const amounts = rows.map(r=>projectContribution(r,scope,'all'));
    assert.equal(amounts.filter(n=>n>0).length,positive);
    assert.ok(Math.abs(amounts.reduce((sum,n)=>sum+n,0)-amount)<.01);
    const coverage = treeYears(rows,scope,'Funding');
    assert.ok(listYears(rows).first <= coverage.first && listYears(rows).last >= coverage.last);
    const roots = portfolioTrees(rows,scope,'Funding',[]);
    for (const window of ['all','2008-2013','2014-2019','2023-2026','2027-2033']) {
      const [tree] = sizeTrees(roots,window);
      assert.equal(tree.children.length,1);
      assert.equal(tree.children[0].key,'SE');
      assert.ok(Math.abs(tree.value-rows.reduce((s,r)=>s+projectContribution(r,scope,window),0))<.01);
    }
  }
});

test('the Swedish domain selector counts projects once and uses the same class as every participant tile', () => {
  const people = JSON.parse(fs.readFileSync(path.resolve(__dirname,'../public/data/people_viz.json'))).people;
  for (const [source,expected] of [
    ['EUR',{computing:94,communication:43,sensing:64,other:3}],
    ['SEK',{computing:1151,communication:601,sensing:937,other:385}],
  ]) {
    const rows=treemapRows.filter(r=>r.project.currency===source && projectContribution(r,'country:SE','all')>0);
    const domains=classifyProjects(rows,people);
    assert.deepEqual(domainCounts(rows,domains),expected);
    for (const key of Object.keys(expected)) {
      const filtered = rows.filter(r=>domains.get(r.project.id)===key);
      const [tree] = sizeTrees(portfolioTrees(filtered,'country:SE','Funding',people),'all');
      const tiles=leaves(tree);
      assert.equal(new Set(tiles.map(t=>t.tile.row.project.id)).size,expected[key]);
      assert.ok(tiles.every(t=>t.tile.domain===key));
    }
  }
});

test('treemap playback starts with recorded contributions or linked publication years', () => {
  assert.deepEqual(treeYears(treemapRows,'Nordics','Funding'),{first:2008,last:2033});
  assert.deepEqual(treeYears(treemapRows,'Nordics','Papers'),{first:2013,last:2026});
  assert.deepEqual(treeYears(treemapRows,'Nordics','Citations'),{first:2013,last:2026});
  assert.equal(treeYears(treemapRows.filter(r=>r.project.currency==='SEK'),'Nordics','Papers'),null);
  assert.deepEqual(treeYears([timelineRow(graphene)],'Chalmers','Funding'),{first:2020,last:2023});
});

test('treemap uses participant amounts and administered grants, keeping currencies separate', () => {
  const trees = portfolioTrees(treemapRows, 'Nordics','Funding',[]);
  const [eu, se] = sizeTrees(trees,'all');
  assert.deepEqual([eu.currency,se.currency],['EUR','SEK']);
  const records = treemapRows.map(row=>row.project);
  for (const root of [eu,se]) {
    assert.ok(Math.abs(root.value - fundingTotal(records,'Nordics',root.currency).amount)<.01);
    assert.ok(leaves(root).every(t => t.value === t.tile.member.amount && t.value>0));
  }
  const one = leaves(eu).filter(r=>r.tile.row.project===graphene);
  assert.equal(one.length,16);
  assert.equal(one.find(x=>x.tile.member.institution==='Chalmers').value,11744190.25);
  assert.equal(sizeTrees(portfolioTrees([timelineRow(graphene)], 'Chalmers','Funding',[]),'all')[0].value,11744190.25);
  for (const period of ['1950-1999','2019-2019','2020-2020','2024-2026','2027-2033']) {
    const subset = records.filter(p=>activeProject(p,period) && p.start <= p.end);
    for (const root of sizeTrees(trees,period))
      assert.ok(Math.abs(root.value - (fundingTotal(subset,'Nordics',root.currency).amount ?? 0))<.01);
  }
});

test('shared paper area sums to distinct DOI and dated citations on every publication window', () => {
  const papers = portfolioTrees(treemapRows,'Nordics','Papers',[]);
  const cites = portfolioTrees(treemapRows,'Nordics','Citations',[],snapshot);
  assert.equal(papers.length,1);
  assert.equal(cites.length,1);
  assert.ok(Math.abs(sizeTrees(cites,'all')[0].value - 133700)<.001);
  assert.ok(Math.abs(sizeTrees(papers,'all')[0].value - 2646)<.001);
  for (const window of ['all','2013-2018','2019-2019','2020-2021','2025-2026','2027-2033']) {
    const list = projectSeries(treemapRows,window,'calendar');
    const [pr] = sizeTrees(papers,window);
    const [cr] = sizeTrees(cites,window);
    const keys = new Set(list.visible.flatMap(r=>r.papers.filter(([,y]) =>
      y===null ? window==='all' : y >= list.from && y <= list.to).map(([k])=>k).filter(k=>paperAddresses(k,'Nordics').length)));
    assert.ok(Math.abs(pr.value-keys.size)<1e-6);
    const dated = citationsByYear(snapshot,[...keys],2012).dated;
    assert.ok(Math.abs(cr.value-dated)<1e-6);
  }
  const relevant = leaves(sizeTrees(papers,'all')[0]).filter(t=>t.tile.row.project===graphene);
  assert.equal(relevant.length,8);
  assert.equal(relevant.reduce((s,n)=>s+n.value,0),22.5);
  assert.equal(new Set(relevant.map(n=>n.tile.member.institution)).size,8);
  const only = portfolioTrees([timelineRow(graphene)],'Nordics','Citations',[],snapshot);
  assert.equal(sizeTrees(only,'all')[0].value,1332);
});

test('Swedish Communication keeps KTH above Lund across all measures and only shows Swedish institutions', () => {
  const rows = projectsInScope(projects,'country:SE').filter(p=>p.currency==='EUR' && hasProjectLink(p))
    .map(p=>scopedTimelineRow(p,'country:SE'));
  const domains = classifyProjects(rows,[]);
  const selected = rows.filter(r=>domains.get(r.project.id)==='communication');
  const [funding,papers,citations] = ['Funding','Papers','Citations'].map(area =>
    portfolioTrees(selected,'country:SE',area,[],snapshot));
  const layout = portfolioLayout(funding,papers);
  const bounds = {x:0,y:0,w:1174,h:696};
  const states = [funding,papers,citations].map(trees=>{
    const [root] = sizeTrees(trees,'all');
    const countries = placeChildren(root,bounds,bounds,layout);
    const organisations = countries.flatMap(r=>placeChildren(r.node,r,r.guide,layout));
    const kth = organisations.find(r=>r.node.key==='KTH');
    const lund = organisations.find(r=>r.node.key==='Lund');
    assert.equal(kth.x,0);
    assert.equal(kth.y,0);
    assert.equal(lund.x,0);
    assert.equal(lund.y,kth.h);
    assert.equal(lund.w,kth.w);
    assert.deepEqual(countries.map(r=>r.node.key),['SE']);
    for (const r of organisations) assert.ok(Math.abs(r.w*r.h/(bounds.w*bounds.h)-r.node.value/root.value)<1e-8);
    return organisations;
  });
  assert.deepEqual(states.map(boxes=>boxes.map(r=>r.node.id)),states.map(()=>states[0].map(r=>r.node.id)));
  assert.deepEqual(states.map(boxes=>Math.round(boxes.find(r=>r.node.key==='KTH').h*1000/bounds.h)),[564,311,341]);
  // Halfway through a transition the same cuts still tile the whole surface.
  for (let i=0;i<states.length;i++) {
    const next=states[(i+1)%states.length];
    const mid=states[i].map((r,j)=>({x:(r.x+next[j].x)/2,y:(r.y+next[j].y)/2,w:(r.w+next[j].w)/2,h:(r.h+next[j].h)/2}));
    assert.ok(Math.abs(mid.reduce((sum,r)=>sum+r.w*r.h,0)-bounds.w*bounds.h)<1e-6);
    for (const [j,a] of mid.entries()) for (const b of mid.slice(j+1)) {
      assert.ok(a.x+a.w<=b.x+1e-7 || b.x+b.w<=a.x+1e-7 || a.y+a.h<=b.y+1e-7 || b.y+b.h<=a.y+1e-7);
    }
  }
});

test('treemap proportions survive sparse playback and portrait and landscape layouts', () => {
  const trees = portfolioTrees(treemapRows,'Nordics','Funding',[]);
  const layout = portfolioLayout(trees,portfolioTrees(treemapRows,'Nordics','Papers',[]));
  function verify(root,bounds,guide=bounds) {
    if (root.tile || !root.value) return;
    const boxes = placeChildren(root,bounds,guide,layout).filter(r=>r.node.value>0);
    assert.equal(boxes.length,root.children.filter(t=>t.value>0).length);
    for (const r of boxes) {
      assert.ok(r.w>0 && r.h>0 && r.x>=0 && r.y>=0);
      assert.ok(Math.abs(r.w*r.h/(bounds.w*bounds.h) - r.node.value/root.value)<1e-6);
      verify(r.node,r,r.guide);
    }
  }
  for (const window of ['all','2008-2008','2019-2020','2029-2033'])
    for (const root of sizeTrees(trees,window))
      for (const [w,h] of [[1200,470],[350,680]]) verify(root,{x:0,y:0,w,h});
});

test('every project uses its recorded organisation, including non-university coordinators', () => {
  const rows = projects.map(timelineRow);
  for (const {project, organisation} of rows) {
    const role = project.currency === 'EUR' ? 'coordinator' : 'administering organisation';
    const members = project.members.filter(m => m.role === role);
    assert.equal(members.length, 1);
    assert.equal(organisation.full, members[0].name);
  }
  const trio = rows.filter(r => ['HERO','GrapheneCore3','MorePheno'].includes(r.project.title));
  assert.deepEqual(trio.sort(orderBy('organisation',false)).map(r=>r.organisation.label),
    ['Chalmers','Lund','Paul Scherrer Institut']);
  assert.deepEqual(trio.sort(orderBy('organisation',true)).map(r=>r.organisation.label),
    ['Paul Scherrer Institut','Lund','Chalmers']);
});

test('Swedish lists share a ruler and count activity independently of paper links', () => {
  const { activeProjectCounts } = load('funding/projectTimeline.ts');
  const names = new Map(simone.roles.filter(r=>r.role==='PI').map(r=>[r.person,'Matched investigator']));
  const sw = scopedTimelineRow(simone,'country:SE',names);
  const eu = scopedTimelineRow(graphene,'country:SE',names);
  assert.equal(sw.lead, 'Matched investigator');
  assert.equal(sw.funder,'VR');
  assert.equal(eu.lead, undefined);
  assert.equal(eu.funder, undefined);
  const [start,end] = sw.span;
  assert.equal(activeProjectCounts([sw],'calendar').size, end-start+1);
  assert.deepEqual([...activeProjectCounts([sw],'calendar',start,start)],[[start,1]]);
  assert.deepEqual([...activeProjectCounts([sw],'relative',end,end)],[[end-start,1]]);
  assert.equal(activeProjectCounts([sw],'calendar',end+1,end+3).size,0);
  for (const axis of ['calendar','relative']) {
    const shared = [sw,eu];
    assert.deepEqual(axisScale([eu],axis,shared).years,axisScale([sw],axis,shared).years);
    assert.equal(axisScale([eu],axis,shared).peak,axisScale([eu],axis).peak);
  }
});

test('one project list keeps the two European PILOT records and their evidence separate', () => {
  const rows = projectsInScope(projects, 'Nordics').filter(hasProjectLink).map(timelineRow);
  const result = projectSeries(rows, 'all', 'calendar');
  assert.equal(result.visible.length, 3559);
  assert.equal(result.linkedProjects, 479);
  assert.equal(result.papers, 2726);
  const pilot = result.visible.filter(r => r.project.title === 'The European PILOT').sort(orderBy('name', false));
  assert.deepEqual(pilot.map(r => [r.project.id, r.project.award, r.count]), [
    ['cordis:H2020:101034126', 14999962.51, 1],
    ['swecris:2021-06984_VR', 2447175, null]
  ]);
  const [eu, se] = pilot;
  assert.deepEqual(eu.members.map(m => [m.label, m.amount]), [['Chalmers',499353.75],['KTH',243500]]);
  assert.deepEqual(eu.partners, ['Chalmers','KTH']);
  assert.equal(se.organisation.label, 'KTH');
  assert.deepEqual(se.members, []);
  assert.deepEqual(se.partners, []);
  assert.equal([se,eu].sort(orderBy('partners',true))[0], eu);
  assert.equal([se,eu].sort(orderBy('papers',false))[0], eu);
  assert.deepEqual(projectSeries(rows.filter(r => r.project.currency === 'EUR'), 'all', 'calendar').series, result.series);
});

test('regional allocations include the local coordinator once, retaining genuine zero and missing amounts', () => {
  const row = timelineRow(graphene);
  assert.equal(row.members.length, 17);
  assert.equal(row.members[0].coordinator, true);
  assert.equal(row.members[0].amount, 11744190.25);
  assert.equal(row.partners.length, 16);
  assert.ok(!row.partners.includes('Chalmers'));
  assert.ok(row.members.some(m => m.amount === 0 && m.ended));
  assert.deepEqual(timelineRow(projects.find(p=>p.title==='MorePheno')).partners, []);
  assert.equal(scopedTimelineRow(graphene, 'country:SE').members.length, graphene.members.filter(m=>m.country==='SE').length);
  assert.ok(scopedTimelineRow(graphene, 'country:FI').members.every(m=>m.country==='FI' && !m.coordinator));
  const worldwide = scopedTimelineRow(graphene, ALL_PROJECTS);
  assert.equal(worldwide.members.length, graphene.members.length);
  assert.ok(worldwide.members.some(m => m.conflicting && m.amount === null));
  assert.ok(timelineRow(projects.find(p=>p.funder.endsWith('FP1'))).members.some(m=>m.amount===null));
});

test('grant order compares amounts only within the original currency', () => {
  const rows = [simone, graphene, swedish, projects.find(p=>p.title==='MorePheno')].map(timelineRow);
  for (const down of [true,false]) {
    const ranked = rows.slice().sort(orderBy('award',down)).map(r=>r.project);
    assert.deepEqual(ranked.map(p=>p.currency), ['EUR','EUR','SEK','SEK']);
    assert.equal(ranked[0].award > ranked[1].award, down);
    assert.equal(ranked[2].award > ranked[3].award, down);
  }
});

test('every citation key resolves to the same DOI as the project card and stays on both axes', () => {
  assert.equal(snapshot.items.length,3631);
  assert.equal(snapshot.items.filter(p=>p.counts).length,3549);
  assert.equal(new Set(snapshot.items.filter(p=>p.wid).map(p=>p.wid)).size,3549);
  const buckets = new Map();
  for (const p of projects.filter(p=>p.publications)) {
    const row = timelineRow(p);
    if (!buckets.has(p.detail)) buckets.set(p.detail,load('../public/data/funding/' + p.detail + '.json'));
    const links = buckets.get(p.detail)[p.id].publications;
    assert.deepEqual(row.papers.map(([key])=>snapshot.items[key].doi).sort(),links.map(l=>l.doi).sort());
    for (const [key, year] of row.papers) assert.equal(snapshot.items[key].year,year);
    const series = citationsByYear(snapshot, row.papers.map(([key])=>key), row.span[0]);
    for (const axis of ['calendar','relative']) {
      const scale = axisScale([row],axis);
      for (const y of series.years) {
        const x = axis === 'calendar' ? y.year : y.year-row.span[0];
        assert.ok(x >= scale.lo && x <= scale.hi, p.id);
      }
    }
  }
});

test('GrapheneCore3 keeps citations after project end, before publication and for a single paper', () => {
  const keys = year => timelineRow(graphene).papers.filter(([,y])=>y===year).map(([k])=>k);
  const group = keys(2020);
  const series = citationsByYear(snapshot, [...group,group[0]], 2020);
  assert.equal(series.covered,12);
  assert.equal(series.dated,593);
  assert.deepEqual(series.years.map(y=>y.count),[30,87,112,80,93,92,99]);
  const paper = group.find(k=>snapshot.items[k].doi==='10.1002/adma.202000818');
  assert.equal(citationsByYear(snapshot,[paper],2020).dated,160);
  assert.deepEqual(citationsByYear(snapshot,keys(2021),2021).years[0],{year:2019,count:3});
});

test('missing matches, undated citations and genuine zero years are distinct', () => {
  const missing = snapshot.items.findIndex(p=>!p.counts);
  const zero = snapshot.items.findIndex(p=>p.total===0);
  const dated = snapshot.items.findIndex(p=>p.counts && p.total>Object.values(p.counts).reduce((a,b)=>a+b,0));
  assert.deepEqual(citationsByYear(snapshot,[missing],2020).years,[]);
  const mixed = citationsByYear(snapshot,[zero,missing],2020);
  assert.equal(mixed.covered,1);
  assert.equal(mixed.years.length,7);
  assert.ok(mixed.years.every(y=>y.count===0));
  const series = citationsByYear(snapshot,[dated],2020);
  assert.ok(series.recorded>series.dated);
});

test('all 5618 real records replace the fixtures; identity and evidence survive packaging',()=>{
 assert.equal(projects.length,5618);assert.equal(projectById.size,5618);
 assert.equal(projects.filter(p=>p.evidence==='publication').length,1002);
 assert.equal(projects.filter(p=>p.evidence==='person').length,3080);
 assert.equal(projects.some(p=>p.id.startsWith('demo-')),false);
 assert.equal(FUNDING_LAST_YEAR,2033);
});
test('participant amount is not the whole award; legal entities and currencies stay distinct',()=>{
 const t=fundingTotal([graphene,graphene],'Chalmers','EUR');assert.equal(t.amount,11744190.25);assert.equal(t.known,1);
 assert.equal(graphene.award,149702631.5);
 const cit=graphene.members.find(m=>m.id==='998006908');assert.notEqual(cit.institution,'Chalmers');
 assert.ok(fundingTotal([graphene],'country:SE','EUR').amount>t.amount);
 assert.equal(fundingTotal([graphene,swedish],'Chalmers','EUR').amount,t.amount);
 assert.equal(fundingTotal([swedish],'Chalmers','SEK').amount,1500000);
 assert.equal(swedish.members[0].basis,'administered');
});
test('unknown historical allocations remain unknown, with accessible records',()=>{
 const old=projects.find(p=>p.funder.endsWith('FP1'));
 const t=fundingTotal([old],'Nordics','EUR');assert.equal(t.amount,null);assert.ok(t.unknown>0);
 assert.equal(activeProject(old,'1987-1987'),true);
 assert.equal(projectsInScope([old],ALL_PROJECTS).length,1);
 const legacy=projects.find(p=>p.funder.endsWith('FP7')&&p.members.some(m=>m.amount>0));
 assert.ok(fundingTotal([legacy],ALL_PROJECTS,'EUR').legacy>0);
});
test('project dates, grant dates, undated and planned records are distinct',()=>{
 assert.equal(activeProject(graphene,'1950-2019'),false);assert.equal(activeProject(graphene,'2023-2023'),true);assert.equal(activeProject(graphene,'2024-2026'),false);
 assert.equal(simone.fundingEnd,'2025-12-31');assert.equal(simone.end,'2026-12-31');assert.equal(activeProject(simone,'2026-2026'),true);
 assert.equal(fundingTotal([simone,simone],'Chalmers','SEK').amount,4000000);
 const undated=projects.find(p=>!p.start);assert.equal(activeProject(undated,'all'),true);assert.equal(activeProject(undated,'1980-2000'),false);
 const planned=projects.find(p=>p.start?.startsWith('2027'));assert.equal(activeProject(planned,'1950-2026'),false);assert.equal(activeProject(planned,'2027-2033'),true);
});
test('only unique verified PIs are Project leads, never authors or co-investigators',()=>{
 assert.equal(leadIds('all').size,698);assert.equal(leadIds('1950-2007').size,0);
 assert.equal(graphene.roles.length,0);assert.equal(swedish.roles.length,0);
 const pi=simone.roles.find(r=>r.role==='PI');assert.ok(leadIds('2026-2026').has(pi.person));assert.ok(projectsByPerson.get(pi.person).includes(simone));
 const allLeads=leadIds('all');const co=projects.flatMap(p=>p.roles).find(r=>r.role==='Co-investigator'&&!allLeads.has(r.person));assert.ok(co);assert.equal(allLeads.has(co.person),false);
});
test('a paper connection never relocates a foreign grant to its authors university',()=>{
 const foreign=projects.find(p=>p.evidence==='publication'&&p.members.every(m=>!['SE','NO','DK','FI','IS','EE','LV','LT'].includes(m.country)));
 assert.ok(foreign);assert.equal(projectsInScope([foreign],'Nordics').length,0);assert.equal(projectsInScope([foreign],ALL_PROJECTS).length,1);
 assert.equal(fundingTotal([foreign],'Nordics','EUR').amount,null);
 assert.ok(projectsInScope([foreign],'person:'+foreign.authors[0]).includes(foreign));
});
test('source details preserve the real Vinnova PI and 23 Graphene DOI links',()=>{
 const details=p=>JSON.parse(fs.readFileSync(path.resolve(__dirname,'../public/data/funding',p.detail+'.json')))[p.id];
 const sw=details(swedish);assert.equal(sw.people[0].fullName,'Cristina Andersson');assert.equal(sw.personLinks.length,0);
 const gr=details(graphene);assert.equal(gr.publications.length,23);assert.equal(gr.people.length,0);
 assert.equal(new Set(gr.publications.map(p=>p.doi)).size,23);
});

test('switching axes keeps the GrapheneCore cohort and correctly aligns three start years', () => {
  const trio = projects.filter(p => /^GrapheneCore[123]$/.test(p.title)).map(timelineRow);
  const calendar = projectSeries(trio, 'all', 'calendar');
  const relative = projectSeries(trio, 'all', 'relative');
  assert.equal(calendar.papers, 88);
  assert.deepEqual(calendar.visible, relative.visible);
  assert.equal(calendar.series.get(2015), 5);
  assert.deepEqual([...relative.series].sort(([a],[b]) => a-b), [[-1,5],[0,29],[1,45],[2,9]]);
  const before = projectSeries(trio, '2015-2015', 'relative');
  assert.equal(before.visible.length, 1);
  assert.equal(before.visible[0].project.title, 'GrapheneCore1');
  assert.equal(before.series.get(-1), 5);
  const scale = axisScale(trio, 'relative');
  assert.equal(scale.peak, 45);
  assert.ok(scale.lo < 0 && scale.hi >= 3);
  assert.equal(projectSeries(trio,'2020-2020','relative').series.get(0),12);
});

test('all DOI pairs survive, shared papers count once, conflicting years stay off the axis', () => {
  const rows = projects.filter(p=>p.publications).map(timelineRow);
  assert.ok(rows.every(r=>r.papers.length===r.project.publications));
  for (const axis of ['calendar','relative']) {
    const data = projectSeries(rows, 'all', axis);
    assert.equal(data.papers, 3631);
    assert.equal(data.undatedLinks, 8);
    assert.equal([...data.series.values()].reduce((a,b)=>a+b,0), 4332-8);
    assert.equal(projectSeries(rows,'1950-2026',axis).undatedLinks,0);
  }
  const regional = projectsInScope(projects, 'Nordics').filter(p=>p.publications).map(timelineRow);
  const data = projectSeries(regional,'all','relative');
  assert.equal(data.visible.length,479);
  assert.equal(data.papers,2726);
  assert.equal(data.series.get(2),727);
  assert.equal(data.visible.slice().sort(orderBy('papers',true))[0].count,62);
  assert.equal(projectsInScope(projects,'KTH').filter(p=>p.publications).length,36);
});

test('a histogram bar counts a DOI once across projects, including at a shared offset', () => {
  const eu = treemapRows.filter(r => r.project.currency === 'EUR');
  const domains = classifyProjects(eu, []);
  const rows = eu.filter(r => domains.get(r.project.id) === 'computing');
  const calendar = projectSeries(rows, 'all', 'calendar');
  assert.equal(calendar.series.get(2020), 185);
  assert.equal(calendar.paperCounts.get(2020), 169);
  assert.equal(projectSeries(rows, '2020-2020', 'calendar').paperCounts.size, 1);
  for (const axis of ['calendar', 'relative']) {
    const data = projectSeries(rows, 'all', axis);
    assert.equal(axisScale(rows, axis).peak, Math.max(...data.paperCounts.values()));
    assert.deepEqual(projectSeries([...rows, ...rows], 'all', axis).paperCounts, data.paperCounts);
  }
});

test('no links, no dated papers in a window and invalid intervals remain distinguishable', () => {
  const rows = [simone,graphene].map(timelineRow);
  const data = projectSeries(rows,'2022-2022','calendar');
  assert.equal(data.visible.find(r=>r.project===simone).count,null);
  assert.equal(data.visible.find(r=>r.project===graphene).count,0);
  const invalid = projects.filter(p => p.start && p.end && p.end<p.start).map(timelineRow);
  assert.ok(invalid.length && invalid.every(r=>r.span===null));
  assert.equal(axisScale(invalid,'relative'),null);
  assert.equal(projectSeries(invalid,'2000-2033','calendar').visible.length,0);
  assert.equal(projectSeries(invalid,'all','relative').visible.length,invalid.length);
});

test('map checkboxes are independent, reversible and order only the requested measure', () => {
  const { toggleMeasure, hasMeasure } = load('funding/mapMeasures.ts');
  for (const [a,b] of [['patents','funding'],['funding','patents']]) {
    const single = toggleMeasure(null,a);
    assert.ok(hasMeasure(single,a) && !hasMeasure(single,b));
    const both = toggleMeasure(single,b);
    assert.ok(hasMeasure(both,a) && hasMeasure(both,b));
    assert.equal(both.by,b);
    assert.deepEqual(toggleMeasure(both,b),single);
    assert.equal(toggleMeasure(both,a).by,b);
    assert.equal(toggleMeasure(single,a),null);
  }
});

test('funding playback covers the first and last mapped amounts for each source and evidence choice', () => {
  const { fundingYears, readMap, rollUp } = load('funding/mapReadings.ts');
  const { universityCountryMap } = load('lib/institutions.ts');
  const people = JSON.parse(fs.readFileSync(path.resolve(__dirname,'../public/data/people_viz.json'))).people;
  const countries = universityCountryMap(people);
  const linked = projects.filter(p => p.evidence === 'publication' || p.evidence === 'person');
  for (const [records,currency,first,last] of [
    [projects,'EUR',2004,2032], [linked,'EUR',2014,2030],
    [projects,'SEK',2008,2033], [linked,'SEK',2008,2033],
  ]) {
    assert.deepEqual(fundingYears(records,currency,countries),{first,last});
    const total = period => rollUp([...readMap(countries,[],records.filter(p=>activeProject(p,period)),currency,new Map()).values()],'Nordics');
    assert.ok(total(first+'-'+first).amount > 0);
    assert.ok(total(last+'-'+last).amount > 0);
    assert.equal(total(first+'-'+last).amount,total('all').amount);
    assert.ok(!total('1950-'+(first-1)).amount);
  }
  assert.equal(fundingYears(projects,'EUR',new Map()),null);
});

test('a change of scale preserves overlap and replaces a disjoint window with the available years', () => {
  const { windowOnScale } = load('lib/people.ts');
  const eu = {first:2004,last:2032}, sweden = {first:2008,last:2033}, papers = {first:1950,last:2026};
  assert.equal(windowOnScale('all',eu,true),'2004-2032');
  assert.equal(windowOnScale('1950-1997',eu,true),'2004-2032');
  assert.equal(windowOnScale('1950-1997',papers,false),'1950-1997');
  assert.equal(windowOnScale('2004-2012',sweden,true),'2008-2012');
  assert.equal(windowOnScale('2012-2022',eu,true),'2012-2022');
  assert.equal(windowOnScale('2025-2033',eu,true),'2025-2032');
  assert.equal(windowOnScale('2025-2033',papers,false),'2025-2026');
  assert.equal(windowOnScale('2030-2032',papers,false),'all');
  assert.equal(windowOnScale('all',papers,false),'all');
});

test('patent playback follows WO publication years independently of paper dates and keeps the original population intact', () => {
  const { datedPatentHolders, patentScale } = load('funding/datedPatents.ts');
  const { readMap, rollUp, fundingYears } = load('funding/mapReadings.ts');
  const { universityCountryMap } = load('lib/institutions.ts');
  const records = load('funding/patentYears.json');
  const people = JSON.parse(fs.readFileSync(path.resolve(__dirname,'../public/data/people_viz.json'))).people;
  const countries = universityCountryMap(people);
  const total = period => {
    const sites = readMap(countries,datedPatentHolders(people,period),[],'EUR',new Map());
    return rollUp([...sites.values()],'Nordics').patents;
  };
  const ids = Object.values(records).flatMap(Object.keys);
  assert.equal(new Set(ids).size,1048);
  assert.ok(ids.every(id=>id.startsWith('WO')));
  assert.equal(datedPatentHolders(people,'all').length,374);
  assert.deepEqual(patentScale(null),{first:1981,last:2026});
  assert.equal(total('1950-1980'),0);
  assert.equal(total('1981-1981'),2);
  assert.equal(total('2026-2026'),87);
  assert.equal(total('1981-2026'),1182);
  assert.equal(total('1981-2003') + total('2004-2026'),total('all'));
  assert.equal(people.reduce((n,p)=>n+p.total_patents,0),3084);
  for (const [source,first,count] of [['EUR',2004,1104],['SEK',2008,1044]]) {
    const span = patentScale(fundingYears(projects,source,countries));
    assert.deepEqual(span,{first,last:2026});
    assert.equal(total(span.first+'-'+span.last),count);
  }
});

test('geography counts participant amounts once and keeps the patent population independent', () => {
  const { readMap, localSites, rollUp } = load('funding/mapReadings.ts');
  const { primaryDomainOf } = load('lib/geoAggregate.ts');
  const { universityCountryMap } = load('lib/institutions.ts');
  const people = JSON.parse(fs.readFileSync(path.resolve(__dirname,'../public/data/people_viz.json'))).people;
  const countries = universityCountryMap(people);
  const domains = new Map(people.map(p=>[p.id,primaryDomainOf(p)]));
  const map = (cohort,entries,currency='EUR')=>readMap(countries,cohort,entries,currency,domains);
  const grants = map([],projects);
  const joint = map(people,projects);
  const patents = map(people,[]);
  const all = rollUp(localSites(joint,'Nordics'),'Nordics');
  assert.equal(all.patents,3084);
  assert.equal(all.projects.size,1006);
  assert.equal(Math.round(all.amount),852585900);
  assert.equal(rollUp(localSites(joint,'country:SE'),'SE').patents,2505);
  for (const [name,r] of joint) {
    assert.equal(r.amount,grants.get(name).amount);
    assert.equal(r.patents,patents.get(name).patents);
    assert.equal(r.patents,Object.values(r.patentMix).reduce((a,b)=>a+b,0));
    assert.equal(r.amount,fundingTotal(projects,name,'EUR').amount);
  }
  const c = map([], [graphene,graphene,swedish]).get('Chalmers');
  assert.equal(c.amount,11744190.25);
  assert.equal(c.projects.size,1);
  assert.ok(Object.keys(c.researchMix).length>1);
  assert.equal(map([], [swedish,graphene],'SEK').get('Chalmers').amount,1500000);
  assert.equal(map([], []).get('Chalmers').amount,null);
});

test('terrain preserves the local colour order, unknowns, adjacent summits and shared campuses', () => {
  const { summits, cell, segments }=load('components/GeoView/terrain.ts');
  const order=['computing','communication','sensing'];
  const peaks=summits([
    {name:'KTH',x:10,y:15,value:3,mix:{computing:1,communication:2}},
    {name:'Stockholm University',x:11,y:15,value:1,mix:{sensing:1}},
    {name:'Uppsala University',x:10,y:5,value:2,mix:{unknown:2}},
  ]);
  assert.equal(peaks.length,2);
  assert.equal(peaks[0].value,4);
  assert.equal(peaks[0].x,10.25);
  const sectors=segments(peaks[0].mix,order);
  assert.deepEqual(sectors.map(s=>s.key),order);
  assert.equal(sectors[1].end-sectors[1].start,Math.PI);
  assert.equal(sectors[2].end-sectors[0].start,Math.PI*2);
  assert.equal(segments(peaks[1].mix,order)[0].key,'unknown');
  assert.deepEqual(segments({},order),[]);
  assert.ok(cell(peaks[0],peaks).split(' ').every(pair=>Number(pair.split(',')[1])>7));
});
