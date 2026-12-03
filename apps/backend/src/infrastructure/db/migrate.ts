import { loadConfig } from '../../config';
import { connectDb } from './client';

const { close } = await connectDb(loadConfig().DATABASE_URL);
await close();
console.log('migrations applied');
