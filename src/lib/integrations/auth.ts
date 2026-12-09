/**
 * Sign-in. Local mode needs nothing; Entra ID mode switches on when
 * VITE_ENTRA_CLIENT_ID and VITE_ENTRA_TENANT_ID are set in `.env`.
 *
 * MSAL is loaded on demand, so local mode never downloads it.
 * The colleague package (B33) is always local mode.
 */
import { isPackage } from '$lib/edition';

export interface AuthUser {
	name: string;
	email?: string;
}

export interface AuthProvider {
	readonly mode: 'local' | 'entra';
	init(): Promise<AuthUser | null>;
	signIn(): Promise<AuthUser | null>;
	signOut(): Promise<void>;
	/** Access token for Microsoft Graph (SharePoint, Teams, etc.) */
	getToken(scopes: string[]): Promise<string>;
}

class LocalAuth implements AuthProvider {
	readonly mode = 'local' as const;
	async init() {
		return null;
	}
	async signIn() {
		return null;
	}
	async signOut() {}
	async getToken(): Promise<string> {
		throw new Error('Microsoft sign-in is not set up. Add your Entra ID app details to .env.');
	}
}

class EntraAuth implements AuthProvider {
	readonly mode = 'entra' as const;
	// Typed loosely so the app builds without MSAL types in local mode.
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	private pca: any = null;
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	private account: any = null;

	constructor(
		private clientId: string,
		private tenantId: string
	) {}

	private async client() {
		if (this.pca) return this.pca;
		const msal = await import('@azure/msal-browser');
		this.pca = new msal.PublicClientApplication({
			auth: {
				clientId: this.clientId,
				authority: `https://login.microsoftonline.com/${this.tenantId}`,
				// A blank page, so the sign-in popup does not load the whole app
				redirectUri: `${window.location.origin}/redirect.html`
			},
			cache: { cacheLocation: 'localStorage' }
		});
		await this.pca.initialize();
		return this.pca;
	}

	private toUser(): AuthUser | null {
		if (!this.account) return null;
		return { name: this.account.name ?? this.account.username, email: this.account.username };
	}

	async init() {
		const pca = await this.client();
		const result = await pca.handleRedirectPromise();
		this.account = result?.account ?? pca.getAllAccounts()[0] ?? null;
		return this.toUser();
	}

	async signIn() {
		const pca = await this.client();
		const result = await pca.loginPopup({ scopes: ['User.Read'] });
		this.account = result.account;
		return this.toUser();
	}

	async signOut() {
		const pca = await this.client();
		await pca.logoutPopup({ account: this.account });
		this.account = null;
	}

	async getToken(scopes: string[]) {
		const pca = await this.client();
		if (!this.account) await this.signIn();
		try {
			const r = await pca.acquireTokenSilent({ scopes, account: this.account });
			return r.accessToken as string;
		} catch {
			const r = await pca.acquireTokenPopup({ scopes, account: this.account });
			return r.accessToken as string;
		}
	}
}

const clientId = import.meta.env.VITE_ENTRA_CLIENT_ID;
const tenantId = import.meta.env.VITE_ENTRA_TENANT_ID;

export const auth: AuthProvider =
	clientId && tenantId && !isPackage ? new EntraAuth(clientId, tenantId) : new LocalAuth();
