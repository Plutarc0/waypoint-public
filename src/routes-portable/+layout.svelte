<script lang="ts">
	// The portable build's routes (svelte.config.js): the same app as src/routes, without the page
	// options there, which the hash-addressed portable build does not take (it is client-only anyway)
	import Layout from '../routes/+layout.svelte';

	let { children } = $props();
</script>

<Layout>{@render children()}</Layout>
