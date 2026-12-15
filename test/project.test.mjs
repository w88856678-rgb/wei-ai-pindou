import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject, inspectBackup, loadDraft, normalizeProject, saveDraft, withCells } from '../src/project.js';

test('single-grid backups retain colors, empty cells, and the active layer', () => {
    for (const layers of [undefined, [], null]) {
        const cells = ['mard-a1', null, null, 'mard-b1'];
        const restored = normalizeProject({ width: 2, height: 2, cells, layers });
        assert.deepEqual(restored.cells, cells);
        assert.deepEqual(restored.layers[0].cells, cells);
        assert.equal(restored.activeLayerId, restored.layers[0].id);
        assert.deepEqual(normalizeProject(restored).cells, cells);
    }
});

test('a saved single-grid draft survives the next autosave and reload', () => {
    let stored = JSON.stringify({ width: 2, height: 1, cells: [null, 'mard-a2'] });
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: { getItem: () => stored, setItem: (_, value) => { stored = value; } },
    });
    try {
        saveDraft(loadDraft());
        assert.deepEqual(loadDraft().cells, [null, 'mard-a2']);
    } finally {
        if (original) Object.defineProperty(globalThis, 'localStorage', original);
        else delete globalThis.localStorage;
    }
});

test('an existing layer still takes precedence over the flattened preview', () => {
    const project = createProject(2, 1);
    project.cells = ['mard-a1', null];
    project.layers[0].cells = [null, 'mard-b2'];
    assert.deepEqual(normalizeProject(project).cells, [null, 'mard-b2']);
});

test('invalid dimensions, grids and duplicate layer IDs are rejected before import', () => {
    const draft = { width: 2, height: 1, cells: ['mard-b1', null] };
    const bad = [null, {}, {...draft,width:-2}, {...draft,width:2.5}, {...draft,width:999999999},
        {...draft,cells:[]}, {...draft,cells:['not-a-color', null]}, {...draft,layers:{}},
        {...draft,boardSettings:{boardHeight:0}}, {...draft,layers:[null]}];
    for (const value of bad) assert.equal(inspectBackup(value), null);
    const project = createProject(2, 1);
    project.layers.push({...project.layers[0]});
    assert.equal(inspectBackup(project), null);
    assert.equal(inspectBackup({...draft,layers:[createProject(2, 1).layers[0]]}), null);
});

test('legacy and layers-only backups produce a preview without touching the source', () => {
    const cells = ['mard-a1', null, 'mard-a2', 'mard-a2'];
    const single = inspectBackup({width:2, height:2, cells});
    assert.equal(single.colorCount, 2);
    assert.deepEqual(single.project.cells, cells);
    const layer = { id:'one', name:'Shapes', cells };
    const restored = inspectBackup({width:2, height:2, layers:[layer]});
    assert.deepEqual(restored.project.cells, cells);
    assert.equal(restored.colorCount, 2);
    assert.equal(layer.visible, undefined);
    assert.deepEqual(inspectBackup(single.project).project.cells, cells);
});

test('invalid package sizes cannot produce infinite or negative counts in the workbook',()=>{
    const project=createProject(1,1);
    for (const beadsPerPack of [0,-1,0.5,10001,'5',null]) {
        assert.equal(inspectBackup({...project,settings:{beadsPerPack}}),null);
    }
    assert.equal(inspectBackup({...project,settings:{showGrid:'false'}}),null);
    for (const opacity of [-1,2,'1']) {
        assert.equal(inspectBackup({...project,layers:[{...project.layers[0],opacity}]}),null);
    }
    assert.equal(inspectBackup({...project,settings:{beadsPerPack:1}}).project.settings.beadsPerPack,1);
});

test('MARD short codes migrate to canonical IDs without guessing foreign palettes',()=>{
    const old = {width:3,height:1,cells:[' A1 ', 'mard-B1', null]};
    const migrated = inspectBackup(old);
    assert.deepEqual(migrated.project.cells,['mard-a1','mard-b1',null]);
    assert.equal(migrated.colorCount,2);
    assert.equal(old.cells[0],' A1 ');
    assert.equal(inspectBackup({...old,activeBrand:'other'}), null);
    assert.equal(inspectBackup({...old,cells:['A1','Z999999',null]}),null);
    const layer = {...migrated.project.layers[0],cells:['A1','b1','B1']};
    const layered=inspectBackup({...old,layers:[layer]});
    assert.deepEqual(layered.project.cells,['mard-a1','mard-b1','mard-b1']);
    assert.deepEqual(inspectBackup(layered.project).project.cells,layered.project.cells);
});

test('a locked active layer keeps its original cells during normal editing',()=>{
    const draft=createProject(2,1);
    draft.layers[0].locked=true;
    draft.layers[0].cells=['mard-b1',null];
    const changed=withCells(draft,['mard-a1','mard-a1']);
    assert.deepEqual(changed.layers[0].cells,['mard-b1',null]);
    assert.equal(changed.layers[0].locked,true);
});

import { cropImpact } from '../src/project.js';
test('crop counts hidden layers, locks and the overlapping corner exactly once',()=>{
    const draft=createProject(2,2);
    draft.layers[0].cells=['mard-a1',null,'mard-b1','mard-a2'];
    draft.layers.push({...draft.layers[0],id:'protected',locked:true,visible:false});
    assert.deepEqual(cropImpact(draft,1,1),{lost:4,locked:2});
    assert.deepEqual(cropImpact(draft,1,1,'base'),{lost:2,locked:2});
    assert.deepEqual(cropImpact(draft,2,3),{lost:0,locked:0});
    assert.deepEqual(cropImpact(draft,1,2),{lost:2,locked:1});
});
