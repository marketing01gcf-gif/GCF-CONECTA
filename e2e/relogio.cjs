/**
 * D330 — o "hoje" dos testes é sempre 10/12/2026 (a hora continua a do relógio real).
 *
 * As competências do seed e dos testes são fixas (09 a 11/2026), mas atraso, divergência e vencimento dependem do dia:
 * sem isto, os testes passavam ou falhavam conforme a data em que rodavam. Quem usa: o vitest (setupFiles), o Playwright
 * (playwright.config.ts), o seed e o servidor do e2e (servidor.mjs) e o navegador (entrar(), em apoio.ts).
 * O sistema nunca carrega este arquivo. Só `new Date()`, `Date()` e `Date.now()` mudam; datas informadas, não.
 */
const DIA_DOS_TESTES = '2026-12-10';
const DIA_MS = 86_400_000;

/** Troca o Date de um ambiente (Node ou navegador) por um deslocado em `ms`. Sem dependências: também vai como texto. */
function deslocarRelogio(ms) {
  if (globalThis.__relogioDosTestes) return;
  globalThis.__relogioDosTestes = true;
  const Real = Date;
  const agora = () => Real.now() + ms;
  const Deslocado = new Proxy(Real, {
    construct: (alvo, args, novo) => Reflect.construct(alvo, args.length ? args : [agora()], novo === Deslocado ? alvo : novo),
    apply: () => new Real(agora()).toString(),
    get: (alvo, chave) => (chave === 'now' ? agora : Reflect.get(alvo, chave, alvo)),
  });
  globalThis.Date = Deslocado;
}

// Dias inteiros entre hoje (no fuso do sistema) e o dia dos testes. Os processos filhos herdam a conta pronta: uma
// rodada que atravessa a meia-noite não fica com dois "hojes".
if (!process.env.RELOGIO_DOS_TESTES_MS) {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Fortaleza', year: 'numeric', month: '2-digit', day: '2-digit' }).format(Date.now());
  process.env.RELOGIO_DOS_TESTES_MS = String(Math.round((Date.parse(DIA_DOS_TESTES) - Date.parse(hoje)) / DIA_MS) * DIA_MS);
}
const ms = Number(process.env.RELOGIO_DOS_TESTES_MS);
deslocarRelogio(ms);

module.exports = { scriptDoNavegador: `(${deslocarRelogio})(${ms})` };
