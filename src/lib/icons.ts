/**
 * Icon set for the infographic view and exports.
 * Each icon is SVG markup on a 24 x 24 grid, drawn with strokes in currentColor
 * (stroke width 2, round caps), so it works inline in the editor and in exported SVG.
 */
import type { StepKind } from './types';

export interface IconDef {
	label: string;
	svg: string;
}

export const ICONS: Record<string, IconDef> = {
	play: { label: 'Start', svg: '<path d="M8 5.5v13l10.5-6.5z"/>' },
	flag: { label: 'Finish', svg: '<path d="M5.5 21V4"/><path d="M5.5 4.5h11l-2.2 4 2.2 4h-11"/>' },
	check: { label: 'Done', svg: '<path d="M5 12.5l4.5 4.5L19 7.5"/>' },
	clipboard: {
		label: 'Task',
		svg: '<rect x="5" y="4.5" width="14" height="16.5" rx="2"/><rect x="9" y="2.5" width="6" height="4" rx="1"/><path d="M9 13l2 2 4-4"/>'
	},
	help: {
		label: 'Question',
		svg: '<path d="M9.2 9a3 3 0 1 1 4.3 2.7c-1 .5-1.5 1.2-1.5 2.3v.5"/><path d="M12 18v.2"/>'
	},
	layers: { label: 'Sub-process', svg: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>' },
	document: {
		label: 'Document',
		svg: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><path d="M9 12.5h6M9 16.5h6"/>'
	},
	user: { label: 'Person', svg: '<circle cx="12" cy="8" r="4"/><path d="M4 20.5c1.5-4 4.5-6 8-6s6.5 2 8 6"/>' },
	users: {
		label: 'Team',
		svg: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 19.5c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5"/><path d="M15.5 4.8a3.5 3.5 0 0 1 0 6.4"/><path d="M18 14.3c1.7.8 2.9 2.6 3.5 5.2"/>'
	},
	mail: { label: 'Email', svg: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5l8.5 6.5 8.5-6.5"/>' },
	chat: { label: 'Conversation', svg: '<path d="M4 5h16v11H9.5L4 20z"/>' },
	approve: {
		label: 'Approve',
		svg: '<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6z"/><path d="M8.8 12l2.2 2.2 4.2-4.4"/>'
	},
	sign: { label: 'Sign or edit', svg: '<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>' },
	search: { label: 'Review', svg: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>' },
	cart: {
		label: 'Purchase',
		svg: '<circle cx="9" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/><path d="M2.5 3.5h3l2.4 11.5h10.6l2-8H6.6"/>'
	},
	money: {
		label: 'Payment',
		svg: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.8"/><path d="M6 9.5v5M18 9.5v5"/>'
	},
	calendar: {
		label: 'Schedule',
		svg: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'
	},
	clock: { label: 'Wait', svg: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>' },
	laptop: { label: 'System', svg: '<rect x="4.5" y="5" width="15" height="10" rx="1.5"/><path d="M2.5 19h19"/>' },
	database: {
		label: 'Data',
		svg: '<ellipse cx="12" cy="6" rx="7.5" ry="3"/><path d="M4.5 6v12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6"/><path d="M4.5 12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3"/>'
	},
	settings: {
		label: 'Configure',
		svg: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>'
	},
	truck: {
		label: 'Delivery',
		svg: '<path d="M2.5 6h11v10h-11z"/><path d="M13.5 9.5h4l3 3.5v3h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>'
	},
	plane: {
		label: 'Flight',
		svg: '<path d="M12 2.5c.9 0 1.5.8 1.5 1.8V10l7.5 4.5v2L13.5 14v4.5l2.5 2V22L12 21l-4 1v-1.5l2.5-2V14L3 16.5v-2l7.5-4.5V4.3c0-1 .6-1.8 1.5-1.8z"/>'
	},
	alert: { label: 'Risk', svg: '<path d="M12 3.5l9.5 16.5h-19z"/><path d="M12 10v4.5M12 17.3v.2"/>' },
	link: {
		label: 'Link',
		svg: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'
	}
};

export const ICON_KEYS = Object.keys(ICONS);

export const DEFAULT_ICON: Record<StepKind, string> = {
	start: 'play',
	end: 'flag',
	task: 'clipboard',
	decision: 'help',
	subprocess: 'layers',
	document: 'document'
};

export function iconFor(kind: StepKind, icon?: string): IconDef {
	return ICONS[icon && ICONS[icon] ? icon : DEFAULT_ICON[kind]] ?? ICONS.clipboard;
}
