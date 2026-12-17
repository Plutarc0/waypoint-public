import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileSpec, SpecError } from '../scripts/compile';
import { parseProcessJson } from '$lib/export/json';
import { INFO_SIZE } from '$lib/infographic';
import type { StepData } from '$lib/types';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

describe('map compiler (B86)', () => {
	const spec = fixture('purchase.wpt');

	it('compiles a spec with all six kinds, two lanes, two phases, a dashed arrow and a saved path', () => {
		const { map, failed, issues } = compileSpec(spec);
		const steps = map.nodes.filter((n) => n.type === 'step');
		expect(new Set(steps.map((s) => (s.data as StepData).kind))).toEqual(
			new Set(['start', 'task', 'decision', 'subprocess', 'document', 'end'])
		);
		expect(map.nodes.filter((n) => n.type === 'lane').map((n) => n.id)).toEqual(['req', 'mgr']);
		expect(map.nodes.filter((n) => n.type === 'phase')).toHaveLength(2);
		expect(map.edges.map((e) => e.id)).toEqual(['e1', 'e2', 'e3', 'e4', 'e5', 'e6']);
		expect(map.edges.find((e) => e.id === 'e6')?.data).toEqual({ dashed: true });
		expect(map.edges.find((e) => e.id === 'e3')?.label).toBe('Yes');
		// The compiler chooses no arrow sides: Waypoint does
		for (const e of map.edges) expect(e.sourceHandle ?? e.targetHandle).toBeUndefined();
		expect(map.paths).toEqual([{ id: 'path-1', name: 'Large purchase', choices: { 's-check': 'e3' } }]);
		const submit = steps.find((s) => s.id === 's-submit')!.data as StepData;
		expect(submit.description).toBe(
			'Fill in the request form in the portal.\n- Attach a quote for anything over CHF 1,000\n- Choose the cost centre from the list'
		);
		expect(steps.find((s) => s.id === 's-approve')!.data.link).toBe('https://example.com/policy#approval');
		expect(failed).toBe(false);
		expect(issues.filter((i) => ['dead-end', 'no-way-in', 'unlabelled-branch'].includes(i.kind))).toEqual([]);
	});

	it('gives a file the app reads back unchanged', () => {
		const { json, map } = compileSpec(spec);
		const back = parseProcessJson(json);
		expect(back.id).toBe(map.id);
		expect(back.title).toBe(map.title);
		expect(back.nodes).toEqual(map.nodes);
		expect(back.edges).toEqual(map.edges);
		expect(back.paths).toEqual(map.paths);
	});

	it('keeps every step in its lane and phase, with no two cards overlapping', () => {
		const { map } = compileSpec(spec);
		const steps = map.nodes.filter((n) => n.type === 'step');
		const box = (n: (typeof steps)[number]) => {
			const s = INFO_SIZE[(n.data as StepData).kind];
			return { x: n.position.x, y: n.position.y, w: s.w, h: s.h };
		};
		for (let i = 0; i < steps.length; i++)
			for (let j = i + 1; j < steps.length; j++) {
				const a = box(steps[i]);
				const b = box(steps[j]);
				const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
				expect(apart, `${steps[i].id} and ${steps[j].id} overlap`).toBe(true);
			}
		const lane = (id: string) => map.nodes.find((n) => n.id === id)!;
		for (const [step, laneId] of [['s-start', 'req'], ['s-check', 'mgr'], ['s-po', 'req']]) {
			const b = box(steps.find((s) => s.id === step)!);
			const l = lane(laneId);
			expect(b.y + b.h / 2).toBeGreaterThanOrEqual(l.position.y);
			expect(b.y + b.h / 2).toBeLessThan(l.position.y + (l.height ?? 0));
		}
		const [p1, p2] = map.nodes.filter((n) => n.type === 'phase');
		const cx = (id: string) => { const b = box(steps.find((s) => s.id === id)!); return b.x + b.w / 2; };
		expect(cx('s-check')).toBeLessThan(p1.position.x + (p1.width ?? 0));
		expect(cx('s-approve')).toBeGreaterThanOrEqual(p2.position.x);
	});

	it('gives identical bytes for the same spec and date', () => {
		expect(compileSpec(spec).json).toBe(compileSpec(spec).json);
		expect(compileSpec(spec, { date: '2026-03-04' }).json).toContain('"createdAt": "2026-03-04T00:00:00.000Z"');
	});

	const errorOf = (name: string) => {
		try {
			compileSpec(fixture(name));
		} catch (e) {
			if (e instanceof SpecError) return e.errors;
			throw e;
		}
		throw new Error(`${name} compiled without an error`);
	};

	it('names an unknown lane with its line', () => {
		expect(errorOf('bad-lane.wpt')).toEqual([{ line: 3, message: 'unknown lane "nowhere" for step "t1"' }]);
	});
	it('names a duplicate id with its line', () => {
		expect(errorOf('bad-duplicate.wpt')).toEqual([{ line: 3, message: 'duplicate id "s1" (first used on line 2)' }]);
	});
	it('names an arrow to a missing step with its line', () => {
		expect(errorOf('bad-arrow.wpt')).toEqual([{ line: 4, message: 'arrow s1 -> missing: no step "missing"' }]);
	});
	it('names an unknown kind with its line', () => {
		expect(errorOf('bad-kind.wpt')[0]).toMatchObject({ line: 3 });
		expect(errorOf('bad-kind.wpt')[0].message).toMatch(/^unknown kind "gateway"/);
	});

	it('lists dead ends, steps with no way in and unlabelled branches, and still gives a file', () => {
		const r = compileSpec('lane a "A"\nstart s "Go" @a\ndecision d "Ok?" @a\ntask t "Fix" @a\ntask u "Ship" @a\ns -> d\nd -> t\nd -> u\ntask lost "Lost" @a\n');
		expect(r.failed).toBe(true);
		expect(r.issues.map((i) => i.kind)).toEqual(expect.arrayContaining(['dead-end', 'no-way-in', 'unlabelled-branch']));
		expect(r.json.length).toBeGreaterThan(0);
	});

	it('lists a saved path choice with no such arrow as an unknown id', () => {
		const r = compileSpec('lane a "A"\nstart s "Go" @a\nend e "Done" @a\ns -> e\npath "P": s=nowhere\n');
		expect(r.failed).toBe(true);
		expect(r.issues[0].kind).toBe('unknown-id');
	});
});
