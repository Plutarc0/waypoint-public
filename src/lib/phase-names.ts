/**
 * Default phase names follow position (B67, D68): a phase still called "Phase N" (exactly that
 * pattern) is renamed after its place, left to right; a name the user typed never changes.
 * Pure: names in place order in, names in the same order out.
 */
export const isDefaultPhaseName = (name: string) => /^Phase \d+$/.test(name);

export function renumberPhaseNames(names: string[]): string[] {
	return names.map((n, i) => (isDefaultPhaseName(n) ? `Phase ${i + 1}` : n));
}
