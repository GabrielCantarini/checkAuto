const express = require("express");
const router = express.Router();
const moment = require("moment");
const { Op } = require("sequelize");

const Checklist = require("../Models/Checklist");
const Motorista = require("../Models/Motorista");
const DiaSemana = require("../Models/DiaSemana");
const Veiculo = require("../Models/Veiculo");
const VerificaFiscal = require("../Middleware/LoginFiscal"); // seu middleware fiscal

// =======================================================
// Helpers
// =======================================================
function setNoCache(res) {
  if (res.headersSent) return;
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "-1");
}

function isJustified(check) {
  return !!(check?.justificativa && String(check.justificativa).trim() !== "");
}

/**
 * allowed=false:
 *  - sem checklist => "na"
 *  - com checklist => "extra"
 * allowed=true:
 *  - sem checklist => "pending"
 *  - status true => "complete"
 *  - justificativa => "justified"
 *  - resto => "pending"
 */
function resolveStatus(check, allowed) {
  if (!allowed) {
    if (!check) return "na";
    return "extra";
  }

  if (!check) return "pending";
  if (check.status === true) return "complete";
  if (isJustified(check)) return "justified";
  return "pending";
}

function statusLabelForUI(kind) {
  if (kind === "complete") return { text: "OK", color: "green" };
  if (kind === "justified") return { text: "JUST", color: "yellow" };
  if (kind === "pending") return { text: "PEND", color: "red" };
  if (kind === "extra") return { text: "EXTRA", color: "indigo" };
  return { text: "N/A", color: "gray" };
}

/** Retorna true/false se aquele dia é obrigatório para o motorista */
function isAllowedByDiaSemana(diaSemanaRow, dateISO) {
  // se não tem config => nada obrigatório
  if (!diaSemanaRow) return false;

  const d = new Date(dateISO + "T12:00:00");
  const dow = d.getDay(); // 0 dom .. 6 sab

  switch (dow) {
    case 0: return !!diaSemanaRow.domingo;
    case 1: return !!diaSemanaRow.segunda;
    case 2: return !!diaSemanaRow.terca;
    case 3: return !!diaSemanaRow.quarta;
    case 4: return !!diaSemanaRow.quinta;
    case 5: return !!diaSemanaRow.sexta;
    case 6: return !!diaSemanaRow.sabado;
    default: return false;
  }
}

async function getDiaSemanaMap() {
  const rows = await DiaSemana.findAll();
  const map = new Map(); // motoristaId -> row
  for (const r of rows) map.set(r.idMotorista, r);
  return map;
}

function makeChecklistIndex(checklists) {
  // key: `${idMotorista}__${YYYY-MM-DD}`
  const idx = new Map();
  for (const c of checklists) {
    idx.set(`${c.idMotorista}__${c.dataChecklist}`, c);
  }
  return idx;
}

// =======================================================
// ✅ Alias: /date => /week (pra não quebrar seu sidebar)
// =======================================================
router.get("/date", VerificaFiscal, (req, res) => {
  const dateISO = req.query.date;
  if (dateISO) return res.redirect(`/week?date=${dateISO}`);
  return res.redirect(`/week`);
});

