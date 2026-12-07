import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = dirname(fileURLToPath(import.meta.url));
const saida = resolve(raiz, 'dist');
mkdirSync(saida, { recursive: true });

await build({
  entryPoints: [resolve(raiz, 'src/aplicacao.js')],
  outfile: resolve(saida, 'aplicacao.js'),
  bundle: true,
  format: 'esm',
  target: ['chrome95'],
  minify: true,
  sourcemap: false,
  legalComments: 'none',
});

for (const arq of ['index.html', 'kiosk.css', 'rosto-luna.css', 'luna-kiosk.webmanifest']) {
  copyFileSync(resolve(raiz, arq), resolve(saida, arq));
}

const dirImagensSaida = resolve(saida, 'imagens');
mkdirSync(dirImagensSaida, { recursive: true });
for (const img of ['cinema-hero.jpg', 'cinema-breaking-bad.jpg', 'cinema-lobo.jpg']) {
  copyFileSync(resolve(raiz, 'imagens', img), resolve(dirImagensSaida, img));
}

console.log(JSON.stringify({ build: 'luna-tablet', alvo: 'chrome95', destino: saida }));
