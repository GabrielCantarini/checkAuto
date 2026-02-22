const express = require("express");
const router = express.Router();
const { Op } = require("sequelize");
const ExcelJS = require("exceljs");
const puppeteer = require("puppeteer");

const Checklist = require("../Models/Checklist");
const DiaSemana = require("../Models/DiaSemana");
const Veiculo = require("../Models/Veiculo");
const Motorista = require("../Models/Motorista");

const Login = require("../Middleware/LoginFiscal");

// ----------------------
// Helpers (mesmo padrão do seu arquivo)
// ----------------------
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

function getDiaSemanaKey(dateStr) {
  const d = new Date(dateStr + "T00:00:00");
  const map = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
  return map[d.getDay()];
}

function getAutonomia(veiculo, tipoCombustivel, isEstrada) {
  if (!veiculo) return null;

  const t = String(tipoCombustivel || "").toLowerCase();
  const estrada = Boolean(isEstrada);

  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  if (t.includes("etanol")) return num(estrada ? veiculo.autonomiaEtanolEstrada : veiculo.autonomiaEtanol);
  if (t.includes("gasolina")) return num(estrada ? veiculo.autonomiaGasolinaEstrada : veiculo.autonomiaGasolina);
  if (t.includes("diesel")) return num(estrada ? veiculo.autonomiaDieselEstrada : veiculo.autonomiaDiesel);
  if (t === "gas" || t.includes("gnv") || t.includes("gás")) return num(estrada ? veiculo.autonomiaGasEstrada : veiculo.autonomiaGas);

  // fallback pelo tipo do veículo
  const tv = String(veiculo.tipoCombustivel || "").toLowerCase();
  if (tv.includes("etanol")) return num(estrada ? veiculo.autonomiaEtanolEstrada : veiculo.autonomiaEtanol);
  if (tv.includes("gasolina")) return num(estrada ? veiculo.autonomiaGasolinaEstrada : veiculo.autonomiaGasolina);
  if (tv.includes("diesel")) return num(estrada ? veiculo.autonomiaDieselEstrada : veiculo.autonomiaDiesel);
  if (tv === "gas" || tv.includes("gnv") || tv.includes("gás")) return num(estrada ? veiculo.autonomiaGasEstrada : veiculo.autonomiaGas);

  return null;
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

// ----------------------
// Builder do relatório (local)
// ----------------------
async function buildRelatorioChecklist({ idMotorista, idVeiculo = null, dataInicio, dataFim, tipoCombustivel, precoCombustivel }) {
  if (!idMotorista) throw new Error("idMotorista é obrigatório");
  if (!dataInicio || !dataFim) throw new Error("dataInicio e dataFim são obrigatórios");

  const preco = Number(precoCombustivel);
  if (!Number.isFinite(preco) || preco <= 0) throw new Error("precoCombustivel inválido");

  const motorista = await Motorista.findByPk(Number(idMotorista));
  if (!motorista) throw new Error("Motorista não encontrado");

  const permissoesDias = await DiaSemana.findOne({ where: { idMotorista: Number(idMotorista) } });

  const whereVeiculo = { idMotorista: Number(idMotorista) };
  if (idVeiculo) whereVeiculo.id = Number(idVeiculo);

  const veiculo = await Veiculo.findOne({ where: whereVeiculo });
  if (!veiculo) throw new Error("Veículo não encontrado para esse motorista (ou filtro)");

  const checklists = await Checklist.findAll({
    where: {
      idMotorista: Number(idMotorista),
      idVeiculo: veiculo.id,
      dataChecklist: { [Op.between]: [dataInicio, dataFim] }
    },
    order: [["dataChecklist", "ASC"], ["id", "ASC"]],
  });

  let linhas = [];
  let lastKm = null;

  for (const c of checklists) {
    const data = c.dataChecklist;
    const diaSemana = getDiaSemanaKey(data);

    if (permissoesDias) {
      const permitido = Boolean(permissoesDias[diaSemana]);
      if (!permitido) continue;
    }

    const kmAtual = parseKm(c.kilometragem);

    if (kmAtual == null) {
      linhas.push({
        data,
        diaSemana,
        km: null,
        kmAnterior: lastKm,
        kmRodado: null,
        estrada: Boolean(c.estrada),
        cidade: Boolean(c.cidade),
        autonomiaUsada: null,
        litrosEstimados: null,
        custoEstimado: null,
        observacao: c.observacao || null
      });
      continue;
    }

    const kmAnterior = lastKm;
    let kmRodado = null;

    if (kmAnterior != null) {
      kmRodado = kmAtual - kmAnterior;
      if (!Number.isFinite(kmRodado) || kmRodado < 0) kmRodado = null;
    }

    const autonomia = kmRodado != null ? getAutonomia(veiculo, tipoCombustivel, c.estrada) : null;
    const litros = (kmRodado != null && autonomia != null) ? (kmRodado / autonomia) : null;
    const custo = (litros != null) ? (litros * preco) : null;

    linhas.push({
      data,
      diaSemana,
      km: kmAtual,
      kmAnterior,
      kmRodado: kmRodado != null ? round2(kmRodado) : null,
      estrada: Boolean(c.estrada),
      cidade: Boolean(c.cidade),
      autonomiaUsada: autonomia != null ? round2(autonomia) : null,
      litrosEstimados: litros != null ? round2(litros) : null,
      custoEstimado: custo != null ? round2(custo) : null,
      observacao: c.observacao || null
    });

    lastKm = kmAtual;
  }

  const totais = linhas.reduce(
    (acc, l) => {
      if (l.kmRodado != null) acc.kmRodado += Number(l.kmRodado);
      if (l.litrosEstimados != null) acc.litrosEstimados += Number(l.litrosEstimados);
      if (l.custoEstimado != null) acc.custoEstimado += Number(l.custoEstimado);
      if (l.kmRodado != null) acc.diasConsiderados += 1;
      return acc;
    },
    { kmRodado: 0, litrosEstimados: 0, custoEstimado: 0, diasConsiderados: 0 }
  );

  totais.kmRodado = round2(totais.kmRodado);
  totais.litrosEstimados = round2(totais.litrosEstimados);
  totais.custoEstimado = round2(totais.custoEstimado);

  return {
    filtros: { idMotorista: Number(idMotorista), idVeiculo: veiculo.id, dataInicio, dataFim, tipoCombustivel, precoCombustivel: preco },
    motorista: { id: motorista.id, nomeCompleto: motorista.nomeCompleto, CPF: motorista.CPF, filial: motorista.filial },
    veiculo: { id: veiculo.id, numeroPlaca: veiculo.numeroPlaca, tipoCombustivelVeiculo: veiculo.tipoCombustivel, marcaModelo: veiculo.marcaModelo },
    permissoesDias: permissoesDias ? {
      domingo: permissoesDias.domingo,
      segunda: permissoesDias.segunda,
      terca: permissoesDias.terca,
      quarta: permissoesDias.quarta,
      quinta: permissoesDias.quinta,
      sexta: permissoesDias.sexta,
      sabado: permissoesDias.sabado
    } : null,
    linhas,
    totais
  };
}

// ----------------------
// GET: Página do relatório
// ----------------------
router.get("/relatorios/checklist", Login, async (req, res) => {
  try {
    setNoCache(res);

    const motoristas = await Motorista.findAll({
      attributes: ["id", "nomeCompleto", "filial"],
      order: [["nomeCompleto", "ASC"]],
    });

    return res.render("relatorioChecklist", {
      motoristas,
      relatorio: null,
      message: null
    });
  } catch (err) {
    console.error("❌ /relatorios/checklist:", err);
    return res.status(500).send("Erro ao carregar a página do relatório.");
  }
});

// ----------------------
// GET: API veículos do motorista (para o select)
// ----------------------
router.get("/api/motoristas/:idMotorista/veiculos", Login, async (req, res) => {
  try {
    setNoCache(res);

    const { idMotorista } = req.params;
    const veiculos = await Veiculo.findAll({
      where: { idMotorista: Number(idMotorista) },
      attributes: ["id", "numeroPlaca", "marcaModelo"],
      order: [["numeroPlaca", "ASC"]],
    });

    return res.json({ ok: true, veiculos });
  } catch (err) {
    console.error("❌ /api/motoristas/:id/veiculos:", err);
    return res.status(500).json({ ok: false, error: "Erro ao buscar veículos." });
  }
});

// ----------------------
// GET: API gerar relatório (JSON)
// ----------------------
router.get("/api/relatorios/checklist", Login, async (req, res) => {
  try {
    setNoCache(res);

    const { idMotorista, idVeiculo, dataInicio, dataFim, tipoCombustivel, precoCombustivel } = req.query;

    const relatorio = await buildRelatorioChecklist({
      idMotorista,
      idVeiculo: idVeiculo ? Number(idVeiculo) : null,
      dataInicio,
      dataFim,
      tipoCombustivel,
      precoCombustivel
    });

    return res.json({ ok: true, relatorio });
  } catch (err) {
    console.error("❌ /api/relatorios/checklist:", err);
    return res.status(400).json({ ok: false, error: err.message || "Erro ao gerar relatório." });
  }
});

// ----------------------
// GET: Export Excel
// ----------------------
router.get("/relatorios/checklist/excel", Login, async (req, res) => {
  try {
    setNoCache(res);

    const { idMotorista, idVeiculo, dataInicio, dataFim, tipoCombustivel, precoCombustivel } = req.query;

    const relatorio = await buildRelatorioChecklist({
      idMotorista,
      idVeiculo: idVeiculo ? Number(idVeiculo) : null,
      dataInicio,
      dataFim,
      tipoCombustivel,
      precoCombustivel
    });

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Relatório");

    ws.addRow(["RELATÓRIO CHECKLIST - KM / CONSUMO"]);
    ws.addRow([]);
    ws.addRow(["Motorista", relatorio.motorista.nomeCompleto]);
    ws.addRow(["Veículo", `${relatorio.veiculo.numeroPlaca} - ${relatorio.veiculo.marcaModelo || ""}`]);
    ws.addRow(["Período", `${relatorio.filtros.dataInicio} até ${relatorio.filtros.dataFim}`]);
    ws.addRow(["Combustível (input)", relatorio.filtros.tipoCombustivel]);
    ws.addRow(["Preço combustível", relatorio.filtros.precoCombustivel]);
    ws.addRow([]);

    ws.addRow([
      "Data", "Dia", "KM", "KM Anterior", "KM Rodado",
      "Estrada", "Cidade", "Autonomia", "Litros Est.", "Custo Est.", "Obs"
    ]);

    for (const l of relatorio.linhas) {
      ws.addRow([
        l.data,
        l.diaSemana,
        l.km ?? "",
        l.kmAnterior ?? "",
        l.kmRodado ?? "",
        l.estrada ? "Sim" : "Não",
        l.cidade ? "Sim" : "Não",
        l.autonomiaUsada ?? "",
        l.litrosEstimados ?? "",
        l.custoEstimado ?? "",
        l.observacao ?? ""
      ]);
    }

    ws.addRow([]);
    ws.addRow(["Totais"]);
    ws.addRow(["KM Rodado", relatorio.totais.kmRodado]);
    ws.addRow(["Litros Est.", relatorio.totais.litrosEstimados]);
    ws.addRow(["Custo Est.", relatorio.totais.custoEstimado]);

    ws.getRow(1).font = { bold: true, size: 14 };
    ws.getRow(10).font = { bold: true };
    ws.columns.forEach((c) => (c.width = 18));

    res.setHeader(
      "Content-Disposition",
      `attachment; filename="relatorio_checklist_${relatorio.motorista.id}_${dataInicio}_${dataFim}.xlsx"`
    );
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

    await wb.xlsx.write(res);
    return res.end();
  } catch (err) {
    console.error("❌ excel relatorio checklist:", err);
    return res.status(400).send("Erro ao gerar Excel: " + (err.message || "Erro"));
  }
});

// ----------------------
// GET: Export PDF
// ----------------------
router.get("/relatorios/checklist/pdf", Login, async (req, res) => {
  try {
    setNoCache(res);

    const { idMotorista, idVeiculo, dataInicio, dataFim, tipoCombustivel, precoCombustivel } = req.query;

    const relatorio = await buildRelatorioChecklist({
      idMotorista,
      idVeiculo: idVeiculo ? Number(idVeiculo) : null,
      dataInicio,
      dataFim,
      tipoCombustivel,
      precoCombustivel
    });

    const html = await new Promise((resolve, reject) => {
      res.render(
        "relatorioChecklistPdf",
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

    res.setHeader(
      "Content-Disposition",
      `attachment; filename="relatorio_checklist_${relatorio.motorista.id}_${dataInicio}_${dataFim}.pdf"`
    );
    res.setHeader("Content-Type", "application/pdf");
    return res.send(pdfBuffer);
  } catch (err) {
    console.error("❌ pdf relatorio checklist:", err);
    return res.status(400).send("Erro ao gerar PDF: " + (err.message || "Erro"));
  }
});

module.exports = router;