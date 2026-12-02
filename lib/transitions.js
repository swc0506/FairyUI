// Transition (动效) authoring: build <transition> XML from a JSON spec, parse existing
// transitions back, and enforce the "lock the start frame" rule the FairyGUI skill documents.
import fs from 'node:fs';
import path from 'node:path';
import { parseAttrs, parseXml, attrOf } from './xml.js';

/** item@type values the Unity SDK understands (TransitionActionType). */
export const TRANSITION_TYPES = [
  'XY',
  'Size',
  'Scale',
  'Rotation',
  'Alpha',
  'Pivot',
  'Skew',
  'Color',
  'ColorFilter',
  'Visible',
  'Animation',
  'Transition',
  'Sound',
  'Shake',
  'Text',
  'Icon',
];

/** Documented value shapes, used for validation hints and for `fairyui_transition templates`. */
export const TYPE_VALUE_SHAPE = {
  XY: 'x,y（"-" 表示该轴保持不变）',
  Size: 'width,height',
  Scale: 'scaleX,scaleY',
  Rotation: 'angle',
  Alpha: '0.00~1.00',
  Pivot: 'x,y（0~1，不建议用动效改轴心）',
  Skew: 'skewX,skewY',
  Color: '#RRGGBB',
  ColorFilter: 'brightness,contrast,saturation,hue（-1~1，不建议）',
  Visible: 'true / false',
  Animation: '帧,p(播放)/s(停止)',
  Transition: '动效名,重复次数（0=停止）',
  Sound: 'ui://…[,音量0-100]',
  Shake: '振幅,持续秒数',
  Text: '文本内容',
  Icon: 'ui://…',
};

/** Easing names accepted by the editor (FairyGUI EaseType). */
export const EASE_NAMES = (() => {
  const out = new Set(['Linear', 'Custom']);
  for (const family of ['Sine', 'Quad', 'Cubic', 'Quart', 'Quint', 'Expo', 'Circ', 'Elastic', 'Back', 'Bounce']) {
    for (const mode of ['In', 'Out', 'InOut']) out.add(`${family}.${mode}`);
  }
  return out;
})();

const PAIR_TYPES = new Set(['XY', 'Size', 'Scale', 'Pivot', 'Skew']);

