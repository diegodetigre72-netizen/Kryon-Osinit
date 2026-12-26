const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
const TAVILY_API_KEY = process.env.TAVILY_API_KEY;

const USOS = {
  seguridad: {
    nombre: 'Seguridad privada',
    checklist: ['Certificado de antecedentes penales aportado por la persona', 'Constancia de CUIL', 'Curso o credencial habilitante', 'Aptitud psicofísica', 'Domicilio declarado por la persona', 'Referencias laborales verificables']
  },
  rrhh: {
    nombre: 'Selección RRHH',
    checklist: ['Identidad confirmada por la persona', 'CV y referencias', 'Constancia de CUIL', 'Documentación requerida por el puesto', 'Consentimiento para verificar datos declarados']
  },
  proveedor: {
    nombre: 'Proveedor',
    checklist: ['CUIT y constancia de inscripción', 'Actividad declarada coherente', 'Domicilio comercial verificable', 'Correo y teléfono comercial', 'Referencias comerciales', 'Datos bancarios a nombre de la empresa']
  },
  cliente: {
    nombre: 'Cliente a crédito',
    checklist: ['Identidad o CUIT confirmado', 'Actividad e ingresos declarados', 'Referencias comerciales', 'Condiciones de crédito aceptadas', 'Consentimiento para evaluación comercial']
  },
  empresa: {
    nombre: 'Empresa o socio',
    checklist: ['Razón social y CUIT', 'Socios y autoridades publicados', 'Actividad y domicilio comercial', 'Web y correo corporativo', 'Referencias y trayectoria pública']
  }
};

