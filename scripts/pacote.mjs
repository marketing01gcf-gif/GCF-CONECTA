// Gera o pacote de deploy (ZIP) com o build pronto — usado para upload na Hostinger.
// Uso: npm run pacote   →   pacote/gcf-conecta-<versão>-<data>.zip
//
// Conteúdo: dist/ (servidor + interface), prisma/ (schema e migrations — sem bancos .db),
// package.json, package-lock.json, ecosystem.config.cjs, .env.example e documentação.
// NÃO inclui node_modules (o servidor executa "npm install"), .env, bancos nem arquivos enviados.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const raiz = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(raiz, 'package.json'), 'utf8'));
const hoje = new Date().toISOString().slice(0, 10);
const destinoDir = path.join(raiz, 'pacote');
const destino = path.join(destinoDir, `gcf-conecta-${pkg.version}-${hoje}.zip`);

const incluir = ['dist', 'prisma/schema.prisma', 'prisma/migrations', 'package.json', 'package-lock.json', 'ecosystem.config.cjs', '.env.example', '.env.producao.exemplo', 'README.md', 'DECISOES.md', 'docs'];
const ignorar = (rel) => /\.(db|db-journal)$/i.test(rel) || rel.endsWith('.map');

if (!fs.existsSync(path.join(raiz, 'dist/server/index.js')) || !fs.existsSync(path.join(raiz, 'dist/web/index.html'))) {
  console.error('Build não encontrado. Rode "npm run build" antes (o script "npm run pacote" já faz isso).');
  process.exit(1);
}

function listar(rel) {
  const abs = path.join(raiz, rel);
  if (!fs.existsSync(abs)) return [];
  if (fs.statSync(abs).isFile()) return [rel];
  return fs.readdirSync(abs).flatMap((n) => listar(path.posix.join(rel, n)));
}

function dataDos(d) {
  const hora = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const dia = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { hora, dia };
}

const arquivos = incluir.flatMap(listar).filter((r) => !ignorar(r));

// Trava de segurança (8.10): o pacote nunca leva dados reais, segredos, bancos, arquivos enviados, prints nem backups.
// Se algum caminho bater aqui, o pacote NÃO é gerado.
const PROIBIDOS = [
  [/(^|\/)amostras-das(\/|$)/i, 'pasta amostras-das (guias reais)'],
  // Só os modelos sem segredo passam: .env.example e .env.producao.exemplo
  [/(^|\/)\.env(?!\.example$|\.producao\.exemplo$)(\.[^/]*)?$/i, 'arquivo .env (segredos)'],
  [/\.(db|sqlite|sqlite3)(-journal|-wal|-shm)?$/i, 'banco de dados'],
  [/\.antes-restauracao-/i, 'banco/pasta guardado por uma restauração'],
  [/(^|\/)storage[^/]*\//i, 'pasta de arquivos enviados (storage)'],
  [/(^|\/)backups?[^/]*\//i, 'pasta de backups'],
  [/(^|\/)(e2e|prints|resultados|test-results|playwright-report)\//i, 'prints/resultados de testes'],
  [/(^|\/)node_modules\//i, 'node_modules'],
  [/\.pdf$/i, 'PDF (o pacote não leva documentos)'],
];
const barrados = arquivos.flatMap((rel) => PROIBIDOS.filter(([re]) => re.test(rel)).map(([, motivo]) => `${rel} — ${motivo}`));
if (barrados.length) {
  console.error(`Pacote NÃO gerado: ${barrados.length} arquivo(s) que não podem ir para o servidor:\n - ${barrados.join('\n - ')}`);
  process.exit(1);
}

const partes = [];
const central = [];
let deslocamento = 0;

for (const rel of arquivos) {
  const conteudo = fs.readFileSync(path.join(raiz, rel));
  const comprimido = zlib.deflateRawSync(conteudo, { level: 9 });
  const crc = zlib.crc32(conteudo);
  const nome = Buffer.from(rel.split(path.sep).join('/'), 'utf8');
  const { hora, dia } = dataDos(fs.statSync(path.join(raiz, rel)).mtime);

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4); // versão necessária
  local.writeUInt16LE(0x0800, 6); // nomes em UTF-8
  local.writeUInt16LE(8, 8); // deflate
  local.writeUInt16LE(hora, 10);
  local.writeUInt16LE(dia, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(comprimido.length, 18);
  local.writeUInt32LE(conteudo.length, 22);
  local.writeUInt16LE(nome.length, 26);
  local.writeUInt16LE(0, 28);
  partes.push(local, nome, comprimido);

  const cab = Buffer.alloc(46);
  cab.writeUInt32LE(0x02014b50, 0);
  cab.writeUInt16LE(0x0314, 4); // feito por: Unix, v2.0
  cab.writeUInt16LE(20, 6);
  cab.writeUInt16LE(0x0800, 8);
  cab.writeUInt16LE(8, 10);
  cab.writeUInt16LE(hora, 12);
  cab.writeUInt16LE(dia, 14);
  cab.writeUInt32LE(crc, 16);
  cab.writeUInt32LE(comprimido.length, 20);
  cab.writeUInt32LE(conteudo.length, 24);
  cab.writeUInt16LE(nome.length, 28);
  cab.writeUInt32LE((0o100644 << 16) >>> 0, 38); // permissões rw-r--r--
  cab.writeUInt32LE(deslocamento, 42);
  central.push(cab, nome);

  deslocamento += local.length + nome.length + comprimido.length;
}

const tamanhoCentral = central.reduce((s, b) => s + b.length, 0);
const fim = Buffer.alloc(22);
fim.writeUInt32LE(0x06054b50, 0);
fim.writeUInt16LE(arquivos.length, 8);
fim.writeUInt16LE(arquivos.length, 10);
fim.writeUInt32LE(tamanhoCentral, 12);
fim.writeUInt32LE(deslocamento, 16);

fs.mkdirSync(destinoDir, { recursive: true });
fs.writeFileSync(destino, Buffer.concat([...partes, ...central, fim]));
console.log(`Pacote gerado: ${path.relative(raiz, destino)} (${arquivos.length} arquivos, ${(fs.statSync(destino).size / 1024).toFixed(0)} KB)`);
console.log('Conferido: sem amostras-das, .env, bancos, storage, backups, prints, node_modules nem PDFs.');