function xmlEscapeAttr(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function attrsToString(attrs) {
  return attrs.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}="${v}"`).join(' ');
}

/** Validate one value string for an item type; returns a warning message or undefined. */
function validateValue(type, value, label) {
  if (value === undefined || value === null || value === '') return undefined;
  const raw = String(value);
  if (type === 'Alpha') {
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 && n <= 1.5 ? undefined : `${label}: Alpha 应为 0~1（收到 "${raw}"）`;
  }
  if (type === 'Rotation') {
    return Number.isFinite(Number(raw)) ? undefined : `${label}: Rotation 应为角度数值（收到 "${raw}"）`;
  }
  if (type === 'Visible') {
    return raw === 'true' || raw === 'false' ? undefined : `${label}: Visible 应为 "true" 或 "false"（收到 "${raw}"）`;
  }
  if (PAIR_TYPES.has(type)) {
    const parts = raw.split(',');
    if (parts.length !== 2) return `${label}: ${type} 应为 "${TYPE_VALUE_SHAPE[type]}"（收到 "${raw}"）`;
    const bad = parts.filter((part) => part !== '-' && part.trim() !== '' && !Number.isFinite(Number(part.trim())));
    if (bad.length > 0) return `${label}: ${type} 含非数值分量 ${bad.join(',')}（收到 "${raw}"）`;
  }
  return undefined;
}

function normalizeTarget(rawTarget, idByName) {
  if (rawTarget === undefined || rawTarget === null || rawTarget === '') return { id: '', note: undefined };
  const value = String(rawTarget).trim();
  if (idByName && idByName.has(value)) return { id: idByName.get(value), note: undefined };
  // Accept a raw element id (n3, n14_mosk) when it is not a known node name.
  if (/^n\d+([_][A-Za-z0-9]+)?$/.test(value)) return { id: value, note: `target "${value}" 按元素 id 处理（不是本组件的节点名）` };
  return { id: '', error: `target "${value}" 不是该组件的节点名或元素 id` };
}

/**
 * Build <transition> XML blocks from a spec array.
 * Auto-inserts the t=0 lock keyframe for every delayed (time>0) tween, which is the
 * single most common FairyGUI animation bug.
 */
export function buildTransitions({ transitions, idByName, warnings = [], indent = '  ' }) {
  if (!Array.isArray(transitions) || transitions.length === 0) return { xml: '', blocks: [], insertedLocks: [] };
  const blocks = [];
  const insertedLocks = [];
  transitions.forEach((spec, index) => {
    if (!spec || typeof spec !== 'object') throw new Error(`transitions[${index}] 必须是对象`);
    const name = String(spec.name || '').trim();
    if (!name) throw new Error(`transitions[${index}].name 必填`);
    if (!/^[A-Za-z_][\w]*$/.test(name)) warnings.push(`transitions[${index}]: 动效名 "${name}" 建议使用合法 C# 标识符（代码里按名字取）`);
    const rootAttrs = [['name', xmlEscapeAttr(name)]];
    if (spec.frameRate !== undefined) {
      const fr = Number(spec.frameRate);
      if (!Number.isFinite(fr) || fr <= 0) throw new Error(`transitions[${index}].frameRate 必须是正数`);
      rootAttrs.push(['frameRate', String(Math.round(fr))]);
    }
    if (spec.options !== undefined) rootAttrs.push(['options', String(Number(spec.options) || 0)]);
    if (spec.autoPlay === true) {
      rootAttrs.push(['autoPlay', 'true']);
      if (spec.autoPlayRepeat !== undefined) rootAttrs.push(['autoPlayRepeat', String(Number(spec.autoPlayRepeat))]);
      if (spec.autoPlayDelay !== undefined) rootAttrs.push(['autoPlayDelay', String(Number(spec.autoPlayDelay))]);
    }
    const rawItems = Array.isArray(spec.items) ? spec.items : [];
    if (rawItems.length === 0) throw new Error(`transitions[${index}] ("${name}") 至少需要一个 items 项`);

    const items = rawItems.map((item, itemIndex) => {
      const where = `transitions[${index}]("${name}").items[${itemIndex}]`;
      if (!item || typeof item !== 'object') throw new Error(`${where} 必须是对象`);
      const type = String(item.type || '').trim();
      if (!TRANSITION_TYPES.includes(type)) {
        throw new Error(`${where}.type "${item.type}" 无效，可选：${TRANSITION_TYPES.join(', ')}`);
      }
      const time = Number(item.time);
      if (!Number.isFinite(time) || time < 0) throw new Error(`${where}.time 必须是非负帧数`);
      const target = normalizeTarget(item.target, idByName);
      if (target.error) throw new Error(`${where}: ${target.error}`);
      if (target.note) warnings.push(`${where}: ${target.note}`);
      if (item.ease !== undefined && !EASE_NAMES.has(String(item.ease))) {
        warnings.push(`${where}.ease "${item.ease}" 不在已知缓动列表里，编辑器可能忽略`);
      }
      for (const key of ['startValue', 'endValue', 'value']) {
        const warning = validateValue(type, item[key], `${where}.${key}`);
        if (warning) warnings.push(warning);
      }
      const tween = item.tween === true;
      if (tween && (item.startValue === undefined || item.endValue === undefined)) {
        warnings.push(`${where}: tween=true 但缺少 ${item.startValue === undefined ? 'startValue' : 'endValue'}，该补间不会生效`);
      }
      if (tween && item.duration === undefined) warnings.push(`${where}: tween=true 但缺少 duration`);
      if (!tween && item.startValue !== undefined) warnings.push(`${where}: tween=false 时 startValue 无效，请改用 value`);
      return {
        time: Math.round(time),
        type,
        target: target.id,
        tween,
        startValue: item.startValue === undefined ? undefined : String(item.startValue),
        endValue: item.endValue === undefined ? undefined : String(item.endValue),
        duration: item.duration === undefined ? undefined : Math.round(Number(item.duration)),
        ease: item.ease === undefined ? undefined : String(item.ease),
        repeat: item.repeat === undefined ? undefined : Number(item.repeat),
        yoyo: item.yoyo === true ? true : undefined,
        label: item.label === undefined ? undefined : String(item.label),
        label2: item.label2 === undefined ? undefined : String(item.label2),
        value: item.value === undefined ? undefined : String(item.value),
        path: item.path === undefined ? undefined : String(item.path),
      };
    });

    // --- The lock rule: any tween that starts after frame 0 needs a t=0 non-tween keyframe
    //     pinning the same target+type, otherwise the element flashes in its rest state.
    //     A tween that already starts at t=0 pins that property itself, so later segments
    //     on the same property (multi-beat loops) must NOT get an extra lock, which would
    //     fight the first segment's startValue.
    const lockKey = (item) => `${item.target || '@self'}|${item.type}`;
    const locked = new Set(items.filter((item) => item.time === 0 && !item.tween).map(lockKey));
    const pinnedAtZero = new Set(items.filter((item) => item.time === 0 && item.tween).map(lockKey));
    const locks = [];
    for (const item of items) {
      if (!item.tween || item.time === 0) continue;
      const key = lockKey(item);
      if (locked.has(key) || pinnedAtZero.has(key)) continue;
      locked.add(key);
      const value = item.startValue !== undefined ? item.startValue : item.value;
      if (value === undefined) {
        warnings.push(`transitions[${index}]("${name}"): ${item.type} 在 time=${item.time} 延迟补间，但无法推断起始值，请显式给 startValue`);
        continue;
      }
      locks.push({ time: 0, type: item.type, target: item.target, tween: false, value });
      insertedLocks.push({ transition: name, type: item.type, target: item.target || '(self)', value });
    }
    const all = [...locks, ...items].sort((a, b) => a.time - b.time || 0);
    const seenLabels = new Set();
    for (const item of all) {
      if (item.label) {
        if (seenLabels.has(item.label)) warnings.push(`transitions[${index}]("${name}"): 标签 "${item.label}" 重复`);
        seenLabels.add(item.label);
      }
    }

    const lines = all.map((item) => {
      const attrs = [['time', String(item.time)], ['type', item.type]];
      if (item.target) attrs.push(['target', xmlEscapeAttr(item.target)]);
      if (item.tween) attrs.push(['tween', 'true']);
      if (item.startValue !== undefined) attrs.push(['startValue', xmlEscapeAttr(item.startValue)]);
      if (item.endValue !== undefined) attrs.push(['endValue', xmlEscapeAttr(item.endValue)]);
      if (item.duration !== undefined) attrs.push(['duration', String(item.duration)]);
      if (item.ease) attrs.push(['ease', item.ease]);
      if (item.repeat !== undefined) attrs.push(['repeat', String(item.repeat)]);
      if (item.yoyo) attrs.push(['yoyo', 'true']);
      if (item.path) attrs.push(['path', xmlEscapeAttr(item.path)]);
      if (item.value !== undefined) attrs.push(['value', xmlEscapeAttr(item.value)]);
      if (item.label) attrs.push(['label', xmlEscapeAttr(item.label)]);
      if (item.label2) attrs.push(['label2', xmlEscapeAttr(item.label2)]);
      return `${indent}  <item ${attrsToString(attrs)}/>`;
    });
    const xml = `${indent}<transition ${attrsToString(rootAttrs)}>\n${lines.join('\n')}\n${indent}</transition>`;
    blocks.push({ name, xml, spec: { name, ...spec, items: all } });
  });
  return { xml: blocks.map((block) => block.xml).join('\n'), blocks, insertedLocks };
}

