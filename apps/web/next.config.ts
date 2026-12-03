import type { NextConfig } from 'next';

const config: NextConfig = {
  // @cop/shared ships TypeScript source; Next compiles it like app code.
  transpilePackages: ['@cop/shared'],
};

export default config;
