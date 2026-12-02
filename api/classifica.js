import { Redis } from '@upstash/redis';

const redis = Redis.fromEnv();
const RESET_PIN = process.env.RESET_PIN || 'DOCENTE2026';
const LIVELLI_VALIDI = new Set(['1', '2', '3']);
const RANGHI_VALIDI = new Set(['S', 'A', 'B', 'C']);

async function getLista(key) {
  try {
    const items = await redis.lrange(key, 0, -1);
    return (items || []).map((item) => (typeof item === 'string' ? JSON.parse(item) : item));
  } catch (err) {
    // Fallback per chiavi legacy salvate come array JSON con redis.set
    if (String(err?.message || '').includes('WRONGTYPE')) {
      const legacy = await redis.get(key);
      return Array.isArray(legacy) ? legacy : [];
    }
    throw err;
  }
}

async function appendLista(key, entry) {
  try {
    await redis.rpush(key, entry);
  } catch (err) {
    // Migrazione automatica da array JSON legacy a Redis List atomica
    if (String(err?.message || '').includes('WRONGTYPE')) {
      const legacy = await redis.get(key);
      const list = Array.isArray(legacy) ? legacy : [];
      await redis.del(key);
      for (const item of [...list, entry]) {
        await redis.rpush(key, item);
      }
      return;
    }
    throw err;
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();

  const liv = String(req.query.livello || req.body?.livello || '1');
  if (liv !== 'totale' && !LIVELLI_VALIDI.has(liv)) {
    return res.status(400).json({ error: 'Livello non valido' });
  }

  const keyFor = (l) => `torre:livello${l}:classifica`;
  const ordineRango = { S: 1, A: 2, B: 3, C: 4 };

  try {
    if (req.method === 'GET') {
      if (liv === 'totale') {
        const [l1, l2, l3] = await Promise.all([
          getLista(keyFor('1')),
          getLista(keyFor('2')),
          getLista(keyFor('3'))
        ]);
        const mappa = {};
        const aggiungi = (arr, numLiv) => {
          (arr || []).forEach((r) => {
            if (!r?.squadra) return;
            const nome = String(r.squadra).trim().toUpperCase();
            if (!mappa[nome]) {
              mappa[nome] = { squadra: r.squadra, livelli: [], tempoSecondi: 0, errori: 0, indizi: 0 };
            }
            if (!mappa[nome].livelli.includes(numLiv)) {
              mappa[nome].livelli.push(numLiv);
              mappa[nome].tempoSecondi += Math.max(0, Number(r.tempoSecondi) || 0);
              mappa[nome].errori += Math.max(0, Number(r.errori) || 0);
              mappa[nome].indizi += Math.max(0, Number(r.indizi) || 0);
            }
          });
        };
        aggiungi(l1, 1);
        aggiungi(l2, 2);
        aggiungi(l3, 3);

        const totale = Object.values(mappa).sort(
          (a, b) => b.livelli.length - a.livelli.length || a.tempoSecondi - b.tempoSecondi || a.errori - b.errori
        );
        return res.status(200).json(totale);
      }

      const lista = await getLista(keyFor(liv));
      lista.sort(
        (a, b) =>
          (ordineRango[a.rango] || 9) - (ordineRango[b.rango] || 9) ||
          a.tempoSecondi - b.tempoSecondi ||
          a.errori - b.errori
      );
      return res.status(200).json(lista);
    }

    if (req.method === 'POST') {
      if (!LIVELLI_VALIDI.has(liv)) {
        return res.status(400).json({ error: 'Livello non valido per il salvataggio' });
      }
      const { squadra, tempoSecondi, tempoTesto, errori, indizi, rango } = req.body || {};
      const nomePulito = String(squadra || '').trim().slice(0, 30);
      if (!nomePulito) return res.status(400).json({ error: 'Nome operatore mancante' });

      const rangoPulito = RANGHI_VALIDI.has(String(rango)) ? String(rango) : 'C';
      const entry = {
        squadra: nomePulito,
        livello: Number(liv),
        tempoSecondi: Math.max(0, Math.floor(Number(tempoSecondi) || 0)),
        tempoTesto: String(tempoTesto || '00:00').slice(0, 12),
        errori: Math.max(0, Math.floor(Number(errori) || 0)),
        indizi: Math.max(0, Math.floor(Number(indizi) || 0)),
        rango: rangoPulito,
        timestamp: new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
      };

      await appendLista(keyFor(liv), entry);
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'DELETE') {
      if (req.query.pin !== RESET_PIN) return res.status(403).json({ error: 'PIN errato' });
      if (liv === 'totale') {
        await Promise.all([redis.del(keyFor('1')), redis.del(keyFor('2')), redis.del(keyFor('3'))]);
      } else {
        await redis.del(keyFor(liv));
      }
      return res.status(200).json({ ok: true, reset: true });
    }

    return res.status(405).json({ error: 'Metodo non consentito' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}