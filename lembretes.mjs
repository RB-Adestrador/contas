// Envia lembretes de vencimento (hoje e amanhã) para os aparelhos cadastrados em cada casa.
// Compatível com o app v6 (contas, empréstimos e faturas de cartão). Requer o secret FIREBASE_SERVICE_ACCOUNT.
import admin from 'firebase-admin';

const pad = n => String(n).padStart(2, '0');
const brl = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const arr = x => Array.isArray(x) ? x : Object.values(x || {});
const ymOf = d => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1);
const dim = d => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
const ymDiff = (a, b) => { const [ya, ma] = a.split('-').map(Number), [yb, mb] = b.split('-').map(Number); return (yb - ya) * 12 + (mb - ma); };

function visivel(x, ym) {
  if (x.rec === false) return x.mes === ym;
  if (x.inicio && ym < x.inicio) return false;
  if (x.fim && ym > x.fim) return false;
  return true;
}
function cartNoMes(it, ym) {
  const v = +it.valor || 0;
  if (it.tipo === 'mensal') return (ym < it.ref || (it.fim && ym > it.fim)) ? 0 : v;
  if (it.tipo === 'avulsa') return ym === it.ref ? v : 0;
  if (ym < it.ref) return 0;
  const p = (+it.n || 1) + ymDiff(it.ref, ym);
  return (p < 1 || p > (+it.N || 1)) ? 0 : v;
}
// Lista o que vence no dia "dia" (Date UTC) — mesma regra do app
export function vencimentos(casa, dia, realYM) {
  const ym = ymOf(dia), n = dim(dia), d0 = dia.getUTCDate(), pagos = casa.pagos || {}, ovr = casa.ovr || {}, out = [];
  const pago = id => !!((pagos[ym] || {})[id]);
  arr(casa.contas).forEach(c => {
    if (!visivel(c, ym) || pago(c.id)) return;
    if (Math.min(+c.dia || 1, n) !== d0) return;
    const o = (ovr[ym] || {})[c.id];
    out.push(`${c.nome} (${brl(o != null ? o : c.valor)})`);
  });
  arr(casa.dividas).forEach(x => {
    if (!(x.parcela > 0) || (x.inicio && ym < x.inicio) || pago(x.id)) return;
    const k = ymDiff(realYM, ym), pr = !!((pagos[realYM] || {})[x.id]);
    const show = k < 0 ? x.restantes > 0 : (pr ? (k >= 1 && k <= x.restantes) : (k < x.restantes));
    if (!show || Math.min(+x.dia || 1, n) !== d0) return;
    out.push(`${x.nome} – parcela (${brl(Math.min(x.parcela, x.saldo > 0 ? x.saldo : x.parcela))})`);
  });
  const itens = arr(casa.cartItens);
  arr(casa.cartoes).forEach(c => {
    if (pago('cart_' + c.id) || Math.min(+c.vence || 10, n) !== d0) return;
    const tot = Math.round(itens.filter(i => i.cartao === c.id).reduce((s, i) => s + cartNoMes(i, ym), 0) * 100) / 100;
    if (tot > 0) out.push(`Fatura ${c.nome} (${brl(tot)})`);
  });
  return out;
}

async function main() {
  const conta = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}');
  if (!conta.project_id) { console.error('Secret FIREBASE_SERVICE_ACCOUNT ausente ou inválido.'); process.exit(1); }
  admin.initializeApp({ credential: admin.credential.cert(conta) });
  const db = admin.firestore();
  const TESTE = String(process.env.TESTE || '').toLowerCase() === 'true';
  const [a, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).split('-').map(Number);
  const hoje = new Date(Date.UTC(a, m - 1, d)), amanha = new Date(hoje.getTime() + 864e5), realYM = ymOf(hoje);

  let enviados = 0, removidos = 0;
  const casas = await db.collection('casas').get();
  for (const doc of casas.docs) {
    const casa = doc.data();
    const H = vencimentos(casa, hoje, realYM), A = vencimentos(casa, amanha, realYM), msgs = [];
    if (H.length) msgs.push({ title: `⏰ Vence hoje (${H.length})`, body: H.join(' · '), tag: 'hoje' });
    if (A.length) msgs.push({ title: `📅 Vence amanhã (${A.length})`, body: A.join(' · '), tag: 'amanha' });
    if (TESTE) msgs.push({ title: '✅ Teste de lembrete', body: 'As notificações do Contas de Casa estão funcionando.', tag: 'teste' });
    if (!msgs.length) continue;
    const toks = await doc.ref.collection('tokens').get();
    for (const t of toks.docs) {
      const token = t.data().token || t.id;
      for (const msg of msgs) {
        try {
          await admin.messaging().send({ token, data: { ...msg, url: './' }, webpush: { headers: { Urgency: 'high', TTL: '86400' } } });
          enviados++;
        } catch (e) {
          const c = e.code || '';
          if (/registration-token-not-registered|invalid-registration-token|invalid-argument/.test(c)) { await t.ref.delete(); removidos++; break; }
          console.error('Falha ao enviar:', c || e.message);
        }
      }
    }
  }
  console.log(`Data SP: ${realYM}-${pad(hoje.getUTCDate())} | casas: ${casas.size} | enviados: ${enviados} | tokens removidos: ${removidos}`);
  process.exit(0);
}
if (process.argv[1] && process.argv[1].endsWith('lembretes.mjs')) main();
