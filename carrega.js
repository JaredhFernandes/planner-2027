// Casca pública do Planner 2027. Aqui não há nenhum dado nem texto pessoal: o app de verdade e os dados
// ficam num repositório privado do GitHub, e este arquivo só os busca com a chave guardada neste aparelho.
//
// Como sincroniza: cada gravação do app vai para o localStorage (funciona sem internet) e, 3 segundos depois,
// sobe para dados.json no repositório privado. Ao abrir, e sempre que a aba volta a ficar visível, confere se
// outro aparelho gravou algo mais novo. Se os dois mudaram sem se ver, vale a gravação mais recente e a outra
// fica guardada neste aparelho como reserva (chave "metas2027-outra"), para nada se perder em silêncio.
(() => {
  const REPO = 'JaredhFernandes/planner-2027-dados', API = 'https://api.github.com/repos/' + REPO;
  const CHAVE = 'metas2027', APP = 'app.bundle.js', DADOS = 'dados.json';
  const K = {chave: CHAVE + '-chave', app: CHAVE + '-app', appSha: CHAVE + '-app-sha', sha: CHAVE + '-sinc-sha', pend: CHAVE + '-pendente', alt: CHAVE + '-alterado', outra: CHAVE + '-outra'};
  const ls = localStorage, original = Storage.prototype.setItem, gravar = (k, v) => original.call(ls, k, v);   // gravar não dispara envio
  const el = id => document.getElementById(id), hora = () => new Date().toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit'});
  let enviando = false, timer = null, novidade = false;

  const b64 = txt => { const b = new TextEncoder().encode(txt); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
  const deB64 = t => new TextDecoder().decode(Uint8Array.from(atob(t.replace(/\s/g, '')), c => c.charCodeAt(0)));

  async function gh(caminho, o = {}) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 15000);
    try {
      return await fetch(API + caminho, {...o, cache: 'no-store', signal: c.signal,
        headers: {Authorization: 'Bearer ' + ls.getItem(K.chave), Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(o.body ? {'Content-Type': 'application/json'} : {})}});
    } finally { clearTimeout(t); }
  }
  // Os arquivos do repositório privado e a impressão digital (sha) de cada um.
  async function lista() {
    const r = await gh('/contents/?t=' + Date.now());
    if (r.status === 401) throw Object.assign(new Error('O GitHub recusou a chave. Ela pode ter vencido ou foi colada pela metade.'), {acesso: true});
    if (r.status === 403 || r.status === 404) throw Object.assign(new Error('A chave não tem acesso ao repositório de dados. Confira se ela foi criada para o planner-2027-dados, com permissão de leitura e escrita em "Contents".'), {acesso: true});
    if (!r.ok) throw new Error('GitHub respondeu ' + r.status);
    return Object.fromEntries((await r.json()).map(a => [a.name, a.sha]));
  }
  async function blob(sha) { const r = await gh('/git/blobs/' + sha); if (!r.ok) throw new Error('GitHub respondeu ' + r.status); return deB64((await r.json()).content); }

  // Decide entre o que está neste aparelho e o que está no GitHub. Devolve 'igual', 'local' ou 'recebeu'.
  async function resolver(shaRemoto) {
    const local = ls.getItem(CHAVE), pend = ls.getItem(K.pend);
    if (!shaRemoto) { if (local) gravar(K.pend, '1'); return 'local'; }
    if (shaRemoto === ls.getItem(K.sha)) return 'igual';
    const rem = JSON.parse(await blob(shaRemoto));
    if (pend && local && +ls.getItem(K.alt) > rem.alterado) { gravar(K.outra, JSON.stringify(rem.dados)); gravar(K.sha, shaRemoto); return 'local'; }
    if (local && (pend || !ls.getItem(K.sha))) gravar(K.outra, local);
    gravar(CHAVE, JSON.stringify(rem.dados)); gravar(K.sha, shaRemoto); gravar(K.alt, rem.alterado); ls.removeItem(K.pend);
    return 'recebeu';
  }

  function mostra(txt, atualizar) {
    novidade = !!atualizar;
    const b = el('nuvem'); if (b) { b.textContent = txt; b.title = atualizar ? 'Carregar os dados novos' : 'Conferir agora'; }
  }
  async function enviar() {
    if (enviando || !ls.getItem(K.pend)) return;
    enviando = true; clearTimeout(timer); mostra('Enviando…');
    try {
      for (let volta = 0; volta < 3; volta++) {
        const marca = ls.getItem(K.alt), corpo = {message: 'dados', content: b64(JSON.stringify({alterado: +marca, dados: JSON.parse(ls.getItem(CHAVE))}))};
        if (ls.getItem(K.sha)) corpo.sha = ls.getItem(K.sha);
        const r = await gh('/contents/' + DADOS, {method: 'PUT', body: JSON.stringify(corpo)});
        if (r.status === 409 || r.status === 422) {   // outro aparelho gravou antes: confere quem é mais novo
          if (await resolver((await lista())[DADOS]) === 'recebeu') { mostra('Chegaram dados mais novos de outro aparelho: toque para carregar', true); return; }
          continue;
        }
        if (!r.ok) throw new Error('GitHub respondeu ' + r.status);
        gravar(K.sha, (await r.json()).content.sha);
        if (ls.getItem(K.alt) === marca) { ls.removeItem(K.pend); mostra('Sincronizado às ' + hora()); return; }
      }
      agendar();
    } catch (e) { mostra('Sem conexão: está guardado neste aparelho e sobe depois'); clearTimeout(timer); timer = setTimeout(enviar, 30000); }
    finally { enviando = false; }
  }
  function agendar() { clearTimeout(timer); timer = setTimeout(enviar, 3000); mostra('Alteração por enviar…'); }

  async function baixarApp(sha) { gravar(K.app, await blob(sha)); gravar(K.appSha, sha); }
  // Com a aba visível: sobe o que estiver pendente ou busca o que outro aparelho gravou.
  async function conferir() {
    if (enviando || novidade) return;
    if (ls.getItem(K.pend)) return enviar();
    try {
      const l = await lista(); let mudou = false;
      if (l[APP] && l[APP] !== ls.getItem(K.appSha)) { await baixarApp(l[APP]); mudou = true; }
      if (await resolver(l[DADOS]) === 'recebeu') mudou = true;
      if (!mudou) return mostra('Sincronizado às ' + hora());
      const ocupado = (el('folha') && el('folha').open) || /INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '');
      if (ocupado) mostra('Chegaram dados novos de outro aparelho: toque para carregar', true); else location.reload();
    } catch (e) { if (e.acesso) mostra(e.message); else mostra('Sem conexão: usando o que está neste aparelho'); }
  }

  // Tela de conexão: aparece uma vez em cada aparelho.
  function telaChave(erro) {
    el('trilho').innerHTML = '<div class="nome">2027</div>';
    el('tela').innerHTML = `<div class="pagina"><h1>Conectar este aparelho</h1>
      <p class="sub">O planner guarda os dados num repositório privado do seu GitHub. Cole aqui a chave de acesso para este aparelho ler e gravar lá. Ela fica só neste navegador.</p>
      ${erro ? `<p class="frase"><b>${erro}</b></p>` : ''}
      <div class="form"><label class="campo cresce">Chave de acesso do GitHub<input id="chaveNova" type="password" autocomplete="off" spellcheck="false"></label><button class="btn pri" id="conecta">Conectar</button></div>
      <h2>Como criar a chave</h2>
      <p class="frase">No GitHub, abra Settings, Developer settings, Personal access tokens, Fine-grained tokens e escolha "Generate new token". Em "Repository access", marque "Only select repositories" e escolha <b>planner-2027-dados</b>. Em "Permissions", "Repository permissions", ponha <b>Contents</b> em "Read and write". Escolha a validade, gere e cole a chave aqui. A mesma chave serve para todos os seus aparelhos.</p></div>`;
    el('conecta').onclick = () => { const v = el('chaveNova').value.trim(); if (!v) return; gravar(K.chave, v); iniciar(); };
    el('chaveNova').onkeydown = e => { if (e.key === 'Enter') el('conecta').click(); };
  }

  function ligarApp(recado) {
    // Toda gravação dos dados do app passa por aqui: marca a hora e agenda o envio.
    Storage.prototype.setItem = function (k, v) {
      original.call(this, k, v);
      if (this === ls && k === CHAVE) { gravar(K.alt, Date.now()); gravar(K.pend, '1'); agendar(); }
    };
    const s = document.createElement('script'); s.textContent = ls.getItem(K.app); document.head.append(s);
    const pe = document.querySelector('.rodape');
    pe.insertAdjacentHTML('beforeend', '<button class="btn" id="nuvem"></button><button class="btn" id="desliga">Desconectar este aparelho</button>');
    el('nuvem').onclick = () => novidade ? location.reload() : conferir();
    el('desliga').onclick = () => { if (ls.getItem(K.pend)) return mostra('Há alteração por enviar. Conecte à internet antes de desconectar.'); ls.removeItem(K.chave); location.reload(); };
    mostra(recado);
    if (ls.getItem(K.pend)) enviar();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') conferir(); else if (ls.getItem(K.pend)) enviar(); });
    setInterval(() => { if (document.visibilityState === 'visible') conferir(); }, 120000);
  }

  async function iniciar() {
    if (!ls.getItem(K.chave)) return telaChave();
    el('tela').innerHTML = '<div class="pagina"><p class="sub">Buscando seus dados…</p></div>';
    let recado = 'Sincronizado às ' + hora();
    try {
      const l = await lista();
      if (!l[APP]) throw Object.assign(new Error('O repositório de dados está sem o app. Publique de novo pelo PC.'), {acesso: true});
      if (l[APP] !== ls.getItem(K.appSha) || !ls.getItem(K.app)) await baixarApp(l[APP]);
      await resolver(l[DADOS]);
    } catch (e) {
      if (e.acesso) { ls.removeItem(K.chave); return telaChave(e.message); }
      if (!ls.getItem(K.app)) return telaChave('Sem conexão com o GitHub. Na primeira vez em cada aparelho é preciso estar com internet.');
      recado = 'Sem conexão: usando o que está neste aparelho';
    }
    ligarApp(recado);
  }
  iniciar();
})();
