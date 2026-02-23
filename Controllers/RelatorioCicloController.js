// Controllers/RelatorioCicloController.js
const express = require("express");
const router = express.Router();
const moment = require("moment");
const { Op } = require("sequelize");
const ExcelJS = require("exceljs");
const puppeteer = require("puppeteer");

const Checklist = require("../Models/Checklist");
const Motorista = require("../Models/Motorista");
const Veiculo = require("../Models/Veiculo");

const Login = require("../Middleware/Login");

// ----------------------
// Helpers
// ----------------------
function setNoCache(res) {
  if (res.headersSent) return;
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "-1");
}

function safeNum(v) {
  const n = parseFloat(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function parseKm(v) {
  if (v == null) return null;
  const n = parseFloat(String(v).replace(/[^\d]/g, ""));
  return Number.isFinite(n) ? n : null;
}

function dow(dateISO) {
  return new Date(dateISO + "T12:00:00").getDay(); // 0 dom .. 6 sab
}

function addDaysISO(dateISO, add) {
  return moment(dateISO, "YYYY-MM-DD").add(add, "days").format("YYYY-MM-DD");
}

function ensureArray(v) {
  if (!v) return [];
  return Array.isArray(v) ? v : [v];
}

function normalizeFuelType(s) {
  const t = String(s || "").trim();
  return t.length ? t : "—";
}

function makeIndex(checklists) {
  const idx = new Map(); // key: `${idMotorista}__${idVeiculo}__${YYYY-MM-DD}`
  for (const c of checklists) {
    idx.set(`${c.idMotorista}__${c.idVeiculo}__${c.dataChecklist}`, c);
  }
  return idx;
}

function inferirRotaDoCiclo(checks) {
  const arr = (checks || []).filter(Boolean);
  if (arr.some((c) => c.estrada === true)) return "estrada";
  if (arr.some((c) => c.cidade === true)) return "cidade";
  return "auto";
}

function obterAutonomiaVeiculo(veiculo, tipoCombustivel, rota /* estrada|cidade|auto */) {
  const fallbackPorTipo = {
    gasolina: 10.0,
    etanol: 8.0,
    diesel: 12.0,
    gnv: 14.0,
    flex: 9.0,
    outros: 10.0,
  };

  const tipo = String(tipoCombustivel || "outros").toLowerCase().trim();
  const norm =
    tipo.includes("gasolina") ? "gasolina" :
    tipo.includes("etanol") ? "etanol" :
    tipo.includes("diesel") ? "diesel" :
    (tipo.includes("gnv") || tipo.includes("gás") || tipo.includes("gas")) ? "gnv" :
    tipo.includes("flex") ? "flex" :
    "outros";

  const fallback = fallbackPorTipo[norm] || 10.0;
  if (!veiculo) return fallback;

  const r = String(rota || "auto").toLowerCase();
  let media = null;

  if (r === "estrada") {
    if (norm === "gasolina") media = veiculo.autonomiaGasolinaEstrada;
    else if (norm === "etanol") media = veiculo.autonomiaEtanolEstrada;
    else if (norm === "diesel") media = veiculo.autonomiaDieselEstrada;
    else if (norm === "gnv") media = veiculo.autonomiaGasEstrada;
    else if (norm === "flex") media = veiculo.autonomiaGasolinaEstrada || veiculo.autonomiaEtanolEstrada;
  } else if (r === "cidade") {
    if (norm === "gasolina") media = veiculo.autonomiaGasolina;
    else if (norm === "etanol") media = veiculo.autonomiaEtanol;
    else if (norm === "diesel") media = veiculo.autonomiaDiesel;
    else if (norm === "gnv") media = veiculo.autonomiaGas;
    else if (norm === "flex") media = veiculo.autonomiaGasolina || veiculo.autonomiaEtanol;
  } else {
    // auto
    if (norm === "gasolina") media = veiculo.autonomiaGasolinaEstrada ?? veiculo.autonomiaGasolina;
    else if (norm === "etanol") media = veiculo.autonomiaEtanolEstrada ?? veiculo.autonomiaEtanol;
    else if (norm === "diesel") media = veiculo.autonomiaDieselEstrada ?? veiculo.autonomiaDiesel;
    else if (norm === "gnv") media = veiculo.autonomiaGasEstrada ?? veiculo.autonomiaGas;
    else if (norm === "flex") {
      media =
        (veiculo.autonomiaGasolinaEstrada || veiculo.autonomiaEtanolEstrada) ||
        (veiculo.autonomiaGasolina || veiculo.autonomiaEtanol);
    }
  }

  const n = safeNum(media);
  if (n && n > 0) return n;

  const any =
    veiculo.autonomiaGasolinaEstrada ||
    veiculo.autonomiaEtanolEstrada ||
    veiculo.autonomiaDieselEstrada ||
    veiculo.autonomiaGasEstrada ||
    veiculo.autonomiaGasolina ||
    veiculo.autonomiaEtanol ||
    veiculo.autonomiaDiesel ||
    veiculo.autonomiaGas;

  const anyN = safeNum(any);
  if (anyN && anyN > 0) return anyN;

  return fallback;
}

function statusChecklist(check) {
  if (!check) return "—";
  if (check.status === true) return "OK";
  if (check.justificativa && String(check.justificativa).trim() !== "") return "JUST";
  return "PEND";
}

function fmtBRL(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "—";
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function fmtNum(n, dec = 2) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "—";
  return v.toLocaleString("pt-BR", { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

function findEndISO(startISO, endDay) {
  for (let i = 1; i <= 7; i++) {
    const cand = addDaysISO(startISO, i);
    if (dow(cand) === endDay) return cand;
  }
  return null;
}

// ----------------------
// Engine: Ciclos personalizados
// ----------------------
function buildCycleReport(opts) {
  const {
    checklists,
    startISO,
    endISO,
    startDays,
    endDay,
    intermediateDays,
    strictComplete,
    privateMode, // "end_minus_lastCheckpoint" | "end_minus_start" | "none"
    fuelPrice,
  } = opts;

  const idx = makeIndex(checklists);
  const used = new Set();
  const rows = [];

  const ordered = [...checklists].sort((a, b) => {
    if (a.idMotorista !== b.idMotorista) return a.idMotorista - b.idMotorista;
    if (a.idVeiculo !== b.idVeiculo) return a.idVeiculo - b.idVeiculo;
    return String(a.dataChecklist).localeCompare(String(b.dataChecklist));
  });

  const startSet = new Set(startDays);
  const intermSet = new Set(intermediateDays || []);

  for (const start of ordered) {
    const sISO = start.dataChecklist;
    if (sISO < startISO || sISO > endISO) continue;

    const day = dow(sISO);
    if (!startSet.has(day)) continue;

    const eISO = findEndISO(sISO, endDay);
    if (!eISO) continue;
    if (eISO < startISO || eISO > endISO) continue;

    const key = `${start.idMotorista}__${start.idVeiculo}__${sISO}__${eISO}`;
    if (used.has(key)) continue;
    used.add(key);

    const end = idx.get(`${start.idMotorista}__${start.idVeiculo}__${eISO}`) || null;
    if (strictComplete && !end) continue;

    // checkpoints
    const checkpoints = [];
    for (let i = 0; i <= 7; i++) {
      const curISO = addDaysISO(sISO, i);
      if (curISO === eISO) break;

      const curDow = dow(curISO);
      if (!(startSet.has(curDow) || intermSet.has(curDow))) continue;

      const c = idx.get(`${start.idMotorista}__${start.idVeiculo}__${curISO}`) || null;
      if (c) checkpoints.push(c);
    }

    const lastCheckpoint = checkpoints.length ? checkpoints[checkpoints.length - 1] : start;

    const kmStart = parseKm(start.kilometragem);
    const kmEnd = parseKm(end?.kilometragem);
    const kmLast = parseKm(lastCheckpoint?.kilometragem);

    const kmTotal = (kmStart != null && kmEnd != null && kmEnd >= kmStart) ? (kmEnd - kmStart) : null;

    let kmPrivate = null;
    if (privateMode === "end_minus_start") {
      kmPrivate = (kmStart != null && kmEnd != null && kmEnd >= kmStart) ? (kmEnd - kmStart) : null;
    } else if (privateMode === "end_minus_lastCheckpoint") {
      kmPrivate = (kmLast != null && kmEnd != null && kmEnd >= kmLast) ? (kmEnd - kmLast) : null;
    } else {
      kmPrivate = null;
    }

    const fuelFinal =
      normalizeFuelType(end?.tipoCombustivel) !== "—" ? normalizeFuelType(end?.tipoCombustivel) :
      normalizeFuelType(start.tipoCombustivel) !== "—" ? normalizeFuelType(start.tipoCombustivel) :
      normalizeFuelType(start.veiculo?.tipoCombustivel) !== "—" ? normalizeFuelType(start.veiculo?.tipoCombustivel) :
      "—";

    const cycleChecks = [start, ...checkpoints, end].filter(Boolean);
    const rotaCiclo = inferirRotaDoCiclo(cycleChecks);

    const veiculoForCalc = start.veiculo || end?.veiculo || null;
    const autonomiaKmL = obterAutonomiaVeiculo(veiculoForCalc, fuelFinal, rotaCiclo);

    let litros = null;
    let custo = null;
    if (kmPrivate != null && autonomiaKmL && autonomiaKmL > 0) {
      litros = kmPrivate / autonomiaKmL;
      custo = litros * fuelPrice;
    }

    rows.push({
      // ids
      motoristaId: start.idMotorista,
      veiculoId: start.idVeiculo,

      startISO: sISO,
      startBR: moment(sISO).format("DD/MM/YYYY"),
      endISO: eISO,
      endBR: moment(eISO).format("DD/MM/YYYY"),

      motoristaNome: start.motorista?.nomeCompleto || "—",
      filial: start.motorista?.filial || "—",

      placa: start.veiculo?.numeroPlaca || end?.veiculo?.numeroPlaca || "—",
      veiculoModelo: start.veiculo?.marcaModelo || end?.veiculo?.marcaModelo || "—",

      startChecklistId: start.id,
      endChecklistId: end?.id || null,

      startStatus: statusChecklist(start),
      endStatus: statusChecklist(end),

      kmStart,
      kmEnd,
      kmTotal,
      kmLastCheckpoint: kmLast,
      kmPrivate,

      fuelType: fuelFinal,
      rotaCiclo,
      autonomiaKmL,
      fuelPrice,
      litros,
      custo,

      status: end ? "COMPLETO" : "SEM FIM",
    });
  }

  // ---- agrupamento por motorista (resumo por motorista)
  const groupsMap = new Map(); // key: motoristaId
  for (const r of rows) {
    if (!groupsMap.has(r.motoristaId)) {
      groupsMap.set(r.motoristaId, {
        motoristaId: r.motoristaId,
        motoristaNome: r.motoristaNome,
        filial: r.filial,
        stats: { total: 0, completos: 0, kmTotalSum: 0, kmPrivateSum: 0, litrosSum: 0, custoSum: 0 },
        rows: [],
      });
    }
    const g = groupsMap.get(r.motoristaId);
    g.rows.push(r);

    g.stats.total += 1;
    if (r.status === "COMPLETO") g.stats.completos += 1;
    g.stats.kmTotalSum += (r.kmTotal || 0);
    g.stats.kmPrivateSum += (r.kmPrivate || 0);
    g.stats.litrosSum += (r.litros || 0);
    g.stats.custoSum += (r.custo || 0);
  }

  const groups = [...groupsMap.values()].sort((a, b) =>
    String(a.motoristaNome).localeCompare(String(b.motoristaNome), "pt-BR")
  );

  // stats gerais
  const stats = groups.reduce(
    (acc, g) => {
      acc.total += g.stats.total;
      acc.completos += g.stats.completos;
      acc.kmTotalSum += g.stats.kmTotalSum;
      acc.kmPrivateSum += g.stats.kmPrivateSum;
      acc.litrosSum += g.stats.litrosSum;
      acc.custoSum += g.stats.custoSum;
      return acc;
    },
    { total: 0, completos: 0, kmTotalSum: 0, kmPrivateSum: 0, litrosSum: 0, custoSum: 0 }
  );

  return {
    reportTitle: "Relatório Ciclo Personalizado",
    periodBR: `${moment(startISO).format("DD/MM/YYYY")} a ${moment(endISO).format("DD/MM/YYYY")}`,
    rulesText:
      `Início (DOW): [${startDays.join(", ")}] | Fim (DOW): ${endDay} | Intermediários: ${(intermediateDays || []).join(", ") || "—"} | Particular: ${privateMode} | Preço: R$ ${fuelPrice.toFixed(2)}`,
    stats,
    groups, // ✅ agora tem por motorista
    generatedAtBR: moment().format("DD/MM/YYYY HH:mm"),
  };
}

// ----------------------
// GET: Página
// ----------------------
router.get("/relatorios-ciclo", Login, async (req, res) => {
  try {
    setNoCache(res);

    const motoristas = await Motorista.findAll({
      attributes: ["id", "nomeCompleto", "filial"],
      order: [["nomeCompleto", "ASC"]],
    });

    const defaults = {
      startISO: moment().startOf("month").format("YYYY-MM-DD"),
      endISO: moment().endOf("month").format("YYYY-MM-DD"),
      startDays: ["5", "6", "0"],
      endDay: "1",
      intermediateDays: [],
      strictComplete: "on",
      privateMode: "end_minus_lastCheckpoint",
      fuelPrice: "5,99",
      motoristaId: "todos",
    };

    return res.render("relatorios/relatorioCiclo", {
      motoristas,
      result: null,
      message: null,
      defaults,
      fmtNum,
      fmtBRL,
    });
  } catch (err) {
    console.error("❌ /relatorios-ciclo:", err);
    return res.status(500).send("Erro ao carregar página.");
  }
});

// ----------------------
// POST: Gerar (tela/pdf/excel)
// ----------------------
router.post("/relatorios-ciclo/gerar", Login, async (req, res) => {
  try {
    setNoCache(res);

    const motoristas = await Motorista.findAll({
      attributes: ["id", "nomeCompleto", "filial"],
      order: [["nomeCompleto", "ASC"]],
    });

    const {
      motoristaId,
      formato,
      startISO,
      endISO,
      startDays,
      endDay,
      intermediateDays,
      strictComplete,
      privateMode,
      fuelPrice,
    } = req.body;

    if (!startISO || !endISO) {
      return res.render("relatorios/relatorioCiclo", {
        motoristas,
        result: null,
        message: { type: "error", title: "Erro", text: "Informe data inicial e final." },
        defaults: req.body,
        fmtNum,
        fmtBRL,
      });
    }

    const startDaysArr = ensureArray(startDays).map(Number).filter((n) => Number.isFinite(n));
    if (!startDaysArr.length) {
      return res.render("relatorios/relatorioCiclo", {
        motoristas,
        result: null,
        message: { type: "error", title: "Erro", text: "Selecione ao menos um dia de início." },
        defaults: req.body,
        fmtNum,
        fmtBRL,
      });
    }

    const endDayNum = Number(endDay);
    if (!Number.isFinite(endDayNum)) {
      return res.render("relatorios/relatorioCiclo", {
        motoristas,
        result: null,
        message: { type: "error", title: "Erro", text: "Selecione um dia de fim." },
        defaults: req.body,
        fmtNum,
        fmtBRL,
      });
    }

    const intermArr = ensureArray(intermediateDays).map(Number).filter((n) => Number.isFinite(n));
    const strict = String(strictComplete || "") === "on";
    const priv = String(privateMode || "end_minus_lastCheckpoint");

    const fuelPriceNum = safeNum(fuelPrice);
    if (!fuelPriceNum || fuelPriceNum <= 0) {
      return res.render("relatorios/relatorioCiclo", {
        motoristas,
        result: null,
        message: { type: "error", title: "Erro", text: "Preço do combustível deve ser > 0." },
        defaults: req.body,
        fmtNum,
        fmtBRL,
      });
    }

    // buffer para fechar ciclos
    const extStart = moment(startISO).subtract(8, "days").format("YYYY-MM-DD");
    const extEnd = moment(endISO).add(8, "days").format("YYYY-MM-DD");

    const where = { dataChecklist: { [Op.between]: [extStart, extEnd] } };
    if (motoristaId && motoristaId !== "todos") where.idMotorista = Number(motoristaId);

    const checklists = await Checklist.findAll({
      where,
      include: [
        { model: Motorista, as: "motorista", attributes: ["id", "nomeCompleto", "filial"] },
        {
          model: Veiculo,
          as: "veiculo",
          attributes: [
            "id",
            "numeroPlaca",
            "marcaModelo",
            "tipoCombustivel",
            "autonomiaEtanol",
            "autonomiaGasolina",
            "autonomiaDiesel",
            "autonomiaGas",
            "autonomiaEtanolEstrada",
            "autonomiaGasolinaEstrada",
            "autonomiaDieselEstrada",
            "autonomiaGasEstrada",
          ],
        },
      ],
      order: [["idMotorista", "ASC"], ["idVeiculo", "ASC"], ["dataChecklist", "ASC"]],
    });

    const result = buildCycleReport({
      checklists,
      startISO,
      endISO,
      startDays: startDaysArr,
      endDay: endDayNum,
      intermediateDays: intermArr,
      strictComplete: strict,
      privateMode: priv,
      fuelPrice: fuelPriceNum,
    });

    if (!result.groups.length) {
      return res.render("relatorios/relatorioCiclo", {
        motoristas,
        result: null,
        message: { type: "warning", title: "Sem dados", text: "Nenhum ciclo encontrado com essas regras." },
        defaults: req.body,
        fmtNum,
        fmtBRL,
      });
    }

    if (formato === "excel") return await exportExcel(res, result);
    if (formato === "pdf") return await exportPdf(res, result);

    return res.render("relatorios/relatorioCiclo", {
      motoristas,
      result,
      message: null,
      defaults: req.body,
      fmtNum,
      fmtBRL,
    });
  } catch (err) {
    console.error("❌ /relatorios-ciclo/gerar:", err);
    return res.status(500).send("Erro ao gerar relatório.");
  }
});

// ----------------------
// Export Excel (com grupos)
// ----------------------
async function exportExcel(res, result) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Ciclos");

  ws.addRow([result.reportTitle]);
  ws.addRow([`Período: ${result.periodBR}`]);
  ws.addRow([`Regras: ${result.rulesText}`]);
  ws.addRow([`Gerado em: ${result.generatedAtBR}`]);
  ws.addRow([]);

  ws.addRow(["RESUMO GERAL"]);
  ws.addRow(["Total ciclos", result.stats.total]);
  ws.addRow(["Completos", result.stats.completos]);
  ws.addRow(["KM total", result.stats.kmTotalSum]);
  ws.addRow(["KM particular", result.stats.kmPrivateSum]);
  ws.addRow(["Litros", result.stats.litrosSum]);
  ws.addRow(["Custo", result.stats.custoSum]);
  ws.addRow([]);

  for (const g of result.groups) {
    ws.addRow([`MOTORISTA: ${g.motoristaNome} (Filial ${g.filial || "—"})`]);
    ws.addRow(["Total", g.stats.total, "Completos", g.stats.completos]);
    ws.addRow(["KM total", g.stats.kmTotalSum, "KM particular", g.stats.kmPrivateSum]);
    ws.addRow(["Litros", g.stats.litrosSum, "Custo", g.stats.custoSum]);
    ws.addRow([]);

    ws.addRow([
      "#",
      "Placa",
      "Veículo",
      "Início",
      "Fim",
      "KM Total",
      "KM Particular",
      "Combustível",
      "Rota",
      "Autonomia (Km/L)",
      "Preço (R$/L)",
      "Litros",
      "Custo",
      "Status",
    ]);

    let i = 1;
    for (const r of g.rows) {
      ws.addRow([
        i++,
        r.placa,
        r.veiculoModelo,
        r.startBR,
        r.endBR,
        r.kmTotal ?? "",
        r.kmPrivate ?? "",
        r.fuelType,
        r.rotaCiclo,
        r.autonomiaKmL ?? "",
        r.fuelPrice ?? "",
        r.litros != null ? Number(r.litros.toFixed(3)) : "",
        r.custo != null ? Number(r.custo.toFixed(2)) : "",
        r.status,
      ]);
    }

    ws.addRow([]);
    ws.addRow([]);
  }

  ws.getRow(1).font = { bold: true, size: 14 };
  ws.columns.forEach((c) => (c.width = 18));
  ws.getColumn(1).width = 6;
  ws.getColumn(3).width = 26;

  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="relatorio-ciclo.xlsx"`);

  await wb.xlsx.write(res);
  return res.end();
}

// ----------------------
// Export PDF (robusto / evita PDF corrompido)
// ----------------------
async function exportPdf(res, result) {
  // FIX 1: reject(err) correto no callback — nunca throw dentro de callback
  const html = await new Promise((resolve, reject) => {
    res.app.render(
      "relatorios/relatorioCicloPdf",
      { result, fmtNum, fmtBRL },
      (err, rendered) => {
        if (err) {
          console.error("❌ Erro ao renderizar template PDF:", err);
          return reject(err);
        }
        resolve(rendered);
      }
    );
  });

  // FIX 2: headless: true (sem "new" — compatível com Puppeteer v14–v21+)
  // FIX 3: args extras para ambientes Linux/servidor/Docker
  const browser = await puppeteer.launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage", // ← evita crash por memória compartilhada
      "--disable-gpu",
      "--no-zygote",
    ],
  });

  try {
    const page = await browser.newPage();

    // FIX 4: waitUntil com array — evita timeout por recursos externos
    await page.setContent(html, { waitUntil: ["domcontentloaded", "load"] });
    await page.emulateMediaType("screen");

    const header = `
      <div style="font-family:Arial;font-size:8px;width:100%;padding:0 10mm;color:#6b7280;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span>${result.reportTitle}</span>
          <span>${result.periodBR}</span>
        </div>
      </div>`;

    const footer = `
      <div style="font-family:Arial;font-size:8px;width:100%;padding:0 10mm;color:#6b7280;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span>Gerado em ${result.generatedAtBR}</span>
          <span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span>
        </div>
      </div>`;

    // FIX 5: Buffer.from() — Puppeteer v21+ retorna Uint8Array, não Buffer
    const pdfRaw = await page.pdf({
      format: "A4",
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: header,
      footerTemplate: footer,
      margin: { top: "18mm", right: "10mm", bottom: "16mm", left: "10mm" },
    });
    const pdfBuffer = Buffer.from(pdfRaw);

    // FIX 6: Content-Length explícito + res.end() evita encoding indevido do Express
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="relatorio-ciclo.pdf"`);
    res.setHeader("Content-Length", pdfBuffer.length);
    return res.end(pdfBuffer);

  } finally {
    await browser.close();
  }
}

module.exports = router;