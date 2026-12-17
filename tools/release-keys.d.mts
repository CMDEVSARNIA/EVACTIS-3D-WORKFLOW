import type { Plugin } from 'vite';
export declare const RELEASE: boolean;
export declare const MARKER: string;
export declare function releaseKeys(): Plugin;
export declare const releaseKeysEsbuild: { name: string; setup(build: unknown): void };
export declare function trustedKeyIds(): { id: string; label: string; test: boolean }[];
export declare function writeMarker(dir: string): void;
