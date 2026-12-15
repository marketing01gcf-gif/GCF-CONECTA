/*
 * Tema do portal antes da primeira pintura (ajustes do supervisor, item 9): lê a escolha salva no navegador
 * (Claro, Escuro ou Automático; sem escolha, vale o claro) e marca o <html> com data-tema="claro" ou "escuro", sem piscar o tema errado.
 * Arquivo à parte (não inline) porque a política de segurança do portal só aceita scripts do próprio site.
 * A mesma regra está em web/src/lib/preferenciaTema.ts, que cuida da troca depois que o app carrega.
 */
(function () {
  var escolha = 'claro';
  try {
    var salvo = window.localStorage.getItem('gcf:tema');
    if (salvo === 'claro' || salvo === 'escuro' || salvo === 'automatico') escolha = salvo;
  } catch (e) {
    /* armazenamento indisponível: fica o claro */
  }
  var claro = escolha === 'claro' || (escolha === 'automatico' && !!window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.setAttribute('data-tema', claro ? 'claro' : 'escuro');
})();
