import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject, loadDraft, normalizeProject, saveDraft } from '../src/project.js';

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
