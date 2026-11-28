import { constants } from 'node:fs';
import { copyFile, mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

export async function mergeSsrAssets(serverDirectory: string, clientDirectory: string) {
  async function merge(relative: string): Promise<void> {
    const source = path.join(serverDirectory, relative);
    const destination = path.join(clientDirectory, relative);
    for (const entry of await readdir(source, { withFileTypes: true })) {
      const name = path.join(relative, entry.name);
      if (entry.isDirectory()) {
        await merge(name);
      } else if (
        entry.isFile() &&
        !/\.(?:[cm]?js|map|css)$/i.test(entry.name) &&
        !/^(?:ssr-)?manifest\.json$/i.test(entry.name)
      ) {
        await mkdir(destination, { recursive: true });
        const target = path.join(clientDirectory, name);
        try {
          await copyFile(path.join(serverDirectory, name), target, constants.COPYFILE_EXCL);
        } catch (error) {
          if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
            throw error;
          }
          const [existing, incoming] = await Promise.all([
            readFile(target),
            readFile(path.join(serverDirectory, name)),
          ]);
          if (!existing.equals(incoming)) {
            throw new Error(`Conflicting SSR and client asset contents: ${name}`);
          }
        }
      }
    }
  }
  // An SSR build without emitted assets may not have an assets directory.
  try {
    await readdir(path.join(serverDirectory, 'assets'));
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return;
    }
    throw error;
  }
  await merge('assets');
}
