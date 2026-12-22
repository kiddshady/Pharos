/* Respuestas que llegan en otro orden que los pedidos. Sin red: el índice y las
   fichas las contesta este archivo, con la demora que cada caso necesita.
   Se corre con `npm run carreras`. */

const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'pharos-carreras-'));
process.env.PHAROS_DATA = DATA;
const { app, BrowserWindow, ipcMain } = require('electron');
app.setPath('userData', path.join(DATA, 'perfil'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let fail = 0;
const ok = (n, c, x = '') => { if (!c) fail++; console.log(`  ${c ? 'ok  ' : 'FALLA'} ${n}${c ? '' : ` ${x}`}`); };
const salir = (c) => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* el perfil sigue tomado */ } app.exit(c); };
setTimeout(() => { console.log('ABORTADO: timeout'); salir(3); }, 50000);

const item = (n) => ({ tipo: 'producto', slug: `${n}.html`, idL: '1', patron: n, nombre: n.toUpperCase(), laboratorio: 'LAB' });
/* Los dos van de favoritos: esa lista queda a la vista mientras carga una
   ficha, así que es el camino por el que se abren dos seguidas. */
fs.mkdirSync(path.join(DATA, 'favoritos'), { recursive: true });
for (const n of ['lenta', 'rapida']) {
  fs.writeFileSync(path.join(DATA, 'favoritos', `${n}.json`), JSON.stringify({ id: n, ...item(n), guardadoEn: 1 }));
}
const PRECIO = { lenta: 11111, rapida: 22222 };

app.whenReady().then(async () => {
  require(path.join(ROOT, 'src', 'ipc.cjs')).register();
  const falso = (canal, fn) => { ipcMain.removeHandler(canal); ipcMain.handle(canal, async (_e, a) => ({ ok: true, data: await fn(a) })); };
  falso('af:buscar', async ({ patron, modo }) => {
    await sleep(patron === 'primera' ? 900 : 60);
    return { datos: { modo, patron, total: 2, items: patron === 'primera' ? [item('vieja')] : [item('lenta'), item('rapida')] }, deCache: false, edad: 0 };
  });
  falso('af:ficha', async ({ slug }) => {
    const n = slug.replace('.html', '');
    await sleep(n === 'lenta' ? 1200 : 30);
    return { datos: { nombre: n.toUpperCase(), laboratorio: 'LAB', droga: null, accion: null, presentaciones: [{ descripcion: 'comp.x 30', precio: PRECIO[n], fecha: '2026-12-01', coberturas: [], condicion: null }] }, deCache: false, edad: 0 };
  });

  const win = new BrowserWindow({ x: -20000, y: -20000, width: 1200, height: 800, frame: false, show: false,
    webPreferences: { preload: path.join(ROOT, 'preload.cjs'), contextIsolation: true } });
  const errores = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level >= 3) errores.push(e.message); });
  await win.loadFile(path.join(ROOT, 'renderer', 'index.html'));
  win.showInactive();
  await sleep(1500);
  const js = (c) => win.webContents.executeJavaScript(c);
  const click = (s) => js(`(() => { const e = document.querySelector(${JSON.stringify(s)}); e?.click(); return !!e; })()`);
  const buscar = async (t) => { await js(`document.getElementById('campo').value = ${JSON.stringify(t)}; 0`); await click('[data-action="buscar"]'); };
  const texto = (s) => js(`document.querySelector(${JSON.stringify(s)})?.textContent || ''`);

  await buscar('primera');
  await sleep(100);
  await buscar('segunda');
  await sleep(400);
  await js(`document.getElementById('campo').value = 'estoy escribiendo'; 0`);
  await sleep(1000);
  const lista = await texto('#resultados-buscar');
  ok('una búsqueda vieja no pisa a la nueva', lista.includes('RAPIDA') && !lista.includes('VIEJA'), lista.replace(/\s+/g, ' ').slice(0, 200));
  ok('ni reescribe lo que se está tipeando', (await js(`document.getElementById('campo').value`)) === 'estoy escribiendo');

  await click('[data-view="favoritos"]');
  await sleep(500);
  await click('#view [data-open="lenta.html"]');
  await sleep(250);
  await click('[data-view="favoritos"]');
  await sleep(400);
  ok('la otra fila sigue a mano', await click('#view [data-open="rapida.html"]'));
  await sleep(1700);
  const ficha = await texto('#view');
  ok('queda la ficha que se abrió última', ficha.includes('22.222') && !ficha.includes('11.111'), ficha.replace(/\s+/g, ' ').slice(0, 300));
  await click('#ficha-presentaciones [data-carrito="0"]');
  await sleep(700);
  const carrito = JSON.parse(fs.existsSync(path.join(DATA, 'carrito.json')) ? fs.readFileSync(path.join(DATA, 'carrito.json'), 'utf8') : '{"items":[]}').items;
  ok('y al carrito va ese remedio con su precio', carrito.length === 1 && carrito[0].slug === 'rapida.html' && carrito[0].precio === 22222, JSON.stringify(carrito));
  ok('sin errores en la consola', errores.length === 0, errores.join(' | '));
  salir(fail ? 1 : 0);
}).catch((e) => { console.log('ABORTADO', e); salir(3); });
