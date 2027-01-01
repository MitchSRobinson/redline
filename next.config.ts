import type { NextConfig } from 'next';

export default {
	// the tools build side by side, each in a folder of its own
	distDir: process.env.REDLINE_DIST || '.next',
	// tools/check looks at the types, and Vercel builds whatever is pushed
	typescript: { ignoreBuildErrors: true },
	turbopack: {
		root: import.meta.dirname,
		// one copy of three: the simulation's vectors and the renderer's are the same class
		resolveAlias: {
			three: 'three/src/Three.WebGPU.js',
			'three/webgpu': 'three/src/Three.WebGPU.js',
			'three/tsl': 'three/src/Three.TSL.js',
		},
	},
	// for tools/deploy --build: a folder with nothing but what the server is known to need
	output: process.env.REDLINE_ALONE ? 'standalone' : undefined,
	poweredByHeader: false,
	// seconds. A page that is kept is made anew after a week, and whoever comes then still gets the old one. But not one that
	// is older than this: somebody on it may have been forgotten, and the page not have been told
	expireTime: 8 * 86_400,
	// Pages about one person are not for search engines. Those find them all the same, and so may read that they should not
	// list them: robots.txt must not keep them out
	headers: async () =>
		['/race/:path*', '/runners/:path*', '/:what(play|series)/:id/vs/:runner'].map(source => ({
			source,
			headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
		})),
	// where the game was before Next.js, as well
	redirects: async () => [{ source: '/index.html', destination: '/', permanent: true }],
	// the server answers /api/board/ itself, as it does all nonsense that can be read: to /api/%ff Next.js says 500
	skipTrailingSlashRedirect: true,
	devIndicators: false,
	// next would write into AGENTS.md
	agentRules: false,
	experimental: {
		agentUpgrade: false,
		// a build takes 3 s without it, and 5 s when it has one to fill
		turbopackFileSystemCacheForBuild: false,
		// several servers of the tools share one build, and each has shared runs of its own
		isrFlushToDisk: false,
	},
} satisfies NextConfig;
