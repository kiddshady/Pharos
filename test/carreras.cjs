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
let fecha = '2026-12-01';
let falla = false;
let forzadas = 0;

app.whenReady().then(async () => {
  require(path.join(ROOT, 'src', 'ipc.cjs')).register();
  const falso = (canal, fn) => { ipcMain.removeHandler(canal); ipcMain.handle(canal, async (_e, a) => { try { return { ok: true, data: await fn(a) }; } catch (err) { return { ok: false, error: err.message }; } }); };
  falso('af:buscar', async ({ patron, modo }) => {
    await sleep(patron === 'primera' ? 900 : 60);
    if (patron.includes('&')) return { datos: { modo, patron, total: 0, items: [] }, deCache: false, edad: 0 };
    if (modo === 'droga') return { datos: { modo, patron, total: 1, items: [{ tipo: 'indice', mde: 'droga', idD: '7', patron, nombre: 'IBUPROFENO' }] }, deCache: false, edad: 0 };
    return { datos: { modo, patron, total: 2, items: patron === 'primera' ? [item('vieja')] : [item('lenta'), item('rapida')] }, deCache: false, edad: 0 };
  });
  falso('af:productos', async ({ forzar }) => {
    if (forzar) forzadas++;
    return { datos: { total: 1, items: [item('ibu-uno')] }, deCache: false, edad: 0 };
  });
  falso('af:ficha', async ({ slug }) => {
    const n = slug.replace('.html', '');
    if (falla) throw new Error('sin red');
    await sleep(n === 'lenta' ? 1200 : 30);
    return { datos: { nombre: n.toUpperCase(), laboratorio: 'LAB', droga: null, accion: null, presentaciones: [{ descripcion: 'comp.x 30', precio: PRECIO[n], fecha, coberturas: [], condicion: null }] }, deCache: false, edad: 0 };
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
  /* ── Lo que la vista dice después de actualizar ─────────────────────────── */
  fecha = '2026-12-20'; PRECIO.rapida = 33333;
  await click('[data-view="carrito"]');
  await sleep(500);
  await click('[data-action="refrescar-carrito"]');
  await sleep(900);
  const fila = await texto('tr[data-item]');
  ok('Actualizar precios cambia también la fecha de vigencia', fila.includes('20/12') && fila.includes('33.333'), fila.replace(/\s+/g, ' '));

  await click('[data-view="buscar"]');
  await sleep(400);
  await buscar('nada & nadie');
  await sleep(500);
  ok('un & en la búsqueda se lee como &', (await texto('#resultados-buscar')).includes('nada & nadie'), await texto('#resultados-buscar'));

  await buscar('segunda');
  await sleep(600);
  falla = true;
  await click('[data-action="barrer"]');
  await sleep(900);
  ok('un precio que falló se puede volver a pedir', /Traer precios \(2\)/.test(await texto('[data-slot-barrido]')), await texto('[data-slot-barrido]'));
  falla = false;
  await click('[data-action="barrer"]');
  await sleep(2200);
  ok('y a la segunda llega', /precios traídos/.test(await texto('[data-slot-barrido]')), await texto('[data-slot-barrido]'));

  await js(`document.querySelector('#view [data-fav="lenta.html"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); 0`);
  await sleep(300);
  ok('Enter en la estrella no abre la ficha', await js(`!!document.getElementById('campo')`));

  await js(`document.querySelector('#seg-modo [data-value="droga"]').click(); 0`);
  await buscar('ibu');
  await sleep(500);
  await click('[data-expandir]');
  await sleep(500);
  await click('[data-action="recargar"]');
  await sleep(500);
  ok('Actualizar adentro de una droga se queda ahí y la vuelve a pedir', forzadas === 1 && await js(`!!document.querySelector('[data-action="volver"]')`), String(forzadas));

  await click('[data-view="ajustes"]');
  await sleep(500);
  await js(`(() => { const i = document.querySelector('#st-horas input'); i.value = '0'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(300);
  await click('[data-view="buscar"]');
  await sleep(400);
  await click('[data-view="ajustes"]');
  await sleep(500);
  ok('0 horas de vigencia sigue diciendo 0', (await js(`document.querySelector('#st-horas input').value`)) === '0' && (await texto('#kv-horas')) === '0');

  ok('sin errores en la consola', errores.length === 0, errores.join(' | '));
  salir(fail ? 1 : 0);
}).catch((e) => { console.log('ABORTADO', e); salir(3); });
