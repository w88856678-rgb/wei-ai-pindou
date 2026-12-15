import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProject, createLayer, inspectBackup, withLayers } from '../src/project.js';
import { summarizeUsage, summarizeLayerUsage } from '../src/usage.js';
import { printLayerProjects, usageWorkbookSheets } from '../src/exporters.js';

function fixture() {
    const base = createProject(2, 1);
    const layers = [
        {...base.layers[0], cells:['mard-a1', null], includeInUsage:false},
        {...createLayer(2, 1, 'middle'), cells:['mard-b1', 'mard-a2'], visible:false},
        {...createLayer(2, 1, 'top'), cells:['mard-b1', null], locked:true},
    ];
    return withLayers(base, layers);
}

test('export keeps source indices after excluding the base layer', () => {
    const project = fixture();
    const sheets = usageWorkbookSheets(project);
    assert.deepEqual(sheets.map(s => s.name), ['总数', '图层 2', '图层 3']);
    assert.deepEqual(sheets.map(s => s.rows[4][1]), [3, 2, 1]);
    const pages = printLayerProjects(project, {countedOnly:true, layerLabelPrefix:'Layer'});
    assert.deepEqual(pages.map(p => p.layerName), ['Layer 2', 'Layer 3']);
    assert.equal(printLayerProjects(project, {}).length, 3);
    assert.equal(project.layers[1].visible, false);
    assert.equal(project.layers[2].locked, true);
});

test('overlapping cells count per layer while packing rounds up after summing', () => {
    const project = fixture();
    project.settings.beadsPerPack = 2;
    const sheets = usageWorkbookSheets(project);
    const totals = summarizeUsage(project);
    assert.deepEqual(totals.map(r => [r.color.id,r.count,r.packs]), [['mard-b1',2,1],['mard-a2',1,1]]);
    assert.deepEqual(sheets[0].rows.slice(9).map(r=>r.slice(-2)), [[2,1],[1,1]]);
    const pages = printLayerProjects(project,{countedOnly:true});
    pages.forEach(({project: layer},i) => {
        const parts = summarizeLayerUsage(project, [{cells:layer.cells}]);
        assert.deepEqual(parts.map(r=>r.count),sheets[i+1].rows.slice(9).map(r=>r[4]));
    });
});

test('one hidden selected layer uses its own grid, no eligible layer falls back to excluded pixels', () => {
    const project = fixture();
    project.layers[2].includeInUsage = false;
    const pages = printLayerProjects(project, {countedOnly:true});
    assert.equal(pages.length,1);
    assert.deepEqual(pages[0].project.cells,['mard-b1','mard-a2']);
    project.layers[1].includeInUsage = false;
    assert.deepEqual(printLayerProjects(project,{countedOnly:true}),[]);
    assert.equal(usageWorkbookSheets(project).length,1);
    assert.equal(usageWorkbookSheets(project)[0].rows[4][1],0);
});

test('round-tripping legacy and current records preserves colors, totals and selection', () => {
    for (const old of [{width:2,height:1,cells:[null,'mard-a2']},fixture()]) {
        const first = inspectBackup(old).project;
        const next = inspectBackup(JSON.parse(JSON.stringify(first))).project;
        assert.deepEqual(usageWorkbookSheets(next),usageWorkbookSheets(first));
        assert.deepEqual(next.layers,first.layers);
    }
});

import { uniqueSheetNames } from '../src/exporters.js';

test('layer sheets stay distinct ignoring case and preserve complete characters at the Excel limit',()=>{
  const alias = '层'.repeat(30)+'🌱';
  const names=uniqueSheetNames(['Notes','NOTES','notes','总数','总数',alias,alias,"'Garden'","History"]);
  assert.deepEqual(names.slice(0,5),['Notes','NOTES 2','notes 3','总数','总数 2']);
  assert.ok(names.every(s=>s.length<=31 && !/[\x00-\x1f]/.test(s)));
  assert.equal(names[5],'层'.repeat(30));
  assert.equal(names[7],'Garden');
  assert.notEqual(names[8].toLowerCase(),'history');
});