// =======================================================
// ✅ DAILY: /daily?date=YYYY-MM-DD
// =======================================================
router.get("/daily", VerificaFiscal, async (req, res) => {
  try {
    setNoCache(res);

    let dateISO = req.query.date;
    if (!dateISO) {
      dateISO = moment().format("YYYY-MM-DD");
      return res.redirect(`/daily?date=${dateISO}`);
    }

    const diaSemanaMap = await getDiaSemanaMap();

    const motoristas = await Motorista.findAll({
      attributes: ["id", "nomeCompleto", "telefone", "email", "cargo", "filial"],
      order: [["nomeCompleto", "ASC"]],
    });

    const checks = await Checklist.findAll({
      where: { dataChecklist: dateISO },
      attributes: ["id", "dataChecklist", "status", "justificativa", "idMotorista"],
    });

    const idx = makeChecklistIndex(checks);

    const rows = [];
    const stats = {
      esperado: 0,
      completos: 0,
      justificados: 0,
      pendentes: 0,
      extra: 0,
      na: 0,
    };

    for (const m of motoristas) {
      const ds = diaSemanaMap.get(m.id) || null;
      const allowed = isAllowedByDiaSemana(ds, dateISO);

      const check = idx.get(`${m.id}__${dateISO}`) || null;
      const kind = resolveStatus(check, allowed);

      if (allowed) stats.esperado++;

      if (kind === "complete") stats.completos++;
      else if (kind === "justified") stats.justificados++;
      else if (kind === "pending") stats.pendentes++;
      else if (kind === "extra") stats.extra++;
      else stats.na++;

      rows.push({
        idMotorista: m.id,

        // ✅ o EJS espera isso direto:
        nomeCompleto: m.nomeCompleto,
        email: m.email || "Não informado",
        telefone: m.telefone || "Não informado",
        filial: m.filial || "Não informado",
        cargo: m.cargo || "Não informado",

        allowed,
        kind,

        // ✅ o EJS usa r.checklist?.id e r.checklist?.justificativa
        checklist: check
          ? {
              id: check.id,
              justificativa: check.justificativa || null,
              status: check.status,
              dataChecklist: check.dataChecklist,
            }
          : null,
      });
    }

    const feitos = stats.completos + stats.justificados;
    const taxaConclusao = stats.esperado > 0 ? Math.round((feitos / stats.esperado) * 100) : 0;

    return res.render("fiscal-daily", {
      dateISO,
      dateBR: moment(dateISO).format("DD/MM/YYYY"),
      dayName: moment(dateISO).format("dddd"),
      rows,
      stats: { ...stats, feitos, taxaConclusao },
    });
  } catch (err) {
    console.error("❌ daily:", err);
    return res.status(500).send("Erro ao carregar visão diária.");
  }
});

// =======================================================
// ✅ WEEKLY: /week?date=YYYY-MM-DD
// - Mostra 7 dias (ISO week: segunda -> domingo)
// - Status por dia depende do DiaSemana daquele motorista
// =======================================================
router.get("/week", VerificaFiscal, async (req, res) => {
  try {
    setNoCache(res);

    let selectedISO = req.query.date;
    if (!selectedISO) {
      selectedISO = moment().format("YYYY-MM-DD");
      return res.redirect(`/week?date=${selectedISO}`);
    }

    const start = moment(selectedISO, "YYYY-MM-DD").startOf("isoWeek");
    const end = moment(selectedISO, "YYYY-MM-DD").endOf("isoWeek");

    const weekDays = [];
    for (let i = 0; i < 7; i++) {
      const d = moment(start).add(i, "days");
      weekDays.push({
        iso: d.format("YYYY-MM-DD"),
        br: d.format("DD/MM"),
        name: d.format("ddd"),
      });
    }

    const diaSemanaMap = await getDiaSemanaMap();

    const motoristas = await Motorista.findAll({
      attributes: ["id", "nomeCompleto", "telefone", "email", "cargo", "filial"],
      order: [["nomeCompleto", "ASC"]],
    });

    const checks = await Checklist.findAll({
      where: {
        dataChecklist: { [Op.between]: [start.format("YYYY-MM-DD"), end.format("YYYY-MM-DD")] },
      },
      attributes: ["id", "dataChecklist", "status", "justificativa", "idMotorista"],
    });

    const idx = makeChecklistIndex(checks);

    const stats = {
      expected: 0,
      completos: 0,
      justificados: 0,
      pendentes: 0,
      extras: 0,
      na: 0,
    };

    const rows = motoristas.map((m) => {
      const ds = diaSemanaMap.get(m.id) || null;
      const days = {};

      for (const d of weekDays) {
        const allowed = isAllowedByDiaSemana(ds, d.iso);
        const check = idx.get(`${m.id}__${d.iso}`) || null;
        const kind = resolveStatus(check, allowed);

        if (allowed) stats.expected++;
        if (kind === "complete") stats.completos++;
        else if (kind === "justified") stats.justificados++;
        else if (kind === "pending") stats.pendentes++;
        else if (kind === "extra") stats.extras++;
        else stats.na++;

        days[d.iso] = {
          allowed,
          kind,
          checklistId: check?.id || null,
          justificativa: check?.justificativa || null,
        };
      }

      return {
        idMotorista: m.id,
        nomeCompleto: m.nomeCompleto,
        email: m.email || "Não informado",
        telefone: m.telefone || "Não informado",
        cargo: m.cargo || "Não informado",
        filial: m.filial || "Não informado",
        days,
      };
    });

    const feitos = stats.completos + stats.justificados;
    const taxa = stats.expected > 0 ? Math.round((feitos / stats.expected) * 100) : 0;

    return res.render("fiscal-weekly", {
      selectedISO,
      weekStartISO: start.format("YYYY-MM-DD"),
      weekEndISO: end.format("YYYY-MM-DD"),
      weekStartBR: start.format("DD/MM/YYYY"),
      weekEndBR: end.format("DD/MM/YYYY"),
      weekDays,
      rows,
      stats: { ...stats, feitos, taxa },
      helpers: { statusLabelForUI },
    });
  } catch (err) {
    console.error("❌ week:", err);
    return res.status(500).send("Erro ao carregar visão semanal.");
  }
});

