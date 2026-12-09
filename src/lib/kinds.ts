import type { StepKind } from './types';

interface KindInfo {
	/** Name in simple mode */
	name: string;
	/** Name in BPMN mode */
	bpmn: string;
	hint: string;
	defaultLabel: string;
}

export const KINDS: Record<StepKind, KindInfo> = {
	start: {
		name: 'Start',
		bpmn: 'Start event',
		hint: 'Where the process begins',
		defaultLabel: 'Process starts'
	},
	task: {
		name: 'Step',
		bpmn: 'Task',
		hint: 'A piece of work someone does',
		defaultLabel: 'New step'
	},
	decision: {
		name: 'Decision',
		bpmn: 'Exclusive gateway',
		hint: 'A yes/no or either/or choice',
		defaultLabel: 'Decision?'
	},
	subprocess: {
		name: 'Sub-process',
		bpmn: 'Sub-process',
		hint: 'Points to another process map',
		defaultLabel: 'Sub-process'
	},
	document: {
		name: 'Document',
		bpmn: 'Data object',
		hint: 'A form, file or record',
		defaultLabel: 'Document'
	},
	end: {
		name: 'End',
		bpmn: 'End event',
		hint: 'Where the process finishes',
		defaultLabel: 'Process ends'
	}
};

/** dataTransfer type used when dragging a shape from the palette onto the canvas */
export const DRAG_TYPE = 'application/x-waypoint-kind';

export const KIND_ORDER: StepKind[] = ['start', 'task', 'decision', 'subprocess', 'document', 'end'];

export function isStepKind(v: unknown): v is StepKind {
	return typeof v === 'string' && v in KINDS;
}
