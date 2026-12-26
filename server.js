const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

const PORT = process.env.PORT || 3000;
const TAVILY_API_KEY = process.env.TAVILY_API_KEY;

function dominio(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'fuente web'; }
}

function clasificar(r) {
  const texto = `${r.titulo} ${r.descripcion} ${r.url}`.toLowerCase();
  const host = dominio(r.url);
  if (/(instagram|facebook|linkedin|x\.com|twitter|tiktok|youtube|threads)/.test(host)) return 'Redes sociales';
  if (/(empresa|compañia|compania|trabajo|cargo|director|gerente|socio|linkedin|indeed|zonajobs|bumeran)/.test(texto)) return 'Trabajo y empresas';
  if (/(noticia|diario|prensa|infobae|clarin|lanacion|pagina12|ambito|cronica|tn\.com)/.test(texto)) return 'Noticias';
  if (/(foto|imagen|galeria|galería|video|youtube|vimeo)/.test(texto)) return 'Fuentes visuales';
  if (/(perfil|biografia|biografía|quien es|quién es|curriculum|cv)/.test(texto)) return 'Identidad';
  return 'Otros resultados';
}

async function buscarTavily(query) {
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${TAVILY_API_KEY}`
    },
    body: JSON.stringify({
      query,
      search_depth: 'basic',
      max_results: 10,
      include_answer: false,
      include_raw_content: false
    })
  });

  if (!res.ok) {
    const detalle = await res.text();
    throw new Error(`Tavily respondió ${res.status}: ${detalle.slice(0, 180)}`);
  }

  const data = await res.json();
  return data.results || [];
}

app.get('/consola', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/', (req, res) => {
  res.json({
    ok: true,
    servicio: 'KRYON OSINT MOTOR',
    proveedor: 'Tavily',
    apiConfigurada: Boolean(TAVILY_API_KEY),
    consola: '/consola',
    uso: '/buscar?nombre=Nombre%20Apellido&extra=Ciudad'
  });
});

app.get('/buscar', async (req, res) => {
  const nombre = String(req.query.nombre || '').trim();
  const extra = String(req.query.extra || '').trim();
  if (!nombre) return res.status(400).json({ error: 'Falta el parámetro nombre.' });
  if (!TAVILY_API_KEY) return res.status(500).json({ error: 'Falta configurar TAVILY_API_KEY en Render.' });

  const base = extra ? `"${nombre}" ${extra}` : `"${nombre}"`;
  const consultas = [
    base,
    `${base} perfil OR biografia OR empresa OR trabajo`,
    `${base} instagram OR facebook OR linkedin OR youtube`,
    `${base} noticia OR diario OR prensa`
  ];

  try {
    const tandas = await Promise.all(consultas.map(q => buscarTavily(q).catch(() => [])));
    const vistos = new Set();
    const resultados = [];

    for (const item of tandas.flat()) {
      if (!item.url || vistos.has(item.url)) continue;
      vistos.add(item.url);
      const r = {
        titulo: item.title || 'Sin título',
        url: item.url,
        descripcion: item.content || '',
        fuente: dominio(item.url),
        puntaje: item.score || null
      };
      r.categoria = clasificar(r);
      resultados.push(r);
    }

    const grupos = {};
    for (const r of resultados) {
      if (!grupos[r.categoria]) grupos[r.categoria] = [];
      grupos[r.categoria].push(r);
    }

    res.json({ ok: true, consulta: { nombre, extra }, total: resultados.length, grupos, resultados });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.listen(PORT, () => console.log(`KRYON OSINT MOTOR escuchando en puerto ${PORT}`));
