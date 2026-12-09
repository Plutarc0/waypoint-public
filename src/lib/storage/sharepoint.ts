/**
 * Stores process maps as items in a SharePoint list via Microsoft Graph.
 *
 * Create a list (e.g. "Process maps") with these columns:
 *   Title   (built in)          single line of text
 *   MapId   single line of text (indexed)
 *   Status  single line of text
 *   Version number
 *   Owner   single line of text
 *   MapJson multiple lines of text, plain text
 *
 * The signed-in user needs edit rights on the list. The Entra ID app needs the
 * delegated Graph permission Sites.ReadWrite.All (or Sites.Selected).
 */
import type { ProcessMap, ProcessStatus, ProcessSummary } from '$lib/types';
import type { AuthProvider } from '$lib/integrations/auth';
import type { ProcessStore } from './adapter';

const GRAPH = 'https://graph.microsoft.com/v1.0';
const SCOPES = ['Sites.ReadWrite.All'];

interface ListItem {
	id: string;
	fields: {
		Title?: string;
		MapId?: string;
		Status?: string;
		Version?: number;
		Owner?: string;
		MapJson?: string;
		Modified?: string;
	};
}

export class SharePointStore implements ProcessStore {
	readonly kind = 'sharepoint' as const;
	readonly name = 'SharePoint';
	private itemIds = new Map<string, string>();

	constructor(
		private siteId: string,
		private listId: string,
		private auth: AuthProvider
	) {}

	private get base() {
		return `/sites/${this.siteId}/lists/${this.listId}/items`;
	}

	private async graph<T>(path: string, init: RequestInit = {}): Promise<T> {
		const token = await this.auth.getToken(SCOPES);
		const res = await fetch(GRAPH + path, {
			...init,
			headers: {
				Authorization: `Bearer ${token}`,
				'Content-Type': 'application/json',
				Prefer: 'HonorNonIndexedQueriesWarningMayFailRandomly',
				...(init.headers ?? {})
			}
		});
		if (!res.ok) throw new Error(`SharePoint returned ${res.status}: ${await res.text()}`);
		return (res.status === 204 ? null : await res.json()) as T;
	}

	async list(): Promise<ProcessSummary[]> {
		const r = await this.graph<{ value: ListItem[] }>(
			`${this.base}?$expand=fields($select=Title,MapId,Status,Version,Owner,Modified)&$top=500`
		);
		return r.value
			.filter((i) => i.fields.MapId)
			.map((i) => {
				this.itemIds.set(i.fields.MapId!, i.id);
				return {
					id: i.fields.MapId!,
					title: i.fields.Title ?? 'Untitled process',
					status: (i.fields.Status as ProcessStatus) ?? 'draft',
					version: i.fields.Version ?? 1,
					owner: i.fields.Owner ?? '',
					updatedAt: i.fields.Modified ?? new Date(0).toISOString()
				};
			})
			.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
	}

	private async findItem(mapId: string): Promise<ListItem | null> {
		const filter = encodeURIComponent(`fields/MapId eq '${mapId.replace(/'/g, "''")}'`);
		const r = await this.graph<{ value: ListItem[] }>(
			`${this.base}?$expand=fields&$filter=${filter}&$top=1`
		);
		const item = r.value[0] ?? null;
		if (item) this.itemIds.set(mapId, item.id);
		return item;
	}

	async get(id: string) {
		const item = await this.findItem(id);
		return item?.fields.MapJson ? (JSON.parse(item.fields.MapJson) as ProcessMap) : null;
	}

	async save(map: ProcessMap) {
		const fields = {
			Title: map.title,
			MapId: map.id,
			Status: map.status,
			Version: map.version,
			Owner: map.owner,
			MapJson: JSON.stringify(map)
		};
		const itemId = this.itemIds.get(map.id) ?? (await this.findItem(map.id))?.id;
		if (itemId) {
			await this.graph(`${this.base}/${itemId}/fields`, {
				method: 'PATCH',
				body: JSON.stringify(fields)
			});
		} else {
			const created = await this.graph<ListItem>(this.base, {
				method: 'POST',
				body: JSON.stringify({ fields })
			});
			this.itemIds.set(map.id, created.id);
		}
	}

	async remove(id: string) {
		const itemId = this.itemIds.get(id) ?? (await this.findItem(id))?.id;
		if (!itemId) return;
		await this.graph(`${this.base}/${itemId}`, { method: 'DELETE' });
		this.itemIds.delete(id);
	}
}
