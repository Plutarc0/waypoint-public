// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
	namespace App {}

	/** Which build this window runs, set by vite.config.ts when Vite starts (B30) */
	const __WAYPOINT_VERSION__: import('$lib/version').Version;
	/** True in the colleague package built by scripts/package.ps1 (B33) */
	const __WAYPOINT_PACKAGE__: boolean;
	/** False when built with WAYPOINT_MERMAID=0: no Mermaid picture style, no Mermaid library in the build (B46) */
	const __WAYPOINT_MERMAID__: boolean;

	interface ImportMetaEnv {
		readonly VITE_ENTRA_CLIENT_ID?: string;
		readonly VITE_ENTRA_TENANT_ID?: string;
		readonly VITE_SHAREPOINT_SITE_ID?: string;
		readonly VITE_SHAREPOINT_LIST_ID?: string;
		readonly VITE_LIVE_MAP_BASE_URL?: string;
	}

	// File System Access API parts not yet in TypeScript's DOM types (Edge and Chrome support them).
	interface FileSystemHandlePermissionDescriptor {
		mode?: 'read' | 'readwrite';
	}
	interface FileSystemHandle {
		queryPermission(descriptor?: FileSystemHandlePermissionDescriptor): Promise<PermissionState>;
		requestPermission(descriptor?: FileSystemHandlePermissionDescriptor): Promise<PermissionState>;
	}
	interface FileSystemDirectoryHandle {
		values(): AsyncIterableIterator<FileSystemFileHandle | FileSystemDirectoryHandle>;
	}
	interface Window {
		showDirectoryPicker?(options?: {
			id?: string;
			mode?: 'read' | 'readwrite';
			startIn?: string;
		}): Promise<FileSystemDirectoryHandle>;
	}
}

export {};
