// Regenerates room-fixture.json: npx vitest run --config android/e2e/vitest.config.mts
const root = new URL('../..', import.meta.url).pathname;

const config = {
  root,
  resolve: { alias: { '@': `${root}src`, 'server-only': `${root}tests/stubs/server-only.ts` } },
  test: { include: ['android/e2e/*.gen.test.ts'], environment: 'node' },
};

export default config;
