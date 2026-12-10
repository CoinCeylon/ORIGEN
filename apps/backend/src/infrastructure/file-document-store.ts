import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { DocumentStorePort } from '../application/ports';

/** Certificate files on local disk (design §3: ./storage). */
export class FileDocumentStore implements DocumentStorePort {
  constructor(private readonly dir: string) {}

  private file(id: string) {
    if (!/^[A-Za-z0-9-]+$/.test(id)) throw new Error('invalid document id');
    return path.join(this.dir, `${id}.pdf`);
  }

  async save(id: string, bytes: Uint8Array) {
    await mkdir(this.dir, { recursive: true });
    const file = this.file(id);
    await writeFile(file, bytes);
    return file;
  }

  async read(id: string) {
    try {
      return new Uint8Array(await readFile(this.file(id)));
    } catch {
      return null;
    }
  }
}
