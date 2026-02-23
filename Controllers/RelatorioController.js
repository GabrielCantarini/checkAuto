// Controllers/RelatorioController.js
const express = require("express");
const router = express.Router();
const { Op } = require("sequelize");
const ExcelJS = require("exceljs");
const puppeteer = require("puppeteer");

const Checklist = require("../Models/Checklist");
const DiaSemana = require("../Models/DiaSemana");
const Veiculo = require("../Models/Veiculo");
const Motorista = require("../Models/Motorista");

const Login = require("../Middleware/Login");

// ============================
// Helpers
// ============================
function setNoCache(res) {
  if (res.headersSent) return;
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "-1");
}

function parseKm(value) {
  if (value == null) return null;
  const cleaned = String(value).trim().replace(/\./g, "").replace(",", ".");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function round2(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return null;
  return Math.round(x * 100) / 100;
}

function fmtBRL(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "";
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function fmtNum(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "";
  return v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// YYYY-MM-DD -> 0..6
function dow(dateISO) {
  const d = new Date(dateISO + "T12:00:00");
  return d.getDay();
}

function getDiaSemanaKey(dateISO) {
  const map = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
  return map[dow(dateISO)];
}

function addDaysISO(dateISO, add) {
  const d = new Date(dateISO + "T12:00:00");
  d.setDate(d.getDate() + add);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function diffDays(aISO, bISO) {
  const a = new Date(aISO + "T12:00:00").getTime();
  const b = new Date(bISO + "T12:00:00").getTime();
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

function normFuel(s) {
  const t = String(s || "").toLowerCase().trim();
  if (!t) return null;

  if (t.includes("gasolina")) return "gasolina";
  if (t.includes("etanol")) return "etanol";
  if (t.includes("diesel")) return "diesel";
  if (t.includes("gnv") || t.includes("gás") || t === "gas") return "gnv";
  if (t.includes("flex")) return "flex";

  // fallback: se o user digita algo diferente
  return "outros";
}

function getPrecoCombustivel(precos, fuelNorm) {
  const p = Number(precos?.[fuelNorm]);
  if (Number.isFinite(p) && p > 0) return p;

  const fallback = Number(precos?.unico);
  if (Number.isFinite(fallback) && fallback > 0) return fallback;

  return null;
}

/**
 * Autonomia correta:
 * - pega do VEÍCULO
 * - decide "estrada" se checklist.estrada === true, senão "cidade"
 * - decide coluna pelo tipo de combustível do CHECKLIST
 */
function getAutonomia(veiculo, fuelNorm, isEstrada) {
  if (!veiculo) return null;
  const estrada = Boolean(isEstrada);

  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  // flex: tenta gasolina, depois etanol
  if (fuelNorm === "flex") {
    const a =
      (estrada ? veiculo.autonomiaGasolinaEstrada : veiculo.autonomiaGasolina) ||
      (estrada ? veiculo.autonomiaEtanolEstrada : veiculo.autonomiaEtanol);
    return num(a);
  }

  if (fuelNorm === "gasolina") return num(estrada ? veiculo.autonomiaGasolinaEstrada : veiculo.autonomiaGasolina);
  if (fuelNorm === "etanol") return num(estrada ? veiculo.autonomiaEtanolEstrada : veiculo.autonomiaEtanol);
  if (fuelNorm === "diesel") return num(estrada ? veiculo.autonomiaDieselEstrada : veiculo.autonomiaDiesel);
  if (fuelNorm === "gnv") return num(estrada ? veiculo.autonomiaGasEstrada : veiculo.autonomiaGas);

  // outros -> tenta qualquer autonomia existente
  const any =
    (estrada ? veiculo.autonomiaGasolinaEstrada : veiculo.autonomiaGasolina) ||
    (estrada ? veiculo.autonomiaEtanolEstrada : veiculo.autonomiaEtanol) ||
    (estrada ? veiculo.autonomiaDieselEstrada : veiculo.autonomiaDiesel) ||
    (estrada ? veiculo.autonomiaGasEstrada : veiculo.autonomiaGas);

  return num(any);
}

/**
 * Conta se existe dia bloqueado no intervalo (prevISO -> curISO),
 * considerando:
 * - se o dia ANTERIOR é bloqueado => já conta
 * - se existe qualquer bloqueado ENTRE (exclusive)
 * - (opcional) se o dia atual é bloqueado (eu deixei ligado porque você quer ver o “pulo do gato” bem explícito)
 */
function hasBlockedInInterval(permissoesDias, prevISO, curISO) {
  if (!permissoesDias || !prevISO || !curISO) return false;

  const prevKey = getDiaSemanaKey(prevISO);
  const curKey = getDiaSemanaKey(curISO);

  const prevBlocked = !Boolean(permissoesDias[prevKey]);
  const curBlocked = !Boolean(permissoesDias[curKey]);

  const days = diffDays(prevISO, curISO);
  let betweenBlocked = false;

  // dias ENTRE (exclusive)
  for (let i = 1; i <= days - 1; i++) {
    const dISO = addDaysISO(prevISO, i);
    const k = getDiaSemanaKey(dISO);
    if (!Boolean(permissoesDias[k])) {
      betweenBlocked = true;
      break;
    }
  }

  return prevBlocked || betweenBlocked || curBlocked;
}

// ============================
// Builder do relatório (SEM selecionar veículo)
// ============================
async function buildRelatorioChecklist({ motoristaId, dataInicio, dataFim, precos }) {
  if (!dataInicio || !dataFim) throw new Error("dataInicio e dataFim são obrigatórios");

  // motoristaId pode ser "todos" ou número
  const isTodos = String(motoristaId || "todos") === "todos";
  const idMotoristaNum = isTodos ? null : Number(motoristaId);
  if (!isTodos && !Number.isFinite(idMotoristaNum)) throw new Error("motoristaId inválido");

  // valida preços (pelo menos 1 preço tem que existir)
  const hasAnyPrice =
    (Number(precos?.unico) > 0) ||
    (Number(precos?.gasolina) > 0) ||
    (Number(precos?.etanol) > 0) ||
    (Number(precos?.diesel) > 0) ||
    (Number(precos?.gnv) > 0);

  if (!hasAnyPrice) throw new Error("Informe preço (único) ou preços por combustível.");

  // permissões por motorista (map)
  const permissoesList = await DiaSemana.findAll({
    where: isTodos ? {} : { idMotorista: idMotoristaNum }
  });

  const permissoesMap = new Map();
  for (const p of permissoesList) {
    permissoesMap.set(Number(p.idMotorista), {
      domingo: !!p.domingo,
      segunda: !!p.segunda,
      terca: !!p.terca,
      quarta: !!p.quarta,
      quinta: !!p.quinta,
      sexta: !!p.sexta,
      sabado: !!p.sabado
    });
  }

  const where = {
    dataChecklist: { [Op.between]: [dataInicio, dataFim] }
  };
  if (!isTodos) where.idMotorista = idMotoristaNum;

  const checklists = await Checklist.findAll({
    where,
    include: [
      { model: Motorista, as: "motorista" },
      { model: Veiculo, as: "veiculo" }
    ],
    order: [
      ["idMotorista", "ASC"],
      ["idVeiculo", "ASC"],
      ["dataChecklist", "ASC"],
      ["id", "ASC"]
    ]
  });

  // Agrupa por motorista+veículo
  const grupos = new Map(); // key = `${idMotorista}__${idVeiculo}`
  for (const c of checklists) {
    const key = `${c.idMotorista}__${c.idVeiculo}`;
    if (!grupos.has(key)) grupos.set(key, []);
    grupos.get(key).push(c);
  }

  const gruposRel = [];
  let totaisGeral = {
    kmRodado: 0,
    kmFora: 0,
    litrosTotal: 0,
    custoTotal: 0,
    litrosFora: 0,
    custoFora: 0
  };

  for (const [key, arr] of grupos.entries()) {
    if (!arr.length) continue;

    const motorista = arr[0].motorista;
    const veiculo = arr[0].veiculo;

    const permissoesDias = permissoesMap.get(Number(arr[0].idMotorista)) || null;

    let lastKm = null;
    let lastDateISO = null;

    const linhas = [];

    for (const c of arr) {
      const dataISO = c.dataChecklist;
      const diaSemana = getDiaSemanaKey(dataISO);

      const kmAtual = parseKm(c.kilometragem);
      const kmAnteriorSalvo = parseKm(c.kilometragemAnterior);

      const kmAnterior = (kmAnteriorSalvo != null) ? kmAnteriorSalvo : lastKm;

      let kmRodado = null;
      if (kmAtual != null && kmAnterior != null) {
        kmRodado = kmAtual - kmAnterior;
        if (!Number.isFinite(kmRodado) || kmRodado < 0) kmRodado = null;
      }

      // 🚀 “pulo do gato”: se existe dia bloqueado no intervalo, marca kmRodado como fora
      const blockedInterval = (kmRodado != null && lastDateISO)
        ? hasBlockedInInterval(permissoesDias, lastDateISO, dataISO)
        : false;

      const kmFora = (kmRodado != null && blockedInterval) ? kmRodado : 0;

      // combustível vem do checklist
      const fuelRaw = c.tipoCombustivel;
      const fuelNorm = normFuel(fuelRaw);

      // rota decide autonomia
      const isEstrada = !!c.estrada; // se false -> cidade
      const autonomia = (kmRodado != null && fuelNorm)
        ? getAutonomia(veiculo, fuelNorm, isEstrada)
        : null;

      const preco = (fuelNorm)
        ? getPrecoCombustivel(precos, fuelNorm)
        : null;

      const litros = (kmRodado != null && autonomia != null) ? (kmRodado / autonomia) : null;
      const custo = (litros != null && preco != null) ? (litros * preco) : null;

      const litrosFora = (kmFora > 0 && autonomia != null) ? (kmFora / autonomia) : null;
      const custoFora = (litrosFora != null && preco != null) ? (litrosFora * preco) : null;

      linhas.push({
        data: dataISO,
        diaSemana,
        permitidoDia: permissoesDias ? !!permissoesDias[diaSemana] : null,

        status: !!c.status,
        justificativa: c.justificativa || null,

        estrada: !!c.estrada,
        cidade: !!c.cidade,

        km: kmAtual,
        kmAnterior,
        kmRodado: kmRodado != null ? round2(kmRodado) : null,

        temFora: kmFora > 0,
        kmFora: kmRodado != null ? round2(kmFora) : null,

        fuel: fuelRaw || null,
        fuelNorm: fuelNorm || null,

        autonomiaUsada: autonomia != null ? round2(autonomia) : null,
        precoUsado: preco != null ? round2(preco) : null,

        litros: litros != null ? round2(litros) : null,
        custo: custo != null ? round2(custo) : null,

        litrosFora: litrosFora != null ? round2(litrosFora) : null,
        custoFora: custoFora != null ? round2(custoFora) : null,

        observacao: c.observacao || null
      });

      if (kmAtual != null) lastKm = kmAtual;
      lastDateISO = dataISO;
    }

    const totais = linhas.reduce((acc, l) => {
      acc.kmRodado += Number(l.kmRodado || 0);
      acc.kmFora += Number(l.kmFora || 0);

      acc.litrosTotal += Number(l.litros || 0);
      acc.custoTotal += Number(l.custo || 0);

      acc.litrosFora += Number(l.litrosFora || 0);
      acc.custoFora += Number(l.custoFora || 0);
      return acc;
    }, { kmRodado: 0, kmFora: 0, litrosTotal: 0, custoTotal: 0, litrosFora: 0, custoFora: 0 });

    // arredonda
    for (const k2 of Object.keys(totais)) totais[k2] = round2(totais[k2]);

    // soma no geral
    for (const k2 of Object.keys(totaisGeral)) totaisGeral[k2] += Number(totais[k2] || 0);

    gruposRel.push({
      key,
      motorista: motorista ? {
        id: motorista.id,
        nomeCompleto: motorista.nomeCompleto,
        filial: motorista.filial,
        CPF: motorista.CPF,
        cargo: motorista.cargo
      } : { id: arr[0].idMotorista, nomeCompleto: "—" },
      veiculo: veiculo ? {
        id: veiculo.id,
        numeroPlaca: veiculo.numeroPlaca,
        marcaModelo: veiculo.marcaModelo,
        cor: veiculo.cor,
        tipoCombustivelVeiculo: veiculo.tipoCombustivel,

        autonomiaGasolina: veiculo.autonomiaGasolina,
        autonomiaGasolinaEstrada: veiculo.autonomiaGasolinaEstrada,
        autonomiaEtanol: veiculo.autonomiaEtanol,
        autonomiaEtanolEstrada: veiculo.autonomiaEtanolEstrada,
        autonomiaDiesel: veiculo.autonomiaDiesel,
        autonomiaDieselEstrada: veiculo.autonomiaDieselEstrada,
        autonomiaGas: veiculo.autonomiaGas,
        autonomiaGasEstrada: veiculo.autonomiaGasEstrada,
      } : { id: arr[0].idVeiculo, numeroPlaca: "—" },
      permissoesDias,
      linhas,
      totais
    });
  }

  // arredonda total geral
  for (const k2 of Object.keys(totaisGeral)) totaisGeral[k2] = round2(totaisGeral[k2]);

  // Ordena grupos por motorista e placa
  gruposRel.sort((a, b) => {
    const m = String(a.motorista.nomeCompleto || "").localeCompare(String(b.motorista.nomeCompleto || ""), "pt-BR");
    if (m !== 0) return m;
    return String(a.veiculo.numeroPlaca || "").localeCompare(String(b.veiculo.numeroPlaca || ""), "pt-BR");
  });

  return {
    filtros: {
      motoristaId: isTodos ? "todos" : idMotoristaNum,
      dataInicio,
      dataFim,
      precos: {
        unico: Number(precos?.unico) || null,
        gasolina: Number(precos?.gasolina) || null,
        etanol: Number(precos?.etanol) || null,
        diesel: Number(precos?.diesel) || null,
        gnv: Number(precos?.gnv) || null
      }
    },
    grupos: gruposRel,
    totaisGeral
  };
}

// ============================
// Rotas
// ============================

// Página
router.get("/relatorios/checklist", Login, async (req, res) => {
  try {
    setNoCache(res);

    const motoristas = await Motorista.findAll({
      attributes: ["id", "nomeCompleto", "filial"],
      order: [["nomeCompleto", "ASC"]],
    });

    return res.render("relatorios/relatorioChecklist", {
      motoristas,
      relatorio: null,
      message: null
    });
  } catch (err) {
    console.error("❌ GET /relatorios/checklist:", err);
    return res.status(500).send("Erro ao carregar a página do relatório.");
  }
});

// API JSON (pra página renderizar)
router.get("/api/relatorios/checklist", Login, async (req, res) => {
  try {
    setNoCache(res);

    const {
      motoristaId, // "todos" ou id
      dataInicio,
      dataFim,
      precoUnico,
      precoGasolina,
      precoEtanol,
      precoDiesel,
      precoGNV
    } = req.query;

    const relatorio = await buildRelatorioChecklist({
      motoristaId: motoristaId || "todos",
      dataInicio,
      dataFim,
      precos: {
        unico: precoUnico,
        gasolina: precoGasolina,
        etanol: precoEtanol,
        diesel: precoDiesel,
        gnv: precoGNV
      }
    });

    return res.json({ ok: true, relatorio });
  } catch (err) {
    console.error("❌ GET /api/relatorios/checklist:", err);
    return res.status(400).json({ ok: false, error: err.message || "Erro ao gerar relatório." });
  }
});

// Export Excel
router.get("/relatorios/checklist/excel", Login, async (req, res) => {
  try {
    setNoCache(res);

    const {
      motoristaId,
      dataInicio,
      dataFim,
      precoUnico,
      precoGasolina,
      precoEtanol,
      precoDiesel,
      precoGNV
    } = req.query;

    const relatorio = await buildRelatorioChecklist({
      motoristaId: motoristaId || "todos",
      dataInicio,
      dataFim,
      precos: {
        unico: precoUnico,
        gasolina: precoGasolina,
        etanol: precoEtanol,
        diesel: precoDiesel,
        gnv: precoGNV
      }
    });

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Relatório");

    ws.addRow(["RELATÓRIO CHECKLIST — USO FORA DE SERVIÇO"]);
    ws.addRow([`Período: ${dataInicio} até ${dataFim}`]);
    ws.addRow([
      `Motorista: ${String(motoristaId || "todos") === "todos" ? "TODOS" : motoristaId}`
    ]);
    ws.addRow([
      `Preços: Único=${precoUnico || "-"} | Gasolina=${precoGasolina || "-"} | Etanol=${precoEtanol || "-"} | Diesel=${precoDiesel || "-"} | GNV=${precoGNV || "-"}`
    ]);
    ws.addRow([]);

    // Resumo geral
    ws.addRow(["TOTAIS GERAIS"]);
    ws.addRow(["KM Rodado", relatorio.totaisGeral.kmRodado]);
    ws.addRow(["KM Fora", relatorio.totaisGeral.kmFora]);
    ws.addRow(["Litros Total", relatorio.totaisGeral.litrosTotal]);
    ws.addRow(["Custo Total", relatorio.totaisGeral.custoTotal]);
    ws.addRow(["Litros Fora", relatorio.totaisGeral.litrosFora]);
    ws.addRow(["Custo Fora", relatorio.totaisGeral.custoFora]);
    ws.addRow([]);

    for (const g of relatorio.grupos) {
      ws.addRow([`MOTORISTA: ${g.motorista.nomeCompleto} | FILIAL: ${g.motorista.filial || "-"} | PLACA: ${g.veiculo.numeroPlaca}`]);
      ws.addRow([`VEÍCULO: ${g.veiculo.marcaModelo || "-"} | COR: ${g.veiculo.cor || "-"}`]);
      ws.addRow([]);

      ws.addRow([
        "Data", "Dia", "Perm", "KM", "KM Ant.", "KM Rodado", "KM Fora",
        "Rota", "Combustível", "Autonomia", "Preço", "Litros", "Custo", "Litros Fora", "Custo Fora", "Obs"
      ]);

      for (const l of g.linhas) {
        ws.addRow([
          l.data,
          l.diaSemana,
          (l.permitidoDia == null) ? "—" : (l.permitidoDia ? "OK" : "BLOQ"),
          l.km ?? "",
          l.kmAnterior ?? "",
          l.kmRodado ?? "",
          l.kmFora ?? "",
          l.estrada ? "estrada" : "cidade",
          l.fuel ?? "",
          l.autonomiaUsada ?? "",
          l.precoUsado ?? "",
          l.litros ?? "",
          l.custo ?? "",
          l.litrosFora ?? "",
          l.custoFora ?? "",
          l.observacao ?? ""
        ]);
      }

      ws.addRow([]);
      ws.addRow(["Totais do grupo"]);
      ws.addRow(["KM Rodado", g.totais.kmRodado]);
      ws.addRow(["KM Fora", g.totais.kmFora]);
      ws.addRow(["Litros Total", g.totais.litrosTotal]);
      ws.addRow(["Custo Total", g.totais.custoTotal]);
      ws.addRow(["Litros Fora", g.totais.litrosFora]);
      ws.addRow(["Custo Fora", g.totais.custoFora]);
      ws.addRow([]);
    }

    ws.getRow(1).font = { bold: true, size: 14 };
    ws.columns.forEach((c) => (c.width = 16));

    res.setHeader("Content-Disposition", `attachment; filename="relatorio_checklist_${dataInicio}_${dataFim}.xlsx"`);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

    await wb.xlsx.write(res);
    return res.end();
  } catch (err) {
    console.error("❌ excel relatorio checklist:", err);
    return res.status(400).send("Erro ao gerar Excel: " + (err.message || "Erro"));
  }
});

// Export PDF (A4 empresarial)
router.get("/relatorios/checklist/pdf", Login, async (req, res) => {
  try {
    setNoCache(res);

    const {
      motoristaId,
      dataInicio,
      dataFim,
      precoUnico,
      precoGasolina,
      precoEtanol,
      precoDiesel,
      precoGNV
    } = req.query;

    const relatorio = await buildRelatorioChecklist({
      motoristaId: motoristaId || "todos",
      dataInicio,
      dataFim,
      precos: {
        unico: precoUnico,
        gasolina: precoGasolina,
        etanol: precoEtanol,
        diesel: precoDiesel,
        gnv: precoGNV
      }
    });

    const html = await new Promise((resolve, reject) => {
      res.render(
        "relatorios/relatorioChecklistPdf",
        { relatorio, fmtBRL, fmtNum },
        (err, rendered) => (err ? reject(err) : resolve(rendered))
      );
    });

    const browser = await puppeteer.launch({
      headless: "new",
      args: ["--no-sandbox", "--disable-setuid-sandbox"]
    });

    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle0" });

    const pdfBuffer = await page.pdf({
      format: "A4",
      printBackground: true,
      margin: { top: "15mm", right: "10mm", bottom: "15mm", left: "10mm" }
    });

    await browser.close();

    res.setHeader("Content-Disposition", `attachment; filename="relatorio_checklist_${dataInicio}_${dataFim}.pdf"`);
    res.setHeader("Content-Type", "application/pdf");
    return res.send(pdfBuffer);
  } catch (err) {
    console.error("❌ pdf relatorio checklist:", err);
    return res.status(400).send("Erro ao gerar PDF: " + (err.message || "Erro"));
  }
});

module.exports = router;