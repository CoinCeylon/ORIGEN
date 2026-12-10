import { loadConfig } from '../../config';
import { connectDb } from './client';
import { EncryptedFileKeyStore } from '../keystore/key-store';

const config = loadConfig();
const keyStore = await EncryptedFileKeyStore.open(config.KEYSTORE_FILE, config.KEYSTORE_PASSPHRASE);
const { close } = await connectDb(config.DATABASE_URL, keyStore);
await close();
console.log('migrations applied');