// =======================================================
// ✅ MONTHLY: /monthly?month=YYYY-MM
// - Estatística por motorista: esperado = dias marcados como 1 no mês
// - pendente só em dias marcados como 1
// =======================================================
router.get("/monthly", VerificaFiscal, async (req, res) => {
  try {
    setNoCache(res);

    let mesAno = req.query.month;
    if (!mesAno) {
      mesAno = moment().format("YYYY-MM");
      return res.redirect(`/monthly?month=${mesAno}`);
    }

    const [ano, mes] = mesAno.split("-");
    const primeiroDia = moment(`${ano}-${mes}-01`).startOf("month");
    const ultimoDia = moment(`${ano}-${mes}-01`).endOf("month");

    const diaSemanaMap = await getDiaSemanaMap();

    const motoristas = await Motorista.findAll({
      attributes: ["id", "nomeCompleto", "telefone", "email", "cargo", "filial", "CPF"],
      order: [["nomeCompleto", "ASC"]],
    });

    const checks = await Checklist.findAll({
      where: {
        dataChecklist: { [Op.between]: [primeiroDia.format("YYYY-MM-DD"), ultimoDia.format("YYYY-MM-DD")] },
      },
      attributes: ["id", "dataChecklist", "status", "justificativa", "idMotorista"],
    });

    const idx = makeChecklistIndex(checks);

    // -------- calendarDays (resumo diário do mês) --------
    const calendarDays = [];
    const lastDay = ultimoDia.date();

    // pré-cria lista de dates do mês
    const monthDates = Array.from({ length: lastDay }, (_, i) =>
      moment(primeiroDia).add(i, "days").format("YYYY-MM-DD")
    );

    // para cada dia: total esperado = qtd de motoristas allowed naquele dia
    for (const iso of monthDates) {
      let expected = 0, completos = 0, justificados = 0, pendentes = 0, extras = 0;

      for (const m of motoristas) {
        const ds = diaSemanaMap.get(m.id) || null;
        const allowed = isAllowedByDiaSemana(ds, iso);
        const check = idx.get(`${m.id}__${iso}`) || null;
        const kind = resolveStatus(check, allowed);

        if (allowed) expected++;
        if (kind === "complete") completos++;
        else if (kind === "justified") justificados++;
        else if (kind === "pending") pendentes++;
        else if (kind === "extra") extras++;
      }

      const dayNumber = moment(iso).date();
      calendarDays.push({
        iso,
        dayNumber,
        total: expected,          // importante: total esperado
        completos,
        parciais: justificados,   // você usava "parciais" no card. aqui vamos usar justificados como "parciais"
        pendentes,
        extras,
      });
    }

    // -------- dados por motorista --------
    const dadosMotoristas = motoristas.map((m) => {
      const ds = diaSemanaMap.get(m.id) || null;

      let expected = 0;
      let completos = 0;
      let justificados = 0;
      let pendentes = 0;
      let extras = 0;
      let na = 0;

      const ultimos = [];

      for (const iso of monthDates) {
        const allowed = isAllowedByDiaSemana(ds, iso);
        const check = idx.get(`${m.id}__${iso}`) || null;
        const kind = resolveStatus(check, allowed);

        if (allowed) expected++;
        if (kind === "complete") completos++;
        else if (kind === "justified") justificados++;
        else if (kind === "pending") pendentes++;
        else if (kind === "extra") extras++;
        else na++;

        // últimos checklists (qualquer dia que tenha checklist)
        if (check) {
          ultimos.push({
            id: check.id,
            diaNumero: moment(iso).date(),
            dataInicio: moment(iso).format("DD/MM"),
            status: kind === "complete" ? "completo" : (kind === "justified" ? "parcial" : (kind === "extra" ? "extra" : "pendente")),
          });
        }
      }

      ultimos.sort((a, b) => b.diaNumero - a.diaNumero);
      const ultimosTop = ultimos.slice(0, 5);

      const feitos = completos + justificados;
      const taxaConclusao = expected > 0 ? Math.round((feitos / expected) * 100) : 0;

      return {
        id: m.id,
        nomeCompleto: m.nomeCompleto,
        email: m.email || "Não informado",
        telefone: m.telefone || "Não informado",
        cargo: m.cargo || "Não informado",
        filial: m.filial || "Não informado",
        cpf: m.CPF || "Não informado",

        esperado: expected,
        totalChecklists: expected,  // pra manter compat com seu layout (total esperado)
        completos,
        parciais: justificados,     // pra manter nome antigo no EJS
        pendentes,
        extras,
        na,

        taxaConclusao,
        performance: taxaConclusao >= 80 ? "excelente" : taxaConclusao >= 60 ? "boa" : taxaConclusao >= 40 ? "regular" : "baixa",

        ultimosChecklists: ultimosTop,
      };
    });

    // -------- stats gerais (baseado em esperado) --------
    const totalEsperado = dadosMotoristas.reduce((a, b) => a + (b.esperado || 0), 0);
    const totalCompletos = dadosMotoristas.reduce((a, b) => a + (b.completos || 0), 0);
    const totalJustificados = dadosMotoristas.reduce((a, b) => a + (b.parciais || 0), 0);
    const totalPendentes = dadosMotoristas.reduce((a, b) => a + (b.pendentes || 0), 0);

    const taxaGeral = totalEsperado > 0 ? Math.round(((totalCompletos + totalJustificados) / totalEsperado) * 100) : 0;

    const statsGerais = {
      totalMotoristas: motoristas.length,
      totalChecklists: totalEsperado,    // esperado do mês
      totalCompletos,
      totalParciais: totalJustificados,
      totalPendentes,
      taxaGeralConclusao: taxaGeral,
    };

    const topPerformers = dadosMotoristas
      .filter((m) => (m.esperado || 0) > 0)
      .sort((a, b) => b.taxaConclusao - a.taxaConclusao)
      .slice(0, 5);

    const precisamAtencao = dadosMotoristas
      .filter((m) => (m.esperado || 0) > 0 && m.taxaConclusao < 60)
      .sort((a, b) => a.taxaConclusao - b.taxaConclusao)
      .slice(0, 5);

    return res.render("fiscal-monthly", {
      motoristas: dadosMotoristas,
      mesAno,
      mesNome: moment(`${ano}-${mes}-01`).format("MMMM [de] YYYY"),
      stats: statsGerais,
      topPerformers,
      precisamAtencao,
      primeiroDia: primeiroDia.format("DD/MM/YYYY"),
      ultimoDia: ultimoDia.format("DD/MM/YYYY"),
      calendarDays,
    });
  } catch (err) {
    console.error("❌ monthly:", err);
    return res.status(500).send("Erro ao carregar visão mensal.");
  }
});

