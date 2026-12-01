import { Redis } from '@upstash/redis';

const redis = Redis.fromEnv();
const KEY = 'torre:livello1:classifica';
const RESET_PIN = 'DOCENTE2026'; // Cambia questo PIN come preferisci

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    if (req.method === 'GET') {
      const lista = (await redis.get(KEY)) || [];
      // Ordina per: Rango migliore, poi tempo impiegato minore, poi meno errori
      const ordineRango = { S: 1, A: 2, B: 3, C: 4 };
      lista.sort((a, b) =>
        (ordineRango[a.rango] || 9) - (ordineRango[b.rango] || 9) ||
        a.tempoSecondi - b.tempoSecondi ||
        a.errori - b.errori
      );
      return res.status(200).json(lista);
    }

    if (req.method === 'POST') {
      const { squadra, tempoSecondi, tempoTesto, errori, indizi, rango } = req.body;
      if (!squadra) return res.status(400).json({ error: 'Nome squadra mancante' });

      const lista = (await redis.get(KEY)) || [];
      lista.push({
        squadra: String(squadra).slice(0, 30),
        tempoSecondi: Number(tempoSecondi) || 0,
        tempoTesto: String(tempoTesto || '00:00'),
        errori: Number(errori) || 0,
        indizi: Number(indizi) || 0,
        rango: String(rango || 'C'),
        timestamp: new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
      });

      await redis.set(KEY, lista);
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'DELETE') {
      if (req.query.pin !== RESET_PIN) {
        return res.status(403).json({ error: 'PIN errato' });
      }
      await redis.set(KEY, []);
      return res.status(200).json({ ok: true, reset: true });
    }

    return res.status(405).json({ error: 'Metodo non consentito' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}