import {test} from 'node:test';
import assert from 'node:assert/strict';
import { createProject, openDraftSession, autosaveKey } from '../src/project.js';

function storage(value = null) {
    return {
        value,
        writes: 0,
        getItem(key) {
            assert.equal(key, autosaveKey);
            return this.value;
        },
        setItem(key, raw) {
            assert.equal(key, autosaveKey);
            if (this.full) throw new Error('quota');
            this.writes++;
            this.value = raw;
        }
    };
}

test('malformed, incomplete and unsupported drafts are kept until explicit replacement', () => {
    for (const raw of ['{"width":', '', '{"width":2,"height":2,"cells":[null]}',
        '{"width":99999999,"height":2,"cells":[]}']) {
        const store = storage(raw);
        const session = openDraftSession(store);
        assert.equal(session.original, raw);
        assert.equal(session.project, null);
        assert.equal(session.save(createProject()), 'unreadable');
        assert.equal(store.value, raw);
        assert.equal(store.writes, 0);
        store.full = true;
        assert.equal(session.save(createProject(), true), 'unavailable');
        assert.equal(session.original, raw);
        store.full = false;
        const recovered = createProject(2, 2);
        assert.equal(session.save(recovered, true), null);
        assert.equal(session.original, null);
        assert.deepEqual(JSON.parse(store.value), recovered);
    }
});
test('an inaccessible store does not crash the editor or permit blind writes', () => {
    const store = storage('previous');
    store.getItem = () => { throw new Error('blocked'); };
    const session = openDraftSession(store);
    assert.equal(session.project, null);
    assert.equal(session.save(createProject()), 'unavailable');
    assert.equal(session.save(createProject(), true), 'unavailable');
    assert.equal(store.writes, 0);
});
test('quota errors leave the saved version intact and the next edit can retry', () => {
    const initial = JSON.stringify(createProject(8,8));
    const store = storage(initial);
    const session = openDraftSession(store);
    assert.equal(session.save(session.project), null);
    assert.equal(store.writes, 0);
    store.full = true;
    const fresh = createProject(9,9);
    assert.equal(session.save(fresh), 'unavailable');
    assert.equal(store.value, initial);
    store.full = false;
    assert.equal(session.save(fresh), null);
    assert.deepEqual(JSON.parse(store.value), fresh);
});
test('a second tab cannot replace a draft changed since that tab opened', () => {
    const store = storage();
    const first = openDraftSession(store);
    const second = openDraftSession(store);
    first.save(createProject(8,8));
    const fresh = store.value;
    assert.equal(second.save(createProject(9,9)), 'changed');
    assert.equal(second.save(createProject(9,9), true), 'changed');
    assert.equal(store.value, fresh);
});
test('a legacy grid is not silently rewritten on initial render', () => {
    const raw = JSON.stringify({width: 2, height: 1, cells:['mard-a1', null]});
    const store = storage(raw);
    const session = openDraftSession(store);
    assert.equal(session.project.layers[0].cells[0], 'mard-a1');
    assert.equal(session.save(session.project), null);
    assert.equal(store.value, raw);
});
