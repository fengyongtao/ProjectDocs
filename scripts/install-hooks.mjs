import { cpSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const hooksDir = join('.git', 'hooks');
mkdirSync(hooksDir, { recursive: true });
cpSync(join('.githooks', 'pre-push'), join(hooksDir, 'pre-push'));
console.log('✔ pre-push hook installed to .git/hooks/pre-push');
