/* eslint-disable no-console */
/**
 * Gera os ícones da aba do navegador a partir da logo — npm run favicon
 *
 * A logo tem um único ponto de configuração: ARQUIVO_LOGO em web/src/components/LogoGCF.tsx.
 * Ao trocar pelo arquivo original (PNG transparente ou SVG), mude só aquela linha e rode este script.
 *
 * Usa o Chromium do Playwright (já instalado para os testes e2e) para decodificar a imagem (JPG, PNG ou SVG)
 * e reduzi-la em etapas (suavização de alta qualidade), sem recortar, recolorir nem distorcer:
 *  - web/public/favicon.ico        (16 e 32 px dentro do .ico; os navegadores pedem /favicon.ico por padrão)
 *  - web/public/marca/favicon-32.png
 * Também mostra a cor das bordas da imagem (referência para o selo da logo no tema escuro).
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const raiz = process.cwd();
const componente = fs.readFileSync(path.join(raiz, 'web', 'src', 'components', 'LogoGCF.tsx'), 'utf8');
const m = componente.match(/export const ARQUIVO_LOGO = '([^']+)'/);
if (!m) throw new Error("ARQUIVO_LOGO não encontrado em web/src/components/LogoGCF.tsx");
const arquivo = path.join(raiz, 'web', 'public', ...m[1].split('/').filter(Boolean));
const ext = path.extname(arquivo).toLowerCase();
const mime = ext === '.svg' ? 'image/svg+xml' : ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
const dataUrl = `data:${mime};base64,${fs.readFileSync(arquivo).toString('base64')}`;

const navegador = await chromium.launch();
try {
  const pagina = await navegador.newPage();
  const resultado = (await pagina.evaluate(`(async () => {
    const img = new Image();
    img.src = ${JSON.stringify(dataUrl)};
    await img.decode();
    const w = img.naturalWidth || 512, h = img.naturalHeight || 512;
    // Cor das bordas (média de cada canto 4x4 e do meio de cada lado)
    const base = document.createElement('canvas'); base.width = w; base.height = h;
    const b = base.getContext('2d'); b.drawImage(img, 0, 0, w, h);
    const media = (x, y) => { const d = b.getImageData(x, y, 4, 4).data; const s = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; } return '#' + s.map((v) => Math.round(v / 16).toString(16).padStart(2, '0')).join(''); };
    const bordas = { cantoSupEsq: media(0, 0), cantoSupDir: media(w - 4, 0), cantoInfEsq: media(0, h - 4), cantoInfDir: media(w - 4, h - 4), meioTopo: media(w / 2 - 2, 0), meioBase: media(w / 2 - 2, h - 4), meioEsq: media(0, h / 2 - 2), meioDir: media(w - 4, h / 2 - 2) };
    // Redução em etapas (metade por vez) até o tamanho final: menos serrilhado que reduzir de uma vez
    const reduzir = (alvo) => {
      let origem = base, lw = w, lh = h;
      while (lw / 2 >= alvo && lh / 2 >= alvo) {
        const c = document.createElement('canvas'); c.width = Math.round(lw / 2); c.height = Math.round(lh / 2);
        const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(origem, 0, 0, c.width, c.height);
        origem = c; lw = c.width; lh = c.height;
      }
      // Quadrado do tamanho final, imagem inteira centralizada (sem recorte nem distorção)
      const f = document.createElement('canvas'); f.width = alvo; f.height = alvo;
      const x = f.getContext('2d'); x.imageSmoothingQuality = 'high';
      const escala = Math.min(alvo / lw, alvo / lh), dw = lw * escala, dh = lh * escala;
      x.drawImage(origem, (alvo - dw) / 2, (alvo - dh) / 2, dw, dh);
      return f.toDataURL('image/png').split(',')[1];
    };
    return { w, h, bordas, png16: reduzir(16), png32: reduzir(32) };
  })()`)) as { w: number; h: number; bordas: Record<string, string>; png16: string; png32: string };

  const png16 = Buffer.from(resultado.png16, 'base64');
  const png32 = Buffer.from(resultado.png32, 'base64');

  // .ico com PNGs dentro (aceito por todos os navegadores atuais)
  const imagens = [{ tam: 16, dados: png16 }, { tam: 32, dados: png32 }];
  const cabecalho = Buffer.alloc(6 + 16 * imagens.length);
  cabecalho.writeUInt16LE(0, 0);
  cabecalho.writeUInt16LE(1, 2);
  cabecalho.writeUInt16LE(imagens.length, 4);
  let deslocamento = cabecalho.length;
  imagens.forEach((im, i) => {
    const o = 6 + 16 * i;
    cabecalho.writeUInt8(im.tam, o);
    cabecalho.writeUInt8(im.tam, o + 1);
    cabecalho.writeUInt8(0, o + 2);
    cabecalho.writeUInt8(0, o + 3);
    cabecalho.writeUInt16LE(1, o + 4);
    cabecalho.writeUInt16LE(32, o + 6);
    cabecalho.writeUInt32LE(im.dados.length, o + 8);
    cabecalho.writeUInt32LE(deslocamento, o + 12);
    deslocamento += im.dados.length;
  });
  fs.writeFileSync(path.join(raiz, 'web', 'public', 'favicon.ico'), Buffer.concat([cabecalho, ...imagens.map((im) => im.dados)]));
  fs.mkdirSync(path.join(raiz, 'web', 'public', 'marca'), { recursive: true });
  fs.writeFileSync(path.join(raiz, 'web', 'public', 'marca', 'favicon-32.png'), png32);

  console.log(`Logo: ${path.relative(raiz, arquivo)} (${resultado.w}x${resultado.h})`);
  console.log('Cor das bordas da imagem:', resultado.bordas);
  console.log('Gerados: web/public/favicon.ico (16 e 32 px) e web/public/marca/favicon-32.png');
} finally {
  await navegador.close();
}
