import { defineConfig } from 'vite';

export default defineConfig({
	base: './',
	// one copy of three: the simulation's vectors and the renderer's are the same class
	resolve: { alias: [{ find: /^three$/, replacement: 'three/webgpu' }] },
	server: { host: '127.0.0.1', port: 8060, hmr: false },
	build: {
		outDir: 'build/web',
		emptyOutDir: true,
		target: 'esnext',
		assetsInlineLimit: 0,
		chunkSizeWarningLimit: 1200,
	},
});