function dominio(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'fuente web'; }
}
function norm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}
function clasificar(r) {
  const texto = norm(`${r.titulo} ${r.descripcion} ${r.url}`);
  const host = dominio(r.url);
  if (/(condenado|condena|procesado|imputado|acusado|detenido|estafa|fraude|robo|hurto|denuncia penal|causa penal|prision preventiva)/.test(texto)) return 'Señales adversas públicas';
  if (/boletinoficial|pjn\.gov|justicia|edictos/.test(host) || /(boletin oficial|edicto|concurso preventivo|quiebra|sucesion|remate judicial|expediente judicial)/.test(texto)) return 'Judicial y edictos';
  if (/(instagram|facebook|linkedin|x\.com|twitter|tiktok|youtube|threads)/.test(host)) return 'Redes sociales';
  if (/(infobae|clarin|lanacion|pagina12|ambito|cronica|tn\.com|diario|noticia|prensa)/.test(`${host} ${texto}`)) return 'Noticias';
  if (/(contacto|whatsapp|ventas|sede|sucursal|atencion comercial)/.test(texto) && /(empresa|comercial|servicio|srl|cooperativa|negocio|local)/.test(texto)) return 'Contacto comercial público';
  if (/(empresa|compania|trabajo|cargo|director|gerente|socio|cooperativa|indeed|zonajobs|bumeran)/.test(texto)) return 'Trabajo y empresas';
  if (/(perfil|biografia|quien es|curriculum|cv)/.test(texto)) return 'Identidad';
  return 'Otros resultados';
}
function puntuar(r, nombre, extra) {
  const titulo = norm(r.titulo);
  const texto = norm(`${r.titulo} ${r.descripcion} ${r.url}`);
  const nombreN = norm(nombre);
  const extraN = norm(extra);
  const motivos = [];
  let score = 0;
  if (titulo.includes(nombreN)) { score += 40; motivos.push('Nombre exacto en el título'); }
  else if (texto.includes(nombreN)) { score += 30; motivos.push('Nombre exacto en el contenido'); }
  else if (nombreN.split(/\s+/).every(p => p.length < 3 || texto.includes(p))) { score += 15; motivos.push('Coinciden las partes del nombre'); }
  else motivos.push('Nombre no confirmado en el fragmento');
  if (extraN && texto.includes(extraN)) { score += 30; motivos.push('Coincide el dato extra'); }
  else if (extraN && extraN.split(/\s+/).some(p => p.length > 3 && texto.includes(p))) { score += 12; motivos.push('Coincide parte del dato extra'); }
  if (/(argentina|buenos aires|caba|capital federal)/.test(texto)) { score += 10; motivos.push('Contexto argentino'); }
  if (/(linkedin|instagram|facebook|youtube)/.test(dominio(r.url))) { score += 5; motivos.push('Perfil social público'); }
  if (typeof r.puntaje === 'number') score += Math.round(r.puntaje * 10);
  score = Math.min(100, score);
  const etiqueta = score >= 70 ? 'Coincidencia alta' : score >= 45 ? 'Coincidencia media' : 'Revisar homónimo';
  const estado = score >= 70 ? 'Probable' : score >= 45 ? 'A revisar' : 'Posible homónimo';
  return { score, etiqueta, estado, motivos };
}
function riesgoPublico(r) {
  const texto = norm(`${r.titulo} ${r.descripcion}`);
  const motivos = [];
  if (/(condenado|condena firme|estafa|fraude|robo|hurto|prision preventiva|detenido)/.test(texto)) motivos.push('Mención pública adversa fuerte');
  if (/(procesado|imputado|acusado|denuncia penal|causa penal|investigado)/.test(texto)) motivos.push('Mención judicial o penal a verificar');
  if (/(concurso preventivo|quiebra|remate judicial|ejecucion|deuda|cheque rechazado)/.test(texto)) motivos.push('Señal comercial o judicial');
  const nivel = motivos.some(m => m.includes('fuerte')) ? 'alto' : motivos.length ? 'medio' : 'bajo';
  return { nivel, motivos };
}
function esComercial(r) {
  const texto = norm(`${r.titulo} ${r.descripcion} ${r.url}`);
  const host = dominio(r.url);
  if (/(linkedin|facebook|instagram|tiktok|youtube)/.test(host)) return false;
  return /(empresa|comercial|ventas|contacto|sede|sucursal|servicio|atencion|cooperativa|negocio|local|srl)/.test(texto);
}
function extraerDatosPublicados(resultados) {
  const datos = [];
  const vistos = new Set();
  const agregar = (tipo, valor, r) => {
    const limpio = String(valor || '').trim().replace(/\s+/g, ' ');
    const clave = `${tipo}:${norm(limpio)}`;
    if (!limpio || vistos.has(clave)) return;
    vistos.add(clave);
    datos.push({ tipo, valor: limpio, fuente: r.fuente, url: r.url, coincidencia: r.coincidencia });
  };
  for (const r of resultados) {
    const texto = `${r.titulo} ${r.descripcion}`;
    (texto.match(/\b3[034][-\s]?\d{8}[-\s]?\d\b/g) || []).forEach(v => agregar('CUIT de empresa publicado', v, r));
    if (!esComercial(r)) continue;
    (texto.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [])
      .filter(e => !/(example|no-?reply|sentry|wixpress)/i.test(e))
      .forEach(v => agregar('Correo comercial publicado', v.toLowerCase(), r));
    (texto.match(/(?:\+54\s?9?\s?(?:11|2\d{2,3}|3\d{2,3})[\s.-]?\d{4}[\s.-]?\d{4}|0800[\s.-]?\d{3}[\s.-]?\d{4}|\(?011\)?[\s.-]?\d{4}[\s.-]?\d{4}|11[\s.-]\d{4}[\s.-]\d{4})/g) || [])
      .forEach(v => agregar('Teléfono comercial publicado', v, r));
  }
  return datos.sort((a, b) => b.coincidencia - a.coincidencia).slice(0, 30);
}
function extraerUbicaciones(resultados, extra) {
  const lugares = ['Capital Federal','CABA','Buenos Aires','Tigre','San Isidro','Vicente López','San Fernando','Pilar','Escobar','San Martín','Tres de Febrero','Morón','La Matanza','Quilmes','Lanús','Avellaneda','Lomas de Zamora','La Plata','Mar del Plata','Córdoba','Rosario','Mendoza','Santa Fe','Tucumán','Salta','Entre Ríos','Neuquén','Río Negro','Chubut','Misiones'];
  if (extra && !lugares.some(l => norm(l) === norm(extra))) lugares.unshift(extra);
  const conteo = new Map();
  for (const r of resultados) {
    const texto = norm(`${r.titulo} ${r.descripcion}`);
    for (const lugar of lugares) if (texto.includes(norm(lugar))) conteo.set(lugar, (conteo.get(lugar) || 0) + 1);
  }
  return [...conteo.entries()].map(([lugar, menciones]) => ({ lugar, menciones })).sort((a,b) => b.menciones - a.menciones).slice(0,10);
}
function construirDecision(resultados, uso) {
  const alta = resultados.filter(r => r.coincidencia >= 70);
  const adversasAltas = resultados.filter(r => r.riesgo.nivel === 'alto' && r.coincidencia >= 70);
  const adversasMedias = resultados.filter(r => r.riesgo.nivel !== 'bajo' && r.coincidencia >= 45);
  const judiciales = resultados.filter(r => r.categoria === 'Judicial y edictos' && r.coincidencia >= 45);
  let nivel = 'verde';
  let titulo = 'Sin señal adversa pública en esta búsqueda';
  const razones = [];
  if (adversasAltas.length) {
    nivel = 'rojo'; titulo = 'Riesgo público alto a revisar';
    razones.push(`${adversasAltas.length} mención/es adversa/s con coincidencia alta.`);
  } else if (adversasMedias.length || judiciales.length) {
    nivel = 'amarillo'; titulo = 'Observar antes de decidir';
    if (adversasMedias.length) razones.push(`${adversasMedias.length} mención/es adversa/s o judiciales con coincidencia media o alta.`);
    if (judiciales.length) razones.push(`${judiciales.length} resultado/s judicial/es o edictos para verificar identidad y rol.`);
  } else if (!alta.length) {
    nivel = 'gris'; titulo = 'Falta evidencia de identidad';
    razones.push('Ningún resultado alcanzó coincidencia alta. Puede ser homónimo o falta de presencia pública.');
  }
  razones.push(`${alta.length} resultado/s con coincidencia alta sobre ${resultados.length} totales.`);
  razones.push('Esto no reemplaza certificado de antecedentes ni documentación aportada por la persona.');
  return { nivel, titulo, uso: USOS[uso].nombre, razones, proximosPasos: USOS[uso].checklist.slice(0,3) };
}
function construirGrafo(nombre, resultados, datos, ubicaciones) {
  const nodos = [{ id:'centro', tipo:'Consulta', valor:nombre }];
  const enlaces = [];
  const agregar = (tipo, valor, relacion) => {
    const id = `${tipo}:${norm(valor)}`;
    if (!nodos.some(n => n.id === id)) nodos.push({ id, tipo, valor });
    enlaces.push({ desde:nombre, hacia:valor, relacion });
  };
  [...new Set(resultados.map(r => r.categoria))].forEach(c => agregar('Módulo', c, 'aparece en'));
  [...new Set(resultados.filter(r => r.coincidencia >= 45).map(r => r.fuente))].slice(0,10).forEach(f => agregar('Fuente', f, 'mencionado por'));
  datos.slice(0,10).forEach(d => agregar(d.tipo, d.valor, 'dato comercial publicado'));
  ubicaciones.slice(0,6).forEach(u => agregar('Ubicación mencionada', u.lugar, 'contexto público'));
  return { nodos: nodos.slice(0,28), enlaces: enlaces.slice(0,36) };
}
async function buscarTavily(query, includeImages = false) {
  const res = await fetch('https://api.tavily.com/search', {
    method:'POST',
    headers:{ 'Content-Type':'application/json', 'Authorization':`Bearer ${TAVILY_API_KEY}` },
    body:JSON.stringify({ query, search_depth:'basic', max_results:8, include_answer:false, include_raw_content:false, include_images:includeImages, include_image_descriptions:includeImages })
  });
  if (!res.ok) throw new Error(`Tavily respondió ${res.status}: ${(await res.text()).slice(0,180)}`);
  const data = await res.json();
  return { results:data.results || [], images:data.images || [] };
}

