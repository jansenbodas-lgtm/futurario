// Gera o PDF A4 de uma proposta e as imagens de cada página para conferência.
// Uso: node render.js <proposta.html> <saida.pdf>
// No HTML, use os marcadores {{CSS}}, {{IMG}} (pasta public/img do site) e {{FOTO}} (foto da Carla).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async () => {
  const [, , htmlIn, pdfOut] = process.argv;
  if (!htmlIn || !pdfOut) { console.error('Uso: node render.js <proposta.html> <saida.pdf>'); process.exit(1); }
  const skill = path.resolve(__dirname, '..');
  const repo = path.resolve(skill, '../../..');
  const html = fs.readFileSync(htmlIn, 'utf8')
    .replaceAll('{{CSS}}', 'file://' + path.join(skill, 'assets/estilo.css'))
    .replaceAll('{{IMG}}', 'file://' + path.join(repo, 'public/img'))
    .replaceAll('{{FOTO}}', 'file://' + path.join(skill, 'assets/carla.jpg'));
  const outDir = path.dirname(path.resolve(pdfOut));
  fs.mkdirSync(outDir, { recursive: true });
  const tmp = path.join(outDir, '.render-' + path.basename(htmlIn));
  fs.writeFileSync(tmp, html);
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.goto('file://' + tmp, { waitUntil: 'networkidle' });
  await p.pdf({ path: pdfOut, format: 'A4', printBackground: true, margin: { top: 0, bottom: 0, left: 0, right: 0 } });
  await p.setViewportSize({ width: 794, height: 1123 });
  const pgs = await p.$$('.pg');
  for (let i = 0; i < pgs.length; i++) await pgs[i].screenshot({ path: path.join(outDir, `p${i + 1}.png`) });
  const ov = await p.$$eval('.pg', (ps) => ps.map((e) => e.scrollHeight > e.clientHeight + 1));
  console.log('páginas:', pgs.length, '· estourou (true = conteúdo cortado):', JSON.stringify(ov));
  console.log('imagens para conferir:', pgs.map((_, i) => path.join(outDir, `p${i + 1}.png`)).join(' '));
  fs.unlinkSync(tmp);
  await b.close();
})();