/** Parse one <transition> element (string) into a spec object. */
export function parseTransitionXml(xml) {
  const open = String(xml).match(/<transition\b([^>]*)>/);
  if (!open) throw new Error('not a <transition> block');
  const root = parseAttrs(open[1]);
  const spec = {
    name: root.name || '',
    ...(root.frameRate ? { frameRate: Number(root.frameRate) } : {}),
    ...(root.options ? { options: Number(root.options) } : {}),
    ...(root.autoPlay === 'true' ? { autoPlay: true } : {}),
    ...(root.autoPlayRepeat !== undefined ? { autoPlayRepeat: Number(root.autoPlayRepeat) } : {}),
    ...(root.autoPlayDelay !== undefined ? { autoPlayDelay: Number(root.autoPlayDelay) } : {}),
    items: [],
  };
  const itemRe = /<item\b([^>]*?)\/>/g;
  let m;
  while ((m = itemRe.exec(xml)) !== null) {
    const attrs = parseAttrs(m[1]);
    spec.items.push({
      time: Number(attrs.time ?? 0),
      type: attrs.type,
      ...(attrs.target ? { target: attrs.target } : {}),
      ...(attrs.tween === 'true' ? { tween: true } : {}),
      ...(attrs.startValue !== undefined ? { startValue: attrs.startValue } : {}),
      ...(attrs.endValue !== undefined ? { endValue: attrs.endValue } : {}),
      ...(attrs.duration !== undefined ? { duration: Number(attrs.duration) } : {}),
      ...(attrs.ease !== undefined ? { ease: attrs.ease } : {}),
      ...(attrs.repeat !== undefined ? { repeat: Number(attrs.repeat) } : {}),
      ...(attrs.yoyo === 'true' ? { yoyo: true } : {}),
      ...(attrs.value !== undefined ? { value: attrs.value } : {}),
      ...(attrs.path !== undefined ? { path: attrs.path } : {}),
      ...(attrs.label !== undefined ? { label: attrs.label } : {}),
      ...(attrs.label2 !== undefined ? { label2: attrs.label2 } : {}),
    });
  }
  return spec;
}

/** Read every <transition> in a component XML file, plus node name→id, id→name and id→[x,y]. */
export function readTransitions(rawText) {
  const text = String(rawText).replace(/^\uFEFF/, '');
  const transitions = [];
  const re = /<transition\b[^>]*>[\s\S]*?<\/transition>/g;
  let m;
  while ((m = re.exec(text)) !== null) transitions.push(parseTransitionXml(m[0]));
  const idByName = new Map();
  const nameById = new Map();
  const positionById = new Map();
  const root = parseXml(text);
  const displayList = root && root.children.find((child) => child.tag === 'displayList');
  for (const node of (displayList && displayList.children) || []) {
    const id = attrOf(node, 'id');
    const name = attrOf(node, 'name');
    if (id && name) idByName.set(name, id);
    if (id) nameById.set(id, name || '');
    const xy = attrOf(node, 'xy');
    if (id && xy) {
      const parts = xy.split(',').map((part) => Number(part.trim()));
      if (parts.length === 2 && parts.every(Number.isFinite)) positionById.set(id, parts);
    }
  }
  return { transitions, idByName, nameById, positionById };
}

/**
 * Rewrite a template's XY keyframes so they animate around the target node's real position.
 * Templates store coordinates relative to (0,0) — e.g. "from y=300 to y=0" for a panel that
 * rests at y=0. Copying them onto a node at y=1600 would snap it to the origin, so every
 * non-"-" component is treated as a displacement and added to the target's actual x/y.
 */
export function adaptXyToTarget(items, position) {
  if (!Array.isArray(position) || position.length !== 2) return { items, adapted: 0 };
  const [ax, ay] = position;
  let adapted = 0;
  const parseAxis = (raw) => {
    const value = String(raw ?? '').trim();
    if (value === '-' || value === '') return { offset: 0, keep: true };
    const n = Number(value);
    if (!Number.isFinite(n)) return { offset: 0, keep: true };
    return { offset: n, keep: false };
  };
  const fmt = (value) => (Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100));
  const next = items.map((item) => {
    if (item.type !== 'XY') return item;
    const startParts = String(item.startValue ?? '').split(',');
    const endParts = String(item.endValue ?? '').split(',');
    if (startParts.length !== 2 || endParts.length !== 2) return item;
    const sx = parseAxis(startParts[0]);
    const sy = parseAxis(startParts[1]);
    const ex = parseAxis(endParts[0]);
    const ey = parseAxis(endParts[1]);
    if (sx.keep && sy.keep && ex.keep && ey.keep) return item;
    const join = (x, y, keepX, keepY) => `${keepX ? '-' : fmt(x)},${keepY ? '-' : fmt(y)}`;
    const out = {
      ...item,
      startValue: join(ax + sx.offset, ay + sy.offset, sx.keep, sy.keep),
      endValue: join(ax + ex.offset, ay + ey.offset, ex.keep, ey.keep),
    };
    adapted += 1;
    return out;
  });
  return { items: next, adapted };
}

function stripTransition(text, name) {
  const escaped = String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\n[ \\t]*<transition\\b[^>]*\\bname="${escaped}"[^>]*>[\\s\\S]*?</transition>`, 'g');
  return text.replace(re, '');
}

/** Insert or replace a transition block in a component XML document. */
export function upsertTransitionText(rawText, name, blockXml) {
  let text = String(rawText).replace(/^\uFEFF/, '');
  text = stripTransition(text, name);
  const close = text.lastIndexOf('</component>');
  if (close < 0) throw new Error('component XML has no </component>');
  const before = text.slice(0, close).replace(/\s*$/, '');
  const after = text.slice(close);
  return `${before}\n${blockXml}\n${after}`;
}

/** Remove one transition by name; returns { text, removed }. */
export function removeTransitionText(rawText, name) {
  const text = String(rawText).replace(/^\uFEFF/, '');
  const next = stripTransition(text, name);
  return { text: next, removed: next !== text };
}

export function readFileText(file) {
  return fs.readFileSync(file, 'utf8');
}

export function writeFileText(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${String(text).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')}`, 'utf8');
}
