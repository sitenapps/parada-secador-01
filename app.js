(() => {
  const $ = id => document.getElementById(id);
  const HORA = 3600e3;
  const NOMES = { geral: 'Gestão à vista', curvas: 'Curvas S', mec: 'Mecânica', ele: 'Elétrica', cald: 'Caldeiraria' };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n, d = 1) => n == null ? '—' : n.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const pct = n => n == null ? '—' : fmt(n) + '%';
  const limpo = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const guarda = {
    ler(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
    por(k, v) { try { localStorage.setItem(k, v); } catch {} },
    tirar(k) { try { localStorage.removeItem(k); } catch {} }
  };

  let dados = null, ultima = 0, buscando = false, areaCurva = 'mec', zoom = 'tudo';

  const apiUrl = () => window.CONFIG.API_URL || guarda.ler('parada.url');

  function hoje() {
    const p = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date());
    return { ddmm: p.slice(0, 5), data: new Date(+p.slice(6), +p.slice(3, 5) - 1, +p.slice(0, 2)) };
  }
  function indiceHoje(c) {
    const i = c.datas.indexOf(hoje().ddmm);
    if (i >= 0) return i;
    return hoje().data < new Date(2026, 11, 8) ? -1 : c.datas.length - 1;
  }
  const previstoHoje = a => { const i = indiceHoje(a.curva); return i < 0 ? 0 : a.curva.previsto[i]; };
  const situacao = e => e.pct >= 99.9 ? 'ok' : (e.pct > 0 || e.tarefas.some(t => t.p > 0)) ? 'and' : 'nao';

  function mostrarLogin(msg) {
    $('login').hidden = false;
    $('campoUrl').hidden = !!window.CONFIG.API_URL;
    $('inUrl').value = guarda.ler('parada.url');
    $('erroLogin').hidden = !msg;
    $('erroLogin').textContent = msg || '';
  }

  async function buscar() {
    if (buscando) return;
    const url = apiUrl(), k = guarda.ler('parada.codigo');
    if (!url || !k) return mostrarLogin();
    buscando = true;
    const b = $('btnAtualizar');
    b.disabled = true; b.textContent = 'Atualizando…';
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ k }), cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (j.erro === 'codigo') { guarda.tirar('parada.codigo'); dados = null; $('conteudo').innerHTML = ''; return mostrarLogin('Código de acesso incorreto.'); }
      if (j.erro) throw new Error(j.erro);
      dados = j; ultima = Date.now();
      $('login').hidden = true; $('aviso').hidden = true;
      $('status').textContent = 'conectado'; $('status').className = 'status on';
      preencherSetores(); desenhar();
    } catch (e) {
      $('status').textContent = 'sem conexão'; $('status').className = 'status falha';
      const msg = 'Não consegui atualizar os dados (' + e.message + ').';
      if (dados) { $('aviso').textContent = msg + ' Mostrando a última leitura.'; $('aviso').hidden = false; }
      else mostrarLogin(msg);
    } finally {
      buscando = false; b.disabled = false; b.textContent = 'Atualizar dados';
    }
  }

  function preencherSetores() {
    const atual = $('fSetor').value;
    const s = [...new Set(dados.areas.flatMap(a => a.equipamentos.map(e => e.setor)).filter(Boolean))].sort();
    $('fSetor').innerHTML = '<option value="">Todos os setores</option>' + s.map(x => `<option>${esc(x)}</option>`).join('');
    if (s.includes(atual)) $('fSetor').value = atual;
  }

  const vista = () => { const v = location.hash.slice(1); return NOMES[v] ? v : 'geral'; };

  function equipamentos() {
    const v = vista(), fa = ['mec', 'ele', 'cald'].includes(v) ? v : $('fArea').value;
    const fs = $('fSetor').value, ft = $('fSit').value, q = limpo($('busca').value.trim());
    return dados.areas.filter(a => !fa || a.id === fa).flatMap(a => a.equipamentos.map(e => ({ ...e, area: a })))
      .filter(e => (!fs || e.setor === fs) && (!ft || situacao(e) === ft) &&
        (!q || limpo(e.tag + ' ' + e.tarefas.map(t => t.t).join(' ')).includes(q)));
  }

  function kpi(titulo, valor, sub, cor) {
    return `<div class="kpi" style="--cor:var(--${cor || 'verde'})"><small>${titulo}</small><strong>${valor}</strong><span>${sub}</span></div>`;
  }
  function desvio(d) {
    if (Math.round(Math.abs(d) * 10) === 0) return '<span class="desvio igual">● no previsto</span>';
    return `<span class="desvio ${d > 0 ? 'bom' : 'ruim'}">${d > 0 ? '▲ adiantada' : '▼ atrasada'} ${fmt(Math.abs(d))} p.p.</span>`;
  }
  function kpiArea(a) {
    const prev = previstoHoje(a), d = a.pct - prev;
    return kpi(a.nome, pct(a.pct), `previsto hoje ${pct(prev)}<br>${desvio(d)}`, a.id);
  }

  function graficoCurva(a) {
    const c = a.curva, n = c.datas.length;
    if (!n) return '<p class="vazio">Curva sem dados na planilha.</p>';
    const ih = indiceHoje(c);
    const fim = zoom === 'hoje' ? Math.min(n - 1, Math.max(13, ih + 7)) : n - 1;
    const real = c.realizado.slice(0, n);
    if (ih >= 0 && c.datas[ih] === hoje().ddmm) real[ih] = a.pct;
    // Desenha na largura real do painel: ocupa tudo sem o texto crescer junto.
    const cel = innerWidth <= 820;
    const W = Math.max(280, $('conteudo').clientWidth - 30), H = cel ? 240 : 320, E = 38, D = 14, T = 14, B = 28;
    let max = Math.max(...c.previsto.slice(0, fim + 1), ...real.slice(0, fim + 1).map(x => x || 0));
    max = [5, 10, 20, 30, 40, 50, 100].find(x => x >= max) || 100;
    const x = i => E + (W - E - D) * i / Math.max(fim, 1), y = v => T + (H - T - B) * (1 - v / max);
    let s = '';
    for (let g = 0; g <= 4; g++) { const v = max * g / 4; s += `<line x1="${E}" x2="${W - D}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grade)"/><text x="${E - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(v, v % 1 ? 1 : 0)}%</text>`; }
    // Datas espaçadas por igual, sempre com a primeira e a última.
    const nRot = Math.min(Math.max(3, Math.floor((W - E - D) / (cel ? 58 : 66)) + 1), fim + 1);
    for (let k = 0; k < nRot; k++) {
      const i = Math.round(k * fim / Math.max(nRot - 1, 1));
      s += `<line x1="${x(i)}" x2="${x(i)}" y1="${T}" y2="${H - B}" stroke="var(--grade)"/><circle cx="${x(i)}" cy="${y(c.previsto[i])}" r="3" fill="var(--previsto)"/>`;
      s += `<text x="${x(i)}" y="${H - 8}" text-anchor="${k === 0 ? 'start' : k === nRot - 1 ? 'end' : 'middle'}">${c.datas[i]}</text>`;
    }
    if (ih >= 0 && ih <= fim) s += `<line x1="${x(ih)}" x2="${x(ih)}" y1="${T}" y2="${H - B}" stroke="var(--suave)" stroke-opacity=".35"/>`;
    const caminho = arr => { let d = '', pen = false; for (let i = 0; i <= fim; i++) { if (arr[i] == null) continue; d += (pen ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(arr[i]).toFixed(1); pen = true; } return d; };
    s += `<path d="${caminho(c.previsto)}" fill="none" stroke="var(--previsto)" stroke-width="2" stroke-dasharray="6 4"/>`;
    s += `<path d="${caminho(real)}" fill="none" stroke="var(--${a.id})" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
    let u = -1; for (let i = 0; i <= fim; i++) if (real[i] != null) u = i;
    if (u >= 0) s += `<circle cx="${x(u)}" cy="${y(real[u])}" r="5" fill="var(--${a.id})" stroke="var(--cartao)" stroke-width="2"/>`;
    s += `<line class="mira" y1="${T}" y2="${H - B}" stroke="var(--tinta)" stroke-opacity=".3" visibility="hidden"/>`;
    const linhas = c.datas.map((d, i) => `<tr><td>${d}</td><td>${pct(c.previsto[i])}</td><td>${real[i] == null ? '—' : pct(real[i])}</td></tr>`).join('');
    return `<svg class="curva" viewBox="0 0 ${W} ${H}" role="img" aria-label="Curva S ${a.nome}: previsto e realizado" data-area="${a.id}" data-fim="${fim}" data-w="${W}">${s}</svg>
      <div class="legenda"><span><i class="trac"></i>Previsto</span><span><i style="--cor:var(--${a.id})"></i>Realizado</span></div>
      <details class="tabela"><summary>Ver em tabela</summary><div class="rolagem"><table><thead><tr><th>Data</th><th>Previsto</th><th>Realizado</th></tr></thead><tbody>${linhas}</tbody></table></div></details>`;
  }

  const botoesZoom = () => `<div class="abas">
    <button data-zoom="hoje" class="${zoom === 'hoje' ? 'on' : ''}">Até agora</button>
    <button data-zoom="tudo" class="${zoom === 'tudo' ? 'on' : ''}">Parada toda</button></div>`;

  function linhaEq(e, direita) {
    return `<div class="linha"><i class="pt ${e.area.id}" title="${e.area.nome}"></i><b>${esc(e.tag)}</b><span>${esc(e.tarefas[0].t)}</span><em>${direita}</em></div>`;
  }

  function telaGeral(eqs) {
    const areas = dados.areas, hh = areas.reduce((s, a) => s + a.hh, 0);
    const real = areas.reduce((s, a) => s + a.hh * a.pct, 0) / (hh || 1);
    const prev = areas.reduce((s, a) => s + a.hh * previstoHoje(a), 0) / (hh || 1);
    const d = real - prev;
    const n = k => eqs.filter(e => situacao(e) === k).length;
    const t = hoje().data, ini = new Date(2026, 11, 8), fim = new Date(2027, 1, 10);
    const total = Math.round((fim - ini) / 864e5) + 1, dia = Math.min(total, Math.max(0, Math.round((t - ini) / 864e5) + 1));
    const andamento = eqs.filter(e => situacao(e) === 'and').sort((a, b) => b.pct - a.pct);
    const parados = eqs.filter(e => situacao(e) === 'nao' && e.hh > 0).sort((a, b) => b.hh - a.hh);
    const fa = $('fArea').value; if (fa) areaCurva = fa;
    const a = areas.find(x => x.id === areaCurva);
    return `<div class="rotulo">Avanço físico · ponderado por HH</div>
    <div class="kpis">
      ${kpi('Avanço geral', pct(real), `previsto hoje ${pct(prev)}<br>${desvio(d)}`)}
      ${areas.map(kpiArea).join('')}
      ${kpi('Dia da parada', dia + ' / ' + total, (total - dia) + ' dias até 10/02', 'roxo')}
    </div>
    <div class="rotulo">Equipamentos e frentes</div>
    <div class="kpis">
      ${kpi('Concluídos', n('ok'), 'de ' + eqs.length + ' frentes', 'bom')}
      ${kpi('Em andamento', n('and'), 'com avanço lançado', 'ele')}
      ${kpi('Não iniciados', n('nao'), 'sem avanço lançado', 'alerta')}
      ${kpi('HH total', fmt(hh, 0), 'disponível ' + fmt(areas.reduce((s, x) => s + (x.hhDisp || 0), 0), 0) + ' HH')}
    </div>
    <div class="grade">
      <section class="painel largo"><header><h3>Curva S</h3>
        <div class="abas">${areas.map(x => `<button data-curva="${x.id}" class="${x.id === areaCurva ? 'on' : ''}">${x.nome}</button>`).join('')}</div></header>
        ${botoesZoom()}${graficoCurva(a)}</section>
      <section class="painel"><header><h3>Realizado × previsto para hoje</h3></header>
        <div class="comp">${areas.map(x => `<div class="comp-l"><div><b>${x.nome}</b><span>${pct(x.pct)} de ${pct(previstoHoje(x))} previstos</span></div>
          <div class="trilho ${x.id}"><b style="width:${Math.min(100, x.pct)}%"></b><u style="left:${Math.min(100, previstoHoje(x))}%"></u></div></div>`).join('')}</div>
        <p class="nota">A barra vai de 0 a 100%. O traço vermelho marca onde a curva prevista está hoje.</p></section>
      <section class="painel"><header><h3>Acontecendo agora</h3></header>
        <div class="lista">${andamento.slice(0, 8).map(e => linhaEq(e, pct(e.pct))).join('') || '<p class="vazio">Nenhuma frente em andamento com esses filtros.</p>'}</div></section>
      <section class="painel"><header><h3>Precisa de atenção</h3></header>
        <div class="lista">${parados.slice(0, 8).map(e => linhaEq(e, fmt(e.hh, 0) + ' HH')).join('') || '<p class="vazio">Nada pendente de início com esses filtros.</p>'}</div>
        <p class="nota">Frentes ainda não iniciadas, da maior carga de HH para a menor.</p></section>
    </div>`;
  }

  function telaCurvas() {
    const fa = $('fArea').value;
    return `<div style="margin-top:4px">${botoesZoom()}</div><div class="grade" style="grid-template-columns:1fr">
      ${dados.areas.filter(a => !fa || a.id === fa).map(a => `<section class="painel"><header><h3>${a.nome}</h3></header>
        <div class="kpis" style="margin-bottom:10px">${kpiArea(a)}${kpi('HH total', fmt(a.hh, 0), 'disponível ' + fmt(a.hhDisp, 0) + ' HH · ' + fmt(a.dias, 0) + ' dias', a.id)}</div>
        ${graficoCurva(a)}</section>`).join('')}</div>`;
  }

  function telaArea(id, eqs) {
    const a = dados.areas.find(x => x.id === id);
    const abertos = new Set([...document.querySelectorAll('.eq[open]')].map(e => e.dataset.k));
    return `<div class="kpis">${kpiArea(a)}
      ${kpi('HH total', fmt(a.hh, 0), 'disponível ' + fmt(a.hhDisp, 0) + ' HH', id)}
      ${kpi('Frentes', eqs.length, eqs.filter(e => situacao(e) === 'ok').length + ' concluídas', id)}
      ${kpi('Em andamento', eqs.filter(e => situacao(e) === 'and').length, 'com avanço lançado', id)}</div>
    <div class="eqs">${eqs.map((e, i) => { const k = id + '|' + e.tag + '|' + i; return `<details class="eq ${id}" data-k="${esc(k)}" ${abertos.has(k) ? 'open' : ''}>
      <summary><b>${esc(e.tag)}<small>${esc(e.setor)}</small></b><div class="trilho"><b style="width:${Math.min(100, e.pct)}%"></b></div>
      <span class="pct">${pct(e.pct)}<small>${fmt(e.hh)} HH</small></span></summary>
      <ul>${e.tarefas.map(t => `<li class="${t.p >= 99.9 ? 'feito' : ''}"><span>${esc(t.t)}</span><span>${fmt(t.p, 0)}%</span></li>`).join('')}</ul></details>`; }).join('') || '<p class="vazio">Nenhum equipamento com esses filtros.</p>'}</div>`;
  }

  function desenhar() {
    const v = vista();
    $('titulo').textContent = NOMES[v];
    document.querySelectorAll('#menu a, #navCel a').forEach(a => a.classList.toggle('ativo', a.dataset.v === v));
    $('fArea').parentElement.hidden = !['geral', 'curvas'].includes(v);
    $('fSetor').parentElement.hidden = $('fSit').parentElement.hidden = v === 'curvas';
    // No celular os filtros ficam recolhidos: o botão avisa quantos estão valendo nesta tela.
    const ligados = ['fArea', 'fSetor', 'fSit'].filter(id => $(id).value && !$(id).parentElement.hidden).length;
    $('nFiltros').textContent = ligados ? ` (${ligados})` : '';
    $('btnFiltros').classList.toggle('ligado', ligados > 0);
    $('dica').hidden = true;
    if (!dados) return;
    for (const a of dados.areas) $('m-' + a.id).textContent = pct(a.pct);
    const eqs = equipamentos();
    $('conteudo').innerHTML = v === 'geral' ? telaGeral(eqs) : v === 'curvas' ? telaCurvas() : telaArea(v, eqs);
    info();
  }

  function info() {
    if (!ultima) return;
    const min = Math.floor((Date.now() - ultima) / 60e3);
    const hora = new Date(ultima).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    $('info').textContent = `Dados das ${hora} · ${min < 1 ? 'atualizado agora' : 'atualizado há ' + min + ' min'} · atualiza sozinho a cada hora`;
  }

  function mover(ev) {
    const svg = ev.target.closest && ev.target.closest('svg.curva');
    document.querySelectorAll('.mira').forEach(m => m.setAttribute('visibility', 'hidden'));
    if (!svg || !dados) { $('dica').hidden = true; return; }
    const a = dados.areas.find(x => x.id === svg.dataset.area), fim = +svg.dataset.fim;
    const W = +svg.dataset.w, r = svg.getBoundingClientRect(), px = (ev.clientX - r.left) / r.width * W;
    const i = Math.max(0, Math.min(fim, Math.round((px - 38) / (W - 52) * fim)));
    const m = svg.querySelector('.mira'), mx = 38 + (W - 52) * i / Math.max(fim, 1);
    m.setAttribute('x1', mx); m.setAttribute('x2', mx); m.setAttribute('visibility', 'visible');
    let real = a.curva.realizado[i];
    if (a.curva.datas[i] === hoje().ddmm) real = a.pct;
    const d = $('dica');
    d.innerHTML = `<b>${a.curva.datas[i]}</b><br>Previsto: ${pct(a.curva.previsto[i])}<br>Realizado: ${real == null ? '—' : pct(real)}`;
    d.hidden = false;
    d.style.left = Math.min(ev.clientX + 14, innerWidth - d.offsetWidth - 8) + 'px';
    d.style.top = Math.max(50, ev.clientY - d.offsetHeight - 12) + 'px';
  }

  function menu(abrir) {
    $('lateral').classList.toggle('aberta', abrir);
    $('veu').classList.toggle('aberto', abrir);
  }
  function tema(t) {
    document.documentElement.dataset.tema = t;
    guarda.por('parada.tema', t);
  }

  document.addEventListener('pointermove', mover);
  document.addEventListener('pointerdown', mover);
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-curva],[data-zoom]');
    if (!b) return;
    if (b.dataset.curva) { areaCurva = b.dataset.curva; if ($('fArea').value) $('fArea').value = ''; }
    else zoom = b.dataset.zoom;
    desenhar();
  });
  ['fArea', 'fSetor', 'fSit'].forEach(id => $(id).addEventListener('change', desenhar));
  $('busca').addEventListener('input', () => {
    if ($('busca').value && ['geral', 'curvas'].includes(vista()) && dados) {
      const q = limpo($('busca').value);
      const com = dados.areas.find(a => a.equipamentos.some(e => limpo(e.tag).includes(q)));
      if (vista() === 'curvas' && com) location.hash = com.id;
    }
    desenhar();
  });
  let larguraTela = innerWidth, tRedim;
  addEventListener('resize', () => {
    if (innerWidth === larguraTela) return;
    larguraTela = innerWidth;
    clearTimeout(tRedim); tRedim = setTimeout(desenhar, 200);
  });
  addEventListener('hashchange', () => { menu(false); desenhar(); scrollTo(0, 0); });
  $('btnMenu').onclick = () => menu(!$('lateral').classList.contains('aberta'));
  $('veu').onclick = () => menu(false);
  $('btnAtualizar').onclick = buscar;
  $('btnTema').onclick = () => tema(document.documentElement.dataset.tema === 'escuro' ? 'claro' : 'escuro');
  $('btnSair').onclick = () => { guarda.tirar('parada.codigo'); location.reload(); };
  $('btnTopo').onclick = () => scrollTo({ top: 0, behavior: 'smooth' });
  $('btnTemaCel').onclick = $('btnTema').onclick;
  $('btnSairCel').onclick = $('btnSair').onclick;
  $('btnFiltros').onclick = () => $('btnFiltros').setAttribute('aria-expanded', document.body.classList.toggle('com-filtros'));
  $('btnBusca').onclick = () => {
    const aberta = document.body.classList.toggle('com-busca');
    $('btnBusca').setAttribute('aria-expanded', aberta);
    if (aberta) $('busca').focus();
    else if ($('busca').value) { $('busca').value = ''; desenhar(); }
  };
  addEventListener('scroll', () => $('btnTopo').classList.toggle('ver', scrollY > 300), { passive: true });
  $('formLogin').onsubmit = e => {
    e.preventDefault();
    if (!window.CONFIG.API_URL) {
      const u = $('inUrl').value.trim();
      if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(u)) return mostrarLogin('O endereço precisa ser do script.google.com e terminar em /exec.');
      guarda.por('parada.url', u);
    }
    guarda.por('parada.codigo', $('inCodigo').value.trim());
    $('inCodigo').value = '';
    buscar();
  };

  // Atualiza de hora em hora; ao voltar pra aba (celular bloqueado, etc.) confere se já venceu.
  setInterval(() => { info(); if (dados && Date.now() - ultima >= HORA) buscar(); }, 60e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && dados && Date.now() - ultima >= HORA) buscar(); });

  tema(guarda.ler('parada.tema') || 'claro');
  desenhar();
  buscar();
})();