app.get('/consola', (req,res) => res.sendFile(path.join(__dirname,'public','index.html')));
app.get('/', (req,res) => res.json({ ok:true, servicio:'KRYON OSINT MOTOR', version:'3 decision y evidencia', proveedor:'Tavily', apiConfigurada:Boolean(TAVILY_API_KEY), consola:'/consola', uso:'/buscar?nombre=Nombre%20Apellido&extra=Ciudad&uso=seguridad' }));
app.get('/buscar', async (req,res) => {
  const nombre = String(req.query.nombre || '').trim();
  const extra = String(req.query.extra || '').trim();
  const uso = USOS[req.query.uso] ? req.query.uso : 'rrhh';
  if (!nombre) return res.status(400).json({ error:'Falta el parámetro nombre.' });
  if (!TAVILY_API_KEY) return res.status(500).json({ error:'Falta configurar TAVILY_API_KEY en Render.' });
  const base = extra ? `"${nombre}" ${extra} Argentina` : `"${nombre}" Argentina`;
  const consultas = [
    { q:base, images:true },
    { q:`${base} LinkedIn OR Instagram OR Facebook OR YouTube OR TikTok`, images:true },
    { q:`${base} empresa OR cargo OR trabajo OR gerente OR director OR socio OR cooperativa`, images:false },
    { q:`${base} "Boletín Oficial" OR edicto OR judicial OR concurso OR quiebra OR sucesión OR remate`, images:false },
    { q:`${base} empresa contacto OR sede OR sucursal OR "WhatsApp comercial" OR ventas`, images:false },
    { q:`${base} condenado OR procesado OR imputado OR estafa OR fraude OR denuncia OR noticia`, images:false }
  ];
  try {
    const tandas = await Promise.all(consultas.map(c => buscarTavily(c.q,c.images).catch(() => ({results:[],images:[]}))));
    const vistos = new Set();
    const resultados = [];
    const fechaConsulta = new Date().toISOString();
    for (const item of tandas.flatMap(t => t.results)) {
      if (!item.url || vistos.has(item.url)) continue;
      vistos.add(item.url);
      const r = { titulo:item.title || 'Sin título', url:item.url, descripcion:item.content || '', fuente:dominio(item.url), puntaje:item.score || null, fechaPublicacion:item.published_date || null, fechaConsulta };
      const p = puntuar(r,nombre,extra);
      r.coincidencia = p.score; r.etiqueta = p.etiqueta; r.estado = p.estado; r.motivos = p.motivos;
      r.categoria = clasificar(r); r.riesgo = riesgoPublico(r);
      resultados.push(r);
    }
    resultados.sort((a,b) => (b.riesgo.nivel==='alto') - (a.riesgo.nivel==='alto') || b.coincidencia - a.coincidencia);
    const imagenesVistas = new Set(); const imagenes = [];
    for (const img of tandas.flatMap(t => t.images)) {
      const url = typeof img === 'string' ? img : img.url;
      if (!url || !/^https?:\/\//.test(url) || imagenesVistas.has(url)) continue;
      imagenesVistas.add(url);
      imagenes.push({ url, descripcion:typeof img === 'string' ? '' : (img.description || ''), fuente:dominio(url) });
      if (imagenes.length >= 24) break;
    }
    const grupos = {};
    for (const r of resultados) { if (!grupos[r.categoria]) grupos[r.categoria] = []; grupos[r.categoria].push(r); }
    const datosPublicados = extraerDatosPublicados(resultados);
    const ubicaciones = extraerUbicaciones(resultados,extra);
    const evidencia = resultados.slice(0,14).map((r,i) => ({ id:i+1, categoria:r.categoria, titulo:r.titulo, fragmento:String(r.descripcion||'').slice(0,420), fuente:r.fuente, url:r.url, confianza:r.coincidencia, estado:r.estado, motivos:r.motivos, riesgo:r.riesgo, fechaConsulta:r.fechaConsulta, fechaPublicacion:r.fechaPublicacion }));
    const resumen = {
      alta:resultados.filter(r => r.coincidencia >= 70).length,
      media:resultados.filter(r => r.coincidencia >= 45 && r.coincidencia < 70).length,
      revisar:resultados.filter(r => r.coincidencia < 45).length,
      adversas:resultados.filter(r => r.riesgo.nivel !== 'bajo').length,
      judiciales:resultados.filter(r => r.categoria === 'Judicial y edictos').length,
      ubicaciones, datosPublicados
    };
    const alertas = [
      { tipo:'Noticia adversa', termino:`"${nombre}" condenado OR procesado OR imputado OR estafa OR fraude` },
      { tipo:'Judicial y edictos', termino:`"${nombre}" edicto OR concurso OR quiebra OR "Boletín Oficial"` },
      { tipo:'Empresa y cargos', termino:`"${nombre}" socio OR director OR gerente OR empresa` },
      { tipo:'Presencia pública', termino:base }
    ];
    res.json({ ok:true, version:'3 decision y evidencia', consulta:{ nombre, extra, uso, usoNombre:USOS[uso].nombre, fechaConsulta }, total:resultados.length, decision:construirDecision(resultados,uso), checklist:USOS[uso].checklist.map(item => ({ item, estado:'pendiente' })), evidencia, grafo:construirGrafo(nombre,resultados,datosPublicados,ubicaciones), alertas, imagenes, resumen, grupos, resultados });
  } catch (error) { res.status(500).json({ error:error.message }); }
});
app.listen(PORT, () => console.log(`KRYON OSINT MOTOR v3 escuchando en puerto ${PORT}`));
