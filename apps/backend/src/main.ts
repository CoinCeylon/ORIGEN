import { loadConfig } from './config';
import { buildPorts } from './infrastructure/container';
import { buildServer } from './api/server';

const config = loadConfig();
const app = await buildServer(config, buildPorts(config));
await app.listen({ port: config.PORT, host: '0.0.0.0' });
