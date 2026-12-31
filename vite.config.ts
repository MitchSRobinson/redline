import type { IncomingMessage, ServerResponse } from 'node:http';
import { type Plugin, defineConfig } from 'vite';
import { MemoryStore } from './server/memory.ts';

type Next = (error?: unknown) => void;

/**
 * The boards while developing: the real server, with a memory that starts empty each time. Vite loads it, so that it
 * always judges by the levels as they are now.
 */
function boards(): Plugin {
	const store = new MemoryStore({ patient: true });
	const serve =
		(load: (file: string) => Promise<Record<string, any>>) =>
		async (request: IncomingMessage, response: ServerResponse, next: Next) => {
			if (!request.url?.startsWith('/api/')) return next();
			try {
				const { server } = await load('/server/handler.ts');
				const { listener } = await load('/server/node.ts');
				await listener(server(store))(request, response);
			} catch (e) {
				next(e);
			}
		};
	return {
		name: 'boards',
		configureServer: vite => void vite.middlewares.use(serve(file => vite.ssrLoadModule(file))),
		configurePreviewServer: vite => void vite.middlewares.use(serve(file => import(import.meta.dirname + file))),
	};
}

export default defineConfig({
	base: './',
	plugins: [boards()],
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
