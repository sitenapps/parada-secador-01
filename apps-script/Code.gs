/**
 * API do painel "Parada Anual - Secador 01".
 * Lê a planilha (somente leitura) e devolve um JSON pro site, mediante código de acesso.
 *
 * 1. Cole o ID da planilha em PLANILHA_ID.
 * 2. Rode a função configurar() uma vez: ela autoriza e mostra o código de acesso no registro.
 * 3. Implantar > Nova implantação > App da Web | Executar como: Eu | Quem pode acessar: Qualquer pessoa.
 */
const PLANILHA_ID = 'COLE_AQUI_O_ID_DA_PLANILHA';

const AREAS = [
  { id: 'mec',  nome: 'Mecânica',    aba: 'MECÂNICA - 01',    curva: 'CURVA S - Mecânica - 01',
    c: { tag: 2, tarefa: 5, pct: 6, hhBloco: 14, concl: 21, horas: 11 } },
  { id: 'ele',  nome: 'Elétrica',    aba: 'ELÉTRICA - 01',    curva: 'CURVA S - ELÉTRICA - 01',
    c: { tag: 2, tarefa: 5, pct: 6, hhBloco: 14, concl: 21, horas: 11 } },
  { id: 'cald', nome: 'Caldeiraria', aba: 'CALDEIRARIA - 01', curva: 'CURVA S - Caldeiraria - 01',
    c: { tag: 2, tarefa: 3, pct: 4, hhTarefa: 9, concl: 15, horas: 8 } }
];

function configurar() {
  const p = PropertiesService.getScriptProperties();
  let k = p.getProperty('CODIGO');
  if (!k) {
    k = Utilities.getUuid().replace(/-/g, '').slice(0, 10);
    p.setProperty('CODIGO', k);
  }
  SpreadsheetApp.openById(PLANILHA_ID).getName();
  Logger.log('Código de acesso do painel: ' + k);
}

function trocarCodigo() {
  PropertiesService.getScriptProperties().deleteProperty('CODIGO');
  configurar();
}

function doPost(e) {
  let out;
  try {
    const req = JSON.parse(e.postData.contents);
    const k = PropertiesService.getScriptProperties().getProperty('CODIGO');
    if (!k || String(req.k || '') !== k) {
      out = { erro: 'codigo' };
    } else {
      const ss = SpreadsheetApp.openById(PLANILHA_ID);
      out = montar_(function (nome) {
        const sh = ss.getSheetByName(nome);
        if (!sh) throw new Error('Aba não encontrada: ' + nome);
        return sh.getDataRange().getDisplayValues();
      });
    }
  } catch (err) {
    out = { erro: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

function num_(v) {
  const s = String(v == null ? '' : v).replace('%', '').replace(/\s/g, '').replace(/\./g, '').replace(',', '.');
  if (!s) return null;
  const n = parseFloat(s);
  return isNaN(n) ? null : n;
}

function lerArea_(a, v) {
  const c = a.c;
  const txt = function (x) { return String(x == null ? '' : x).replace(/\s+/g, ' ').trim(); };
  const out = { id: a.id, nome: a.nome, hh: 0, hhDisp: null, dias: null, pct: 0, equipamentos: [] };

  let fim = v.length;
  for (let i = 2; i < v.length; i++) {
    const j = v[i].findIndex(function (x) { return /HH TOTAL\s*=/.test(String(x)); });
    if (j < 0) continue;
    fim = i;
    const resto = v[i].slice(j + 1);
    out.hh = num_(resto.find(function (x) { return txt(x) && !/%/.test(x); })) || 0;
    out.pct = num_(resto.find(function (x) { return /%/.test(x); })) || 0;
    for (let r = i + 1; r < Math.min(v.length, i + 12); r++) {
      const linha = v[r];
      const d = linha.findIndex(function (x) { return /HH DISPON/.test(String(x)); });
      const t = linha.findIndex(function (x) { return /DIAS DE TRAB/.test(String(x)); });
      if (d >= 0) out.hhDisp = num_(linha.slice(d + 1).find(function (x) { return txt(x); }));
      if (t >= 0) out.dias = num_(linha.slice(t + 1).find(function (x) { return txt(x); }));
    }
    break;
  }

  let eq = null;
  for (let i = 2; i < fim; i++) {
    const l = v[i];
    const tag = txt(l[c.tag]);
    if (tag) {
      eq = { tag: tag, setor: txt(l[1]), hh: 0, pct: null, tarefas: [] };
      if (c.hhBloco != null) {
        eq.hh = num_(l[c.hhBloco]) || 0;
        eq.pct = num_(l[c.concl]);
      }
      out.equipamentos.push(eq);
    }
    if (!eq) continue;
    const t = txt(l[c.tarefa]);
    if (!t) continue;
    const task = { t: t, p: num_(l[c.pct]) || 0, h: num_(l[c.horas]) || 0 };
    if (c.hhTarefa != null) {
      task.hh = num_(l[c.hhTarefa]) || 0;
      eq.hh += task.hh;
    }
    eq.tarefas.push(task);
  }

  out.equipamentos.forEach(function (e) {
    if (e.pct == null) {
      const n = e.tarefas.length;
      if (e.hh > 0) {
        e.pct = e.tarefas.reduce(function (s, t) { return s + t.p * (t.hh || 0); }, 0) / e.hh;
      } else {
        e.pct = n ? e.tarefas.reduce(function (s, t) { return s + t.p; }, 0) / n : 0;
      }
    }
    e.pct = Math.round(e.pct * 10) / 10;
  });
  out.equipamentos = out.equipamentos.filter(function (e) { return e.tarefas.length; });
  return out;
}

function lerCurva_(v) {
  const curva = { datas: [], previsto: [], realizado: [] };
  for (let i = 0; i < Math.min(v.length, 40); i++) {
    const j = v[i].findIndex(function (x) { return String(x).trim() === 'PREVISTO'; });
    if (j < 0 || i === 0) continue;
    const datas = v[i - 1];
    if (!/^\d{2}\/\d{2}$/.test(String(datas[j + 1]).trim())) continue;
    for (let k = j + 1; k < datas.length && /^\d{2}\/\d{2}$/.test(String(datas[k]).trim()); k++) {
      curva.datas.push(String(datas[k]).trim());
      curva.previsto.push(num_(v[i][k]));
      curva.realizado.push(v[i + 1] ? num_(v[i + 1][k]) : null);
    }
    break;
  }
  return curva;
}

function montar_(ler) {
  return {
    geradoEm: new Date().toISOString(),
    areas: AREAS.map(function (a) {
      const area = lerArea_(a, ler(a.aba));
      area.curva = lerCurva_(ler(a.curva));
      return area;
    })
  };
}
