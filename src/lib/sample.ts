import type { ProcessMap } from './types';
import { laneNode, makeEdge, phaseNode, stepNode, uid } from './util';
import { MIN_COLUMNS, colLeft } from './grid';

/** A worked example so the first visit is not an empty canvas. */
export function createSampleMap(): ProcessMap {
	const now = new Date().toISOString();
	return {
		schema: 1,
		id: uid('map-'),
		title: 'Purchase request approval',
		description:
			'How an employee requests a purchase, who approves it and how procurement places the order.',
		owner: 'Procurement',
		status: 'draft',
		version: 1,
		createdAt: now,
		updatedAt: now,
		nodes: [
			laneNode('lane-req', 'Requester', 0, 0, 240),
			laneNode('lane-mgr', 'Line manager', 1, 240, 240),
			laneNode('lane-proc', 'Procurement', 2, 480, 240),
			phaseNode('ph-request', 'Request', 0, 480, 720),
			phaseNode('ph-approval', 'Approval', 480, 520, 720),
			phaseNode('ph-order', 'Ordering', 1000, 620, 720),
			stepNode('s-start', 'start', 'Need identified', 120, 98),
			stepNode('s-submit', 'task', 'Submit purchase request', 300, 84, {
				owner: 'Requester',
				system: 'Purchasing portal',
				duration: '15 min',
				description: 'Fill in the request form in the portal.\n- Attach a quote for anything over CHF 1,000\n- Choose the cost centre from the list'
			}),
			stepNode('s-check', 'decision', 'Over CHF 5,000?', 560, 310),
			stepNode('s-approve', 'task', 'Approve request', 800, 324, {
				owner: 'Line manager',
				system: 'Purchasing portal',
				duration: '1 day'
			}),
			stepNode('s-po', 'task', 'Raise purchase order', 1060, 564, {
				owner: 'Buyer',
				system: 'SAP',
				duration: '2 hours'
			}),
			stepNode('s-end', 'end', 'Order placed', 1340, 518),
			stepNode('s-doc', 'document', 'Purchase order', 1320, 630)
		],
		edges: [
			makeEdge('e1', 's-start', 'r', 's-submit', 'l'),
			makeEdge('e2', 's-submit', 'r', 's-check', 't'),
			makeEdge('e3', 's-check', 'r', 's-approve', 'l', { label: 'Yes' }),
			makeEdge('e4', 's-check', 'b', 's-po', 'l', { label: 'No' }),
			makeEdge('e5', 's-approve', 'r', 's-po', 't'),
			makeEdge('e6', 's-po', 'r', 's-end', 'l'),
			makeEdge('e7', 's-po', 'b', 's-doc', 'l', { dashed: true })
		]
	};
}

export function createBlankMap(title = 'Untitled process'): ProcessMap {
	const now = new Date().toISOString();
	return {
		schema: 1,
		id: uid('map-'),
		title,
		description: '',
		owner: '',
		status: 'draft',
		version: 1,
		createdAt: now,
		updatedAt: now,
		// New maps use the role and task grid (B24); the start sits in the first column
		grid: true,
		nodes: [
			// Two columns wide (B49): the start's and one for the next task; lanes grow as tasks are added
			{ ...laneNode(uid('lane-'), 'First role', 0, 0), width: colLeft(MIN_COLUMNS) },
			{ ...laneNode(uid('lane-'), 'Second role', 1, 220), width: colLeft(MIN_COLUMNS) },
			// Centred in column 0 (grid.ts colCentre(0) = 200; a start is about 124 wide)
			stepNode(uid('s-'), 'start', 'Process starts', 138, 88)
		],
		edges: []
	};
}