// =======================================================
// ✅ DETALHE: /detalhe/:id
// =======================================================
router.get("/detalhe/:id", VerificaFiscal, async (req, res) => {
  try {
    setNoCache(res);

    const id = req.params.id;

    const checklist = await Checklist.findByPk(id, {
      include: [
        {
          model: Motorista,
          as: "motorista",
          attributes: ["id", "nomeCompleto", "telefone", "email", "cargo", "filial"],
          include: [{ model: DiaSemana, as: "permissoesDias" }], // ✅ pega permissões
        },
        { model: Veiculo, as: "veiculo" },
      ],
    });

    if (!checklist) {
      return res.status(404).render("fiscal-detalhe", {
        checklist: null,
        motorista: null,
        veiculo: null,
        allowed: false,
        kind: "na",
        error: "Checklist não encontrado.",
      });
    }

    const motorista = checklist.motorista || null;
    const veiculo = checklist.veiculo || null;

    const permissoes = motorista?.permissoesDias || null;
    const dateISO = checklist.dataChecklist; // DATEONLY -> "YYYY-MM-DD"

    const allowed = isAllowedByDiaSemana(permissoes, dateISO);

    // ✅ status verdadeiro respeitando permissões
    const kind = resolveStatus(checklist, allowed); // complete/justified/pending/extra/na

    return res.render("fiscal-detalhe", {
      checklist,
      motorista,
      veiculo,
      allowed,
      kind,
      error: null,
    });
  } catch (err) {
    console.error("❌ detalhe:", err);
    return res.status(500).send("Erro ao carregar detalhe.");
  }
});

// =======================================================
// ✅ MONTHLY DATA (AJAX): /monthly-data?month=YYYY-MM
// (Corrige seu EJS que chamava /monthly-data?month=...)
// =======================================================
router.get("/monthly-data", VerificaFiscal, async (req, res) => {
  try {
    const mesAno = req.query.month;
    if (!mesAno) return res.status(400).json({ error: "month=YYYY-MM é obrigatório" });

    const [ano, mes] = mesAno.split("-");
    const primeiroDia = moment(`${ano}-${mes}-01`).startOf("month");
    const ultimoDia = moment(`${ano}-${mes}-01`).endOf("month");
    const lastDay = ultimoDia.date();

    const diaSemanaMap = await getDiaSemanaMap();

    const motoristas = await Motorista.findAll({
      attributes: ["id"],
    });

    const checks = await Checklist.findAll({
      where: {
        dataChecklist: { [Op.between]: [primeiroDia.format("YYYY-MM-DD"), ultimoDia.format("YYYY-MM-DD")] },
      },
      attributes: ["dataChecklist", "status", "justificativa", "idMotorista"],
    });

    const idx = makeChecklistIndex(checks);

    const dadosPorDia = {};
    for (let d = 1; d <= lastDay; d++) dadosPorDia[d] = { completos: 0, justificados: 0, pendentes: 0 };

    for (let d = 1; d <= lastDay; d++) {
      const iso = moment(primeiroDia).add(d - 1, "days").format("YYYY-MM-DD");

      for (const m of motoristas) {
        const ds = diaSemanaMap.get(m.id) || null;
        const allowed = isAllowedByDiaSemana(ds, iso);

        if (!allowed) continue; // só conta esperado

        const check = idx.get(`${m.id}__${iso}`) || null;
        const kind = resolveStatus(check, true);

        if (kind === "complete") dadosPorDia[d].completos++;
        else if (kind === "justified") dadosPorDia[d].justificados++;
        else dadosPorDia[d].pendentes++;
      }
    }

    const diasDoMes = Array.from({ length: lastDay }, (_, i) => i + 1);

    return res.json({
      labels: diasDoMes,
      datasets: [
        { label: "Completos", data: diasDoMes.map((d) => dadosPorDia[d].completos) },
        { label: "Justificados", data: diasDoMes.map((d) => dadosPorDia[d].justificados) },
        { label: "Pendentes", data: diasDoMes.map((d) => dadosPorDia[d].pendentes) },
      ],
    });
  } catch (err) {
    console.error("❌ monthly-data:", err);
    return res.status(500).json({ error: err.message });
  }
});

// =======================================================
// ✅ YEARLY: /yearly?year=YYYY
// - Baseado em esperado do DiaSemana, não em "ciclos"
// =======================================================
router.get("/yearly", VerificaFiscal, async (req, res) => {
  try {
    setNoCache(res);

    let ano = req.query.year;
    if (!ano) {
      ano = moment().format("YYYY");
      return res.redirect(`/yearly?year=${ano}`);
    }

    const start = moment(`${ano}-01-01`).startOf("year");
    const end = moment(`${ano}-12-31`).endOf("year");

    const diaSemanaMap = await getDiaSemanaMap();

    const motoristas = await Motorista.findAll({
      attributes: ["id", "nomeCompleto", "filial"],
      order: [["nomeCompleto", "ASC"]],
    });

    const checks = await Checklist.findAll({
      where: { dataChecklist: { [Op.between]: [start.format("YYYY-MM-DD"), end.format("YYYY-MM-DD")] } },
      attributes: ["id", "dataChecklist", "status", "justificativa", "idMotorista"],
    });

    const idx = makeChecklistIndex(checks);

    // dadosPorMes: esperado/ok/just/pend
    const dadosPorMes = {};
    for (let m = 1; m <= 12; m++) {
      const nomeMes = moment(`${ano}-${String(m).padStart(2, "0")}-01`).format("MMMM");
      dadosPorMes[m] = {
        nome: nomeMes,
        total: 0,           // esperado
        completos: 0,
        parciais: 0,        // justificados
        pendentes: 0,
        motoristasAtivos: new Set(),
        taxaConclusao: 0,
      };
    }

    // loop por dia do ano (simples e correto)
    const totalDays = end.diff(start, "days") + 1;
    for (let i = 0; i < totalDays; i++) {
      const iso = moment(start).add(i, "days").format("YYYY-MM-DD");
      const mesNum = moment(iso).month() + 1;

      for (const mot of motoristas) {
        const ds = diaSemanaMap.get(mot.id) || null;
        const allowed = isAllowedByDiaSemana(ds, iso);
        if (!allowed) continue;

        dadosPorMes[mesNum].total++;
        dadosPorMes[mesNum].motoristasAtivos.add(mot.id);

        const check = idx.get(`${mot.id}__${iso}`) || null;
        const kind = resolveStatus(check, true);

        if (kind === "complete") dadosPorMes[mesNum].completos++;
        else if (kind === "justified") dadosPorMes[mesNum].parciais++;
        else dadosPorMes[mesNum].pendentes++;
      }
    }

    for (let m = 1; m <= 12; m++) {
      const item = dadosPorMes[m];
      item.motoristasAtivos = item.motoristasAtivos.size;
      const feitos = item.completos + item.parciais;
      item.taxaConclusao = item.total > 0 ? Math.round((feitos / item.total) * 100) : 0;
    }

    const totalEsperado = Object.values(dadosPorMes).reduce((a, b) => a + b.total, 0);
    const totalCompletos = Object.values(dadosPorMes).reduce((a, b) => a + b.completos, 0);
    const totalParciais = Object.values(dadosPorMes).reduce((a, b) => a + b.parciais, 0);
    const totalPendentes = Object.values(dadosPorMes).reduce((a, b) => a + b.pendentes, 0);

    const taxaAnual = totalEsperado > 0 ? Math.round(((totalCompletos + totalParciais) / totalEsperado) * 100) : 0;

    // motoristas únicos que tinham ao menos 1 dia obrigatório no ano
    const motoristasUnicos = Object.values(dadosPorMes).reduce((set, m) => {
      // aqui não temos set de ids geral, mas dá pra estimar por meses ativos somados
      return set; // vamos preencher via yearly-data no gráfico, e no stats usar motoristas total
    }, new Set());

    // melhor mês
    const melhorMes = Object.values(dadosPorMes)
      .filter((m) => m.total > 0)
      .sort((a, b) => b.taxaConclusao - a.taxaConclusao)[0] || null;

    const stats = {
      totalChecklists: totalEsperado,
      totalCompletos,
      totalParciais,
      totalPendentes,
      taxaAnualConclusao: taxaAnual,
      motoristasUnicos: motoristas.length,
      melhorMes,
    };

    return res.render("fiscal-yearly", {
      ano,
      dadosPorMes,
      stats,

      // manter compat se seu EJS usa isso em algum lugar
      mesesArray: Object.values(dadosPorMes),
      tendencias: {
        crescimento: { tipo: "estavel", valor: 0 },
        consistencia: "moderada",
      },
      topMotoristasAno: [],
    });
  } catch (err) {
    console.error("❌ yearly:", err);
    return res.status(500).send("Erro ao carregar visão anual.");
  }
});

// =======================================================
// ✅ YEARLY DATA (AJAX): /yearly-data/:ano
// =======================================================
router.get("/yearly-data/:ano", VerificaFiscal, async (req, res) => {
  try {
    const ano = req.params.ano;

    const start = moment(`${ano}-01-01`).startOf("year");
    const end = moment(`${ano}-12-31`).endOf("year");

    const diaSemanaMap = await getDiaSemanaMap();

    const motoristas = await Motorista.findAll({ attributes: ["id"] });

    const checks = await Checklist.findAll({
      where: { dataChecklist: { [Op.between]: [start.format("YYYY-MM-DD"), end.format("YYYY-MM-DD")] } },
      attributes: ["dataChecklist", "status", "justificativa", "idMotorista"],
    });

    const idx = makeChecklistIndex(checks);

    const dadosPorMes = {};
    for (let m = 1; m <= 12; m++) dadosPorMes[m] = { completos: 0, justificados: 0, pendentes: 0, total: 0 };

    const totalDays = end.diff(start, "days") + 1;
    for (let i = 0; i < totalDays; i++) {
      const iso = moment(start).add(i, "days").format("YYYY-MM-DD");
      const mesNum = moment(iso).month() + 1;

      for (const mot of motoristas) {
        const ds = diaSemanaMap.get(mot.id) || null;
        const allowed = isAllowedByDiaSemana(ds, iso);
        if (!allowed) continue;

        dadosPorMes[mesNum].total++;

        const check = idx.get(`${mot.id}__${iso}`) || null;
        const kind = resolveStatus(check, true);

        if (kind === "complete") dadosPorMes[mesNum].completos++;
        else if (kind === "justified") dadosPorMes[mesNum].justificados++;
        else dadosPorMes[mesNum].pendentes++;
      }
    }

    const meses = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];

    return res.json({
      linha: {
        labels: meses,
        datasets: [
          { label: "Completos", data: Object.keys(dadosPorMes).map((m) => dadosPorMes[m].completos) },
          { label: "Justificados", data: Object.keys(dadosPorMes).map((m) => dadosPorMes[m].justificados) },
          { label: "Pendentes", data: Object.keys(dadosPorMes).map((m) => dadosPorMes[m].pendentes) },
        ],
      },
      pizza: {
        labels: ["Completos", "Justificados", "Pendentes"],
        datasets: [{
          data: [
            Object.values(dadosPorMes).reduce((a,b)=>a+b.completos,0),
            Object.values(dadosPorMes).reduce((a,b)=>a+b.justificados,0),
            Object.values(dadosPorMes).reduce((a,b)=>a+b.pendentes,0),
          ],
        }],
      },
      dadosBrutos: dadosPorMes,
    });
  } catch (err) {
    console.error("❌ yearly-data:", err);
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;