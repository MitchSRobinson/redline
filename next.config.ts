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
	poweredByHeader: false,
	// the server answers /api/board/ itself, as it does all nonsense
	skipTrailingSlashRedirect: true,
	devIndicators: false,
	// next would write into AGENTS.md
	agentRules: false,
	experimental: {
		agentUpgrade: false,
		// a build takes 3 s without it, and 5 s when it has one to fill
		turbopackFileSystemCacheForBuild: false,
	},
} satisfies NextConfig;
