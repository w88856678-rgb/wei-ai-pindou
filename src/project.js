import { completePalette, paletteVersion } from './palette.js';
export const autosaveKey = 'perler-beads-generator:draft';
export function createProject(width = 52, height = 52, name = 'Untitled Pattern') {
    const now = new Date().toISOString();
    const cells = emptyCells(width, height);
    return {
        version: '1.0.0',
        name,
        width,
        height,
        activeBrand: 'MARD',
        paletteVersion,
        cells,
        layers: [
            {
                id: 'base',
                name: 'Pattern',
                customName: false,
                visible: true,
                locked: false,
                includeInUsage: true,
                opacity: 1,
                cells,
            },
        ],
        activeLayerId: 'base',
        settings: {
            showGrid: true,
            showCoordinates: true,
            showPegboardBoundaries: true,
            showLayerOverlap: false,
            showActiveLayerOnly: false,
            showColorCodes: false,
            beadDisplayMode: 'bead',
            beadsPerPack: 500,
            rightClickAction: 'pan',
        },
        boardSettings: {
            boardWidth: 52,
            boardHeight: 52,
            showBoardIds: true,
        },
        createdAt: now,
        updatedAt: now,
    };
}
// Canvas resizing copies the top-left rectangle, including hidden layers.
export function cropImpact(project, width, height, replacedId = null) {
    let lost = 0;
    let locked = 0;
    if (width < project.width || height < project.height) {
        for (const layer of project.layers) {
            if (layer.id === replacedId) continue;
            layer.cells.forEach((color, i) => {
                if (!color || (i % project.width < width && Math.floor(i / project.width) < height)) return;
                lost++;
                if (layer.locked) locked++;
            });
        }
    }
    return {lost, locked};
}
export function withCells(project, cells, width = project.width, height = project.height) {
    const normalizedCells = normalizeCells(cells, width, height);
    const layers = normalizeLayers(project, width, height).map((layer) => layer.id === project.activeLayerId && !layer.locked ? { ...layer, cells: normalizedCells } : layer);
    return {
        ...project,
        width,
        height,
        cells: composeVisibleCells(layers, width, height),
        layers,
        updatedAt: new Date().toISOString(),
    };
}
export function createLayer(width, height, name) {
    return {
        id: `layer-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name,
        customName: false,
        visible: true,
        locked: false,
        includeInUsage: true,
        opacity: 1,
        cells: emptyCells(width, height),
    };
}
export function withLayers(project, layers, activeLayerId = project.activeLayerId) {
    const normalizedLayers = normalizeLayers({ ...project, layers }, project.width, project.height);
    const nextActiveLayerId = normalizedLayers.some((layer) => layer.id === activeLayerId)
        ? activeLayerId
        : normalizedLayers[0]?.id ?? 'base';
    return {
        ...project,
        layers: normalizedLayers,
        activeLayerId: nextActiveLayerId,
        cells: composeVisibleCells(normalizedLayers, project.width, project.height),
        updatedAt: new Date().toISOString(),
    };
}
export function composeVisibleCells(layers, width, height) {
    const result = emptyCells(width, height);
    for (const layer of layers) {
        if (!layer.visible)
            continue;
        const cells = normalizeCells(layer.cells, width, height);
        cells.forEach((cell, index) => {
            if (cell)
                result[index] = cell;
        });
    }
    return result;
}
const knownColors = new Map(completePalette.map(color => [color.id, color.id]));
for (const color of completePalette) knownColors.set(color.primaryCode.toLowerCase(),color.id);

function restoreGrid(grid, width, height) {
    if (!Array.isArray(grid) || grid.length !== width * height) return null;
    const output = [];
    for (const cell of grid) {
        if (cell === null) { output.push(null); continue; }
        if (typeof cell !== 'string') return null;
        const id = knownColors.get(cell.trim().toLowerCase());
        if (!id) return null;
        output.push(id);
    }
    return output;
}

// Inspect file imports before changing the editor, history or local storage.
export function inspectBackup(input) {
    const { width, height, layers, cells, boardSettings, settings } = input ?? {};
    const validSize = n => Number.isSafeInteger(n) && n > 0 && n <= 180;
    if (!validSize(width) || !validSize(height)) return null;
    if (layers != null && !Array.isArray(layers)) return null;
    if (input.name != null && typeof input.name !== 'string') return null;
    for (const config of [boardSettings, settings]) {
        if (config != null && (typeof config !== 'object' || Array.isArray(config))) return null;
    }
    for (const size of [boardSettings?.boardWidth, boardSettings?.boardHeight]) {
        if (size !== undefined && !validSize(size)) return null;
    }
    if (settings?.beadsPerPack !== undefined) {
        const perPack = settings.beadsPerPack;
        if (!Number.isSafeInteger(perPack) || perPack < 1 || perPack > 10000) return null;
    }
    for (const key of ['showGrid','showCoordinates','showPegboardBoundaries','showLayerOverlap',
        'showActiveLayerOnly','showColorCodes']) {
        if (settings?.[key] !== undefined && typeof settings[key] !== 'boolean') return null;
    }
    if (input.activeBrand != null && String(input.activeBrand).toUpperCase() !== 'MARD') return null;
    const flattened = cells === undefined ? undefined : restoreGrid(cells,width,height);
    if (flattened === null || (!layers?.length && !flattened)) return null;
    const restored = [];
    const ids = new Set();
    for (const layer of layers ?? []) {
        if (typeof layer?.id !== 'string' || !layer.id.trim() || ids.has(layer.id) ||
            typeof layer.name !== 'string') return null;
        const grid = restoreGrid(layer.cells,width,height);
        if (!grid) return null;
        if (['visible', 'locked', 'includeInUsage'].some(key =>
            layer[key] !== undefined && typeof layer[key] !== 'boolean')) return null;
        if (layer.opacity !== undefined &&
            (!Number.isFinite(layer.opacity) || layer.opacity < 0 || layer.opacity > 1)) return null;
        ids.add(layer.id);
        restored.push({visible:true, locked:false, includeInUsage:true, opacity:1, ...layer, cells:grid});
    }
    const source = {...input, cells:flattened, layers:restored};
    const project = normalizeProject(source);
    const colors = new Set(project.layers.flatMap(layer => layer.cells.filter(Boolean)));
    // A nonempty composite with no corresponding layer data is not a safe backup.
    if (flattened?.some(Boolean) && !project.cells.some(Boolean)) return null;
    return { project, colorCount: colors.size };
}
export function normalizeProject(project) {
    const width = Number.isFinite(project.width) ? project.width : 29;
    const height = Number.isFinite(project.height) ? project.height : 29;
    const fallback = createProject(width, height, project.name);
    const settings = {
        ...fallback.settings,
        ...project.settings,
        showColorCodes: Boolean(project.settings?.showColorCodes || project.settings?.beadDisplayMode === 'print'),
        beadDisplayMode: project.settings?.beadDisplayMode === 'pixel' ? 'pixel' : 'bead',
    };
    const layers = normalizeLayers({
        ...fallback,
        ...project,
        settings,
        boardSettings: { ...fallback.boardSettings, ...project.boardSettings },
        // Older backups stored the entire pattern in cells, without a layer list.
        layers: project.layers?.length ? project.layers : [{ ...fallback.layers[0], cells: project.cells ?? fallback.cells }],
    }, width, height);
    return {
        ...fallback,
        ...project,
        width,
        height,
        activeBrand: 'MARD',
        settings,
        boardSettings: { ...fallback.boardSettings, ...project.boardSettings },
        layers,
        activeLayerId: layers.some((layer) => layer.id === project.activeLayerId) ? project.activeLayerId : layers[0].id,
        cells: composeVisibleCells(layers, width, height),
    };
}
function normalizeLayers(project, width, height) {
    const legacyCells = normalizeCells(project.cells, width, height);
    const sourceLayers = project.layers?.length ? project.layers : createProject(width, height).layers;
    return sourceLayers.map((layer, index) => ({
        ...layer,
        customName: Boolean(layer.customName),
        cells: normalizeCells(layer.cells ?? (index === 0 ? legacyCells : []), width, height),
    }));
}
function normalizeCells(cells, width, height) {
    const length = width * height;
    const next = Array.from({ length }, (_, index) => cells?.[index] ?? null);
    return next;
}
function emptyCells(width, height) {
    return Array.from({ length: width * height }, () => null);
}
export function saveDraft(project) {
    localStorage.setItem(autosaveKey, JSON.stringify(project));
}
export function loadDraft() {
    return openDraftSession().project;
}

// Keep the exact version that was read. Loading or viewing an older format must
// never replace the only copy of it, even if the first render mounts twice.
export function openDraftSession(storage) {
    let saved, lastProject = null;
    try {
        storage ??= globalThis.localStorage;
        saved = storage.getItem(autosaveKey);
        if (saved !== null) lastProject = inspectBackup(JSON.parse(saved))?.project ?? null;
    }
    catch {
        // Undefined means the store itself is inaccessible. Never remove the key.
    }
    const session = {
        project: lastProject,
        original: typeof saved === 'string' && lastProject === null ? saved : null,
        save(project, confirmedReplacement = false) {
            if (saved === undefined) return 'unavailable';
            if (session.original !== null && !confirmedReplacement) return 'unreadable';
            try {
                if (storage.getItem(autosaveKey) !== saved) return 'changed';
                if (lastProject === project) return null;
                const next = JSON.stringify(project);
                storage.setItem(autosaveKey, next);
                saved = next;
                lastProject = project;
                session.original = null;
                return null;
            }
            catch {
                return 'unavailable';
            }
        },
    };
    return session;
}
//# sourceMappingURL=project.js.map
