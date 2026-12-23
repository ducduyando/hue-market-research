import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(
  new URL('../node_modules/smp-noto-glyphs/fixtures/glyphs/0-255.pbf.gz', import.meta.url),
);
const targetDirectory = fileURLToPath(
  new URL('../public/fonts/Noto Sans Regular/', import.meta.url),
);
const target = fileURLToPath(
  new URL('../public/fonts/Noto Sans Regular/0-255.pbf', import.meta.url),
);

await mkdir(targetDirectory, { recursive: true });
await copyFile(source, target);
await writeFile(
  fileURLToPath(new URL('../public/fonts/NOTICE.txt', import.meta.url)),
  [
    'Glyph data: smp-noto-glyphs 2.0.0 (MIT), generated from bundled Noto Sans SDF glyphs.',
    'Underlying Noto Sans font data is licensed under SIL Open Font License 1.1.',
    'See https://github.com/digidem/styled-map-package/tree/main/packages/glyphs and https://openfontlicense.org/ for license and source details.',
    '',
  ].join('\n'),
  'utf8',
);
