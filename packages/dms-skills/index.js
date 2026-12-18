/**
 * Where the skills are: `skillsDir` is this package's folder. Its README.md is the index, each skill is a
 * <name>.md beside it, and the worked examples the skills link to are under examples/.
 */
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const skillsDir = dirname(fileURLToPath(import.meta.url));

export default skillsDir;
