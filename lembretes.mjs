// Envia lembretes de vencimento (hoje e amanhã) para os aparelhos cadastrados em cada casa.
// Executado pelo GitHub Actions. Requer o secret FIREBASE_SERVICE_ACCOUNT.
import admin from 'firebase-admin';

const conta = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}');
if (!conta.project_id) { console.error('Secret FIREBASE_SERVICE_ACCOUNT ausente ou inválido.'); process.exit(1); }
admin.initializeApp({ credential: admin.credential.cert(conta) });
const db = admin.firestore();
const TESTE = String(process.env.TESTE || '').toLowerCase() === 'true';

// Data de hoje em São Paulo
const partes = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).split('-').map(Number);
const hoje = new Date(Date.UTC(partes[0], partes[1] - 1, partes[2]));
const amanha = new Date(hoje.getTime() + 864e5);
const pad = n => String(n).padStart(2, '0');
const chaveMes = d => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1);
const diasNoMes = (a, m) => new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
const num = v => typeof v === 'number' ? v : (parseFloat(String(v || '').replace(/\./g, '').replace(',', '.')) || 0);
const brl = v => num(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const mapa = x => Array.isArray(x) ? x : Object.values(x || {});

function venceEm(o, dia, tipo) {
  const a = dia.getUTCFullYear(), m = dia.getUTCMonth(), k = chaveMes(dia);
  if (o.pagos && o.pagos[k]) return false;
  if (tipo === 'divida') {
    if (o.quitada || num(o.saldo) <= 0 || !num(o.parcela)) return false;
  } else if (o.tipo === 'avulsa') {
    if (!o.data) return false;
    return o.data === `${a}-${pad(m + 1)}-${pad(dia.getUTCDate())}`;
  } else {
    if (o.inicio) { const [ia, im] = o.inicio.split('-').map(Number); if (a * 12 + m < ia * 12 + im - 1) return false; }
    if (o.fim) { const [fa, fm] = o.fim.split('-').map(Number); if (a * 12 + m > fa * 12 + fm - 1) return false; }
  }
  const d = Math.min(Math.max(parseInt(o.dia) || 1, 1), diasNoMes(a, m));
  return d === dia.getUTCDate();
}

function itens(casa, dia) {
  const L = [];
  mapa(casa.contas).forEach(c => { if (venceEm(c, dia, 'conta')) L.push(`${c.nome} (${brl(c.valor)})`); });
  mapa(casa.dividas).forEach(d => { if (venceEm(d, dia, 'divida')) L.push(`${d.nome} – parcela (${brl(d.parcela)})`); });
  return L;
}

let enviados = 0, removidos = 0;
const casas = await db.collection('casas').get();
for (const doc of casas.docs) {
  const casa = doc.data();
  const H = itens(casa, hoje), A = itens(casa, amanha);
  const msgs = [];
  if (H.length) msgs.push({ title: `⏰ Vence hoje (${H.length})`, body: H.join(' · '), tag: 'hoje' });
  if (A.length) msgs.push({ title: `📅 Vence amanhã (${A.length})`, body: A.join(' · '), tag: 'amanha' });
  if (TESTE) msgs.push({ title: '✅ Teste de lembrete', body: 'As notificações do Contas da Casa estão funcionando.', tag: 'teste' });
  if (!msgs.length) continue;

  const toks = await doc.ref.collection('tokens').get();
  for (const t of toks.docs) {
    const token = t.data().token || t.id;
    for (const m of msgs) {
      try {
        await admin.messaging().send({ token, data: { ...m, url: './' }, webpush: { headers: { Urgency: 'high', TTL: '86400' } } });
        enviados++;
      } catch (e) {
        const c = e.code || '';
        if (c.includes('registration-token-not-registered') || c.includes('invalid-argument') || c.includes('invalid-registration-token')) {
          await t.ref.delete(); removidos++; break;
        }
        console.error('Falha ao enviar:', c || e.message);
      }
    }
  }
}
console.log(`Data SP: ${chaveMes(hoje)}-${pad(hoje.getUTCDate())} | casas: ${casas.size} | enviados: ${enviados} | tokens removidos: ${removidos}`);
process.exit(0);
