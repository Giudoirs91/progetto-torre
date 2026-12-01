import { Redis } from '@upstash/redis';

const redis = Redis.fromEnv();
const RESET_PIN = 'DOCENTE2026';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();

  const liv = String(req.query.livello || req.body?.livello || '1');
  const keyFor = (l) => `torre:livello${l}:classifica`;
  const ordineRango = { S: 1, A: 2, B: 3, C: 4 };

  try {
    if (req.method === 'GET') {
      if (liv === 'totale') {
        const [l1, l2, l3] = await Promise.all([
          redis.get(keyFor('1')),
          redis.get(keyFor('2')),
          redis.get(keyFor('3'))
        ]);
        const mappa = {};
        const aggiungi = (arr, numLiv) => {
          (arr || []).forEach((r) => {
            const nome = r.squadra.trim().toUpperCase();
            if (!mappa[nome]) {
              mappa[nome] = { squadra: r.squadra, livelli: [], tempoSecondi: 0, errori: 0, indizi: 0 };
            }
            if (!mappa[nome].livelli.includes(numLiv)) {
              mappa[nome].livelli.push(numLiv);
              mappa[nome].tempoSecondi += Number(r.tempoSecondi) || 0;
              mappa[nome].errori += Number(r.errori) || 0;
              mappa[nome].indizi += Number(r.indizi) || 0;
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

      const lista = (await redis.get(keyFor(liv))) || [];
      lista.sort(
        (a, b) =>
          (ordineRango[a.rango] || 9) - (ordineRango[b.rango] || 9) ||
          a.tempoSecondi - b.tempoSecondi ||
          a.errori - b.errori
      );
      return res.status(200).json(lista);
    }

    if (req.method === 'POST') {
      const { squadra, tempoSecondi, tempoTesto, errori, indizi, rango } = req.body;
      if (!squadra) return res.status(400).json({ error: 'Nome operatore mancante' });

      const lista = (await redis.get(keyFor(liv))) || [];
      lista.push({
        squadra: String(squadra).slice(0, 30),
        livello: Number(liv),
        tempoSecondi: Number(tempoSecondi) || 0,
        tempoTesto: String(tempoTesto || '00:00'),
        errori: Number(errori) || 0,
        indizi: Number(indizi) || 0,
        rango: String(rango || 'C'),
        timestamp: new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
      });

      await redis.set(keyFor(liv), lista);
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'DELETE') {
      if (req.query.pin !== RESET_PIN) return res.status(403).json({ error: 'PIN errato' });
      if (liv === 'totale') {
        await Promise.all([redis.set(keyFor('1'), []), redis.set(keyFor('2'), []), redis.set(keyFor('3'), [])]);
      } else {
        await redis.set(keyFor(liv), []);
      }
      return res.status(200).json({ ok: true, reset: true });
    }

    return res.status(405).json({ error: 'Metodo non consentito' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}