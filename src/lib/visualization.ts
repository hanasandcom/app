type Item = { label: string; value?: number; detail?: string; tone?: 'neutral'|'positive'|'warning'|'negative' }
export type ChartSection = { type: 'metrics'|'bars'|'line'|'steps'|'table'; title?: string; unit?: string; items: Item[] }
export type Visualization = { type: 'visualization'; title: string; data: { version: 1; subtitle?: string; sections: (ChartSection|Scene|Drawing)[] } }

export type Vec = [number, number, number]
export type Solid = {type: 'mesh'; vertices: Vec[]; faces: Vec[]; color: string} |
    {type: 'sphere'|'box'|'cone'|'cylinder'; position: Vec; size: Vec; rotation?: Vec; color: string}
export type Scene = {type: 'scene3d'; title?: string; objects: Solid[]}
export type Drawing = {type: 'drawing'; title?: string; width: number; height: number; elements: (
    {type: 'path'; commands: (string|number)[][]; fill?: string; stroke?: string; strokeWidth?: number} |
    {type: 'text'; x: number; y: number; text: string; size?: number; fill?: string})[]}

// Version 1 wire contract. Keep the independent producer and gateway checks in sync.
function fields(value: unknown, keys: string[]): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value)
        && Object.keys(value).every(key => keys.includes(key))
}

function plain(value: unknown, limit: number): value is string {
    return typeof value === 'string' && value.length <= limit && !!value.trim()
        && !/[<>\x60\p{Cc}\p{Cf}]|(?:[a-z][\w+.-]*:\/\/|javascript:|data:|mailto:|www\.|\b[\w-]+\.[a-z]{2,}\b|\]\s*\()/iu.test(value)
}

function bounded(n: unknown, min: number, max: number): n is number {
    return typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max
}

function color(value: unknown) {
    return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
}

function triple(value: unknown, positive = false) {
    return Array.isArray(value) && value.length === 3
        && value.every(n => bounded(n, -1000, 1000) && (!positive || n > 0))
}

type Budget = { elements: number, commands: number, objects: number, vertices: number, faces: number }

function drawing(section: Record<string, unknown>, budget: Budget) {
    const { width, height, elements } = section
    if (!fields(section, ['type', 'title', 'width', 'height', 'elements'])
        || !bounded(width, 1, 2048) || !bounded(height, 1, 2048) || width > 4 * height || height > 4 * width
        || !Array.isArray(elements) || !elements.length || (budget.elements += elements.length) > 128) return false
    for (const el of elements) {
        if (el?.type === 'text') {
            if (!fields(el, ['type', 'x', 'y', 'text', 'size', 'fill'])
                || !bounded(el.x, -8192, 8192) || !bounded(el.y, -8192, 8192) || !plain(el.text, 96)
                || ('size' in el && !bounded(el.size, 4, 120)) || ('fill' in el && !color(el.fill))) return false
            continue
        }
        if (!fields(el, ['type', 'commands', 'fill', 'stroke', 'strokeWidth']) || el.type !== 'path'
            || !('fill' in el || 'stroke' in el) || ('fill' in el && !color(el.fill))
            || ('stroke' in el && !color(el.stroke)) || ('strokeWidth' in el && !bounded(el.strokeWidth, 0.1, 32))
            || !Array.isArray(el.commands) || (budget.commands += el.commands.length) > 1024
            || el.commands[0]?.[0] !== 'M') return false
        for (const cmd of el.commands) {
            if (!Array.isArray(cmd)) return false
            const op = cmd[0]
            const length = op === 'M' || op === 'L' ? 3 : op === 'Q' ? 5 : op === 'C' ? 7 : op === 'Z' ? 1 : -1
            if (cmd.length !== length || !cmd.slice(1).every(n => bounded(n, -8192, 8192))) return false
        }
    }
    return true
}

function scene(section: Record<string, unknown>, budget: Budget) {
    const objects = section.objects
    if (!fields(section, ['type', 'title', 'objects']) || !Array.isArray(objects)
        || !objects.length || (budget.objects += objects.length) > 96) return false
    for (const obj of objects) {
        if (!color(obj?.color)) return false
        if (obj.type === 'mesh') {
            if (!fields(obj, ['type', 'vertices', 'faces', 'color'])) return false
            const { vertices, faces } = obj
            if (!Array.isArray(vertices) || vertices.length < 3 || (budget.vertices += vertices.length) > 1024
                || !Array.isArray(faces) || !faces.length || (budget.faces += faces.length) > 2048
                || !vertices.every(v => triple(v))) return false
            for (const face of faces) {
                if (!Array.isArray(face) || face.length !== 3 || new Set(face).size !== 3
                    || !face.every(i => Number.isInteger(i) && i >= 0 && i < vertices.length)) return false
            }
        } else if (!fields(obj, ['type', 'position', 'size', 'rotation', 'color'])
            || typeof obj.type !== 'string' || !['box', 'sphere', 'cylinder', 'cone'].includes(obj.type)
            || !triple(obj.position) || !triple(obj.size, true) || ('rotation' in obj && !triple(obj.rotation))) return false
    }
    return true
}

function validate(value: unknown) {
    if (!fields(value, ['kind', 'title', 'data']) || value.kind !== 'visualization' || !plain(value.title, 120)) return
    const data = value.data
    if (!fields(data, ['version', 'subtitle', 'sections']) || data.version !== 1
        || ('subtitle' in data && !plain(data.subtitle, 240))
        || !Array.isArray(data.sections) || !data.sections.length || data.sections.length > 6) return
    let count = 0
    const budget = { elements: 0, commands: 0, objects: 0, vertices: 0, faces: 0 }
    for (const section of data.sections) {
        if (section?.type === 'drawing' || section?.type === 'scene3d') {
            if ('title' in section && !plain(section.title, 96)) return
            if (!(section.type === 'drawing' ? drawing(section, budget) : scene(section, budget))) return
            continue
        }
        if (!fields(section, ['type', 'title', 'unit', 'items']) || typeof section.type !== 'string'
            || !['metrics', 'bars', 'line', 'steps', 'table'].includes(section.type)
            || ('title' in section && !plain(section.title, 96)) || ('unit' in section && !plain(section.unit, 16))
            || !Array.isArray(section.items) || !section.items.length || section.items.length > 24) return
        for (const item of section.items) {
            if (++count > 64 || !fields(item, ['label', 'value', 'tone', 'detail']) || !plain(item.label, 96)
                || ('detail' in item && !plain(item.detail, 240))
                || ('tone' in item && (typeof item.tone !== 'string'
                    || !['neutral', 'positive', 'warning', 'negative'].includes(item.tone)))) return
            if ('value' in item || ['metrics', 'bars', 'line'].includes(section.type)) {
                if (typeof item.value !== 'number' || !Number.isFinite(item.value) || Math.abs(item.value) > 1e12) return
            }
        }
    }
    return { kind: 'visualization' as const, title: value.title, data }
}

export function visualization(title: unknown, data: Record<string, unknown>): Visualization | undefined {
    const result = validate({kind:'visualization', title, data})
    if (result) return {type:'visualization', title:result.title, data:result.data as Visualization['data']}
}
