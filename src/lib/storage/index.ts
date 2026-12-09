import { isPackage } from '$lib/edition';
import { auth } from '$lib/integrations/auth';
import type { ProcessStore } from './adapter';
import { LocalStore } from './local';
import { SharePointStore } from './sharepoint';

export type { ProcessStore } from './adapter';

/** Picks SharePoint when it is configured (never in the colleague package, B42), otherwise the browser. */
export function createStore(): ProcessStore {
	const site = import.meta.env.VITE_SHAREPOINT_SITE_ID;
	const list = import.meta.env.VITE_SHAREPOINT_LIST_ID;
	if (!isPackage && site && list && auth.mode === 'entra') return new SharePointStore(site, list, auth);
	return new LocalStore();
}
