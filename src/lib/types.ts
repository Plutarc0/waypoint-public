import type { Node, Edge } from '@xyflow/svelte';

export type StepKind = 'start' | 'task' | 'decision' | 'subprocess' | 'document' | 'end';
export type Notation = 'simple' | 'bpmn' | 'infographic';
export type InfoTheme = 'dark' | 'light';
export type ProcessStatus = 'draft' | 'review' | 'published';

export interface StepData extends Record<string, unknown> {
	kind: StepKind;
	label: string;
	/** Shorter name for the infographic (view and export); the full name stays in tooltips and details */
	shortLabel?: string;
	owner?: string;
	system?: string;
	duration?: string;
	description?: string;
	/** Reference document, e.g. a SharePoint URL */
	link?: string;
	/** For sub-processes: the id of another process map */
	linkedMapId?: string;
	/** Icon shown in the infographic view, a key of ICONS */
	icon?: string;
	/** R14: for decisions, the gateway type (gateways.ts); missing means exclusive */
	gateway?: 'exclusive' | 'parallel' | 'inclusive';
}

export interface LaneData extends Record<string, unknown> {
	label: string;
	tint: number;
}

/** A vertical band across the lanes, e.g. "Submission" or "Assessment" */
export interface PhaseData extends Record<string, unknown> {
	label: string;
}

/** A named route through the map: which arrow to follow at each decision */
export interface SavedPath {
	id: string;
	name: string;
	/** decision step id to chosen outgoing arrow id */
	choices: Record<string, string>;
}

export interface ProcessMeta {
	id: string;
	title: string;
	description: string;
	owner: string;
	status: ProcessStatus;
	version: number;
	createdAt: string;
	updatedAt: string;
	/** Saved paths for path view */
	paths?: SavedPath[];
	/** Role and task grid (grid.ts): cards snap to columns and are numbered by column. Off when missing */
	grid?: boolean;
}

export interface ProcessMap extends ProcessMeta {
	schema: 1;
	nodes: Node[];
	edges: Edge[];
}

export type ProcessSummary = Pick<
	ProcessMeta,
	'id' | 'title' | 'status' | 'version' | 'updatedAt' | 'owner'
>;
