const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

const input = 'IconeApp.jpg'; // Renomeie a imagem para este nome e coloque na raiz do projeto
const sizes = [
  { dir: 'mipmap-mdpi', size: 48 },
  { dir: 'mipmap-hdpi', size: 72 },
  { dir: 'mipmap-xhdpi', size: 96 },
  { dir: 'mipmap-xxhdpi', size: 144 },
  { dir: 'mipmap-xxxhdpi', size: 192 },
];

const basePath = 'android/app/src/main/res';

(async () => {
  for (const { dir, size } of sizes) {
    const outDir = path.join(basePath, dir);
    if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
    await sharp(input)
      .resize(size, size)
      .toFile(path.join(outDir, 'ic_launcher.png'));
    console.log(`Gerado: ${dir}/ic_launcher.png`);
  }
})();
