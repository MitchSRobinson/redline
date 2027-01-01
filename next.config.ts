import type { NextConfig } from 'next';
import { PREVIEW } from './app/common.ts';
import { BOARDS_PAGE, boardPage } from './src/game/pages.ts';
import { boardList } from './src/game/places.ts';

/** A pattern for the boards there are: wire, or series/air. */
const BOARDS = boardList()
	.map(board => boardPage(board).slice(BOARDS_PAGE.length + 1))
	.join('|');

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
	// seconds. A page that is kept is made anew after half a day, and whoever comes then still gets the old one. But not one
	// that is older than this: somebody on it may have been forgotten, and the page not have been told. It costs no question,
	// as what it is made of is kept for longer: see kept.ts
	expireTime: 86_400,
	// Pages about one person are not for search engines. Those find them all the same, and so may read that they should not
	// list them: robots.txt must not keep them out
	headers: async () =>
		(PREVIEW ? ['/:path*'] : ['/race/:path*', '/runners/:path*', '/:what(play|series)/:id/vs/:runner']).map(source => ({
			source,
			headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
		})),
	rewrites: async () => ({
		beforeFiles: [
			// Next.js would keep a page for every board that somebody makes up, if only to say that there is none. It does not
			// tell WIRE from wire here, and so has to be told to: (?-i:
			{ source: `/boards/:not((?!(?-i:(?:some/|picture/)?(?:${BOARDS})/?)$).+)`, destination: '/not/here' },
			// and the page that says so would have nothing on it without a script, as it is for races: see race.tsx
			{
				source: `/:not((?!(?-i:(?:play/)?(?:${BOARDS})/vs/[0-9a-f]{16}/?)$)(?:[^/]+)/(?:[^/]+)/vs/.+)`,
				destination: '/not/here',
			},
			// the first page of a board is kept, and the others are made for every visit, as there is no end to them
			...['q', 'page'].map(key => ({
				source: `/boards/:on(${BOARDS})`,
				has: [{ type: 'query' as const, key }],
				destination: '/boards/some/:on',
			})),
		],
		afterFiles: [],
		fallback: [],
	}),
	// where the game was before Next.js, as well
	redirects: async () => [{ source: '/index.html', destination: '/', permanent: true }],
	// the server answers /api/board/ itself, as it does all nonsense that can be read: to /api/%ff Next.js says 500
	skipTrailingSlashRedirect: true,
	devIndicators: false,
	// next would write into AGENTS.md
	agentRules: false,
	experimental: {
		// app/global-not-found.tsx: the game and the public pages have no layout in common
		globalNotFound: true,
		agentUpgrade: false,
		// a build takes 3 s without it, and 5 s when it has one to fill
		turbopackFileSystemCacheForBuild: false,
		// several servers of the tools share one build, and each has shared runs of its own
		isrFlushToDisk: false,
	},
} satisfies NextConfig;
