// criarChecklistController.js
const express = require("express");
const { Op } = require("sequelize");
const router = express.Router();

const sharp = require("sharp");
const moment = require("moment");
const fs = require("fs");
const multer = require("multer");
const path = require("path");

const Veiculo = require("../Models/Veiculo");
const Motorista = require("../Models/Motorista");
const Checklist = require("../Models/Checklist");
const DiaSemana = require("../Models/DiaSemana");
const LoginMotorista = require("../Middleware/LoginMotorista");

// =======================
// ✅ STATIC (uploads)
// =======================
const uploadPath = path.join(process.cwd(), "public", "img", "uploads", "motorista");

// ✅ Garante pasta (resolve ENOENT)
if (!fs.existsSync(uploadPath)) {
  fs.mkdirSync(uploadPath, { recursive: true });
}

router.use("/public/img/uploads/motorista", express.static(uploadPath));

sharp.cache(false);

// =======================
// ✅ MULTER
// =======================
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadPath);
  },
  filename: function (req, file, cb) {
    cb(null, `check-${Date.now()}${path.extname(file.originalname)}`);
  },
});

const upload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    const fileTypes = /\.(jpeg|jpg|png)$/i;
    const allowedMimeTypes = ["image/jpeg", "image/jpg", "image/png"];

    const extname = fileTypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = allowedMimeTypes.includes(file.mimetype);

    if (extname && mimetype) return cb(null, true);
    return cb(new Error("Erro: Apenas imagens (JPG/PNG) são permitidas!"));
  },
});

// =======================
// ✅ HELPERS (anti-headersSent)
// =======================
function setNoCache(res) {
  if (res.headersSent) return;
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "-1");
}

function safeRender(res, view, data) {
  if (res.headersSent) return;
  return res.render(view, data);
}

function safeJson(res, statusCode, payload) {
  if (res.headersSent) return;
  return res.status(statusCode).json(payload);
}

function renderPainel(req, res, message = {}) {
  const nomeUsuario = req?.session?.usuario?.nomeCompleto || "Motorista";
  return safeRender(res, "painelMotorista", { message, nomeUsuario });
}

function deleteFileIfExists(filePath) {
  try {
    if (!filePath) return;
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (e) {
    console.error("Erro ao deletar arquivo:", e);
  }
}

function deletaImage(req) {
  // remove arquivo do multer se existir
  if (req?.file?.path) deleteFileIfExists(req.file.path);
}

function parseKmToNumber(km) {
  // "12.345" / "12 345" / "12345" -> 12345
  return parseFloat(String(km ?? "").replace(/[^\d]/g, "")) || 0;
}

function normalizeUso(tipoUso) {
  const uso = String(tipoUso ?? "").toLowerCase().trim();
  if (uso === "estrada") return "estrada";
  if (uso === "cidade") return "cidade";
  return null;
}

// =======================
// ✅ Veículos do motorista
// =======================
async function getVeiculosMotorista(motoristaId) {
  const veiculos = await Veiculo.findAll({
    where: { idMotorista: motoristaId },
    attributes: [
      "id",
      "marcaModelo",
      "numeroPlaca",
      "KmAnterior",
      "KmAtual",
      "tipoCombustivel",
      "autonomiaGasolina",
      "autonomiaEtanol",
      "autonomiaDiesel",
      "autonomiaGas",
    ],
    order: [["numeroPlaca", "ASC"]],
  });

  return veiculos.map((v) => ({
    id: v.id,
    marcaModelo: v.marcaModelo,
    numeroPlaca: v.numeroPlaca,
    kmAnteriorVeiculo: String(v.KmAtual || v.KmAnterior || "0"),
    tipoCombustivel: v.tipoCombustivel,
    autonomiaGasolina: v.autonomiaGasolina,
    autonomiaEtanol: v.autonomiaEtanol,
    autonomiaDiesel: v.autonomiaDiesel,
    autonomiaGas: v.autonomiaGas,
  }));
}

// ✅ Permissões do usuário
router.get("/api/permissoes-dia", LoginMotorista, async (req, res) => {
  try {
    const motoristaId = req.session.usuario.id;

    const perm = await DiaSemana.findOne({ where: { idMotorista: motoristaId } });

    return res.json({
      success: true,
      permissoes: {
        domingo: !!perm?.domingo,
        segunda: !!perm?.segunda,
        terca:   !!perm?.terca,
        quarta:  !!perm?.quarta,
        quinta:  !!perm?.quinta,
        sexta:   !!perm?.sexta,
        sabado:  !!perm?.sabado,
      }
    });
  } catch (err) {
    console.error("❌ /api/permissoes-dia:", err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.get("/api/checklist-details", LoginMotorista, async (req, res) => {
  try {
    const motoristaId = req.session.usuario.id;
    const { date } = req.query; // YYYY-MM-DD

    if (!date) return res.status(400).json({ success: false, error: "date é obrigatório" });

    const checklist = await Checklist.findOne({
      where: { idMotorista: motoristaId, dataChecklist: date },
      order: [["createdAt", "DESC"]],
    });

    if (!checklist) return res.json({ success: true, found: false });

    const veiculo = await Veiculo.findByPk(checklist.idVeiculo, {
      attributes: ["id", "marcaModelo", "numeroPlaca"],
    });

    return res.json({
      success: true,
      found: true,
      checklist: {
        id: checklist.id,
        dataChecklist: checklist.dataChecklist,
        status: !!checklist.status,
        estrada: !!checklist.estrada,
        cidade: !!checklist.cidade,
        justificativa: checklist.justificativa || null,
        kilometragem: checklist.kilometragem || null,
        tipoCombustivel: checklist.tipoCombustivel || null,
        observacao: checklist.observacao || null,
        numeroNotaFiscal: checklist.numeroNotaFiscal || null,
        fotoNivelCombustivel: checklist.fotoNivelCombustivel || null,
        fotoNotaFiscal: checklist.fotoNotaFiscal || null,
        veiculo: veiculo ? veiculo.toJSON() : null,
      },
    });
  } catch (err) {
    console.error("❌ checklist-details:", err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// Status do painel (HOJE)
router.get("/api/painel-info", LoginMotorista, async (req, res) => {
  try {
    const motoristaId = req.session.usuario.id;

    const todayISO = moment().format("YYYY-MM-DD");
    const dayKey = weekdayKeyFromMoment(moment(todayISO, "YYYY-MM-DD", true));

    const perm = await DiaSemana.findOne({ where: { idMotorista: motoristaId } });

    const permissoes = {
      domingo: !!perm?.domingo,
      segunda: !!perm?.segunda,
      terca:   !!perm?.terca,
      quarta:  !!perm?.quarta,
      quinta:  !!perm?.quinta,
      sexta:   !!perm?.sexta,
      sabado:  !!perm?.sabado,
    };

    const allowedToday = permissoes[dayKey] === true;

    const existing = await Checklist.findOne({
      where: { idMotorista: motoristaId, dataChecklist: todayISO },
      attributes: ["status", "justificativa"]
    });

    let todayStatus = "none";
    if (existing) {
      if (existing.status === true) todayStatus = "complete";
      else if (existing.justificativa && String(existing.justificativa).trim() !== "") todayStatus = "justified";
      else todayStatus = "pending";
    }

    const canCreateToday = allowedToday && !existing;

    return res.json({
      success: true,
      todayISO,
      dayKey,
      permissoes,
      allowedToday,
      todayStatus,
      canCreateToday,
      reason: !allowedToday
        ? "Hoje está bloqueado pela permissão do usuário."
        : existing
          ? "Hoje já existe um registro (não pode duplicar)."
          : null
    });

  } catch (err) {
    console.error("❌ /api/painel-info:", err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.get("/api/checklist-by-date", LoginMotorista, async (req, res) => {
  try {
    const motoristaId = req.session.usuario.id;
    const { date } = req.query; // YYYY-MM-DD

    if (!date) return res.status(400).json({ success: false, error: "date é obrigatório" });

    const checklist = await Checklist.findOne({
      where: { idMotorista: motoristaId, dataChecklist: date },
      attributes: ["id", "dataChecklist", "status", "justificativa"],
      order: [["createdAt", "DESC"]],
    });

    if (!checklist) {
      return res.json({ success: true, found: false });
    }

    return res.json({
      success: true,
      found: true,
      checklist: {
        id: checklist.id,
        dataChecklist: checklist.dataChecklist,
        status: !!checklist.status,
        justificativa: checklist.justificativa || null,
      },
    });
  } catch (err) {
    console.error("❌ checklist-by-date:", err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// =======================
// API: STATUS DO CALENDÁRIO (VISUALIZAÇÃO)
// =======================
router.get("/api/calendar-status", LoginMotorista, async (req, res) => {
  try {
    const motoristaId = req.session.usuario.id;
    const { startDate, endDate } = req.query;

    const where = { idMotorista: motoristaId };
    if (startDate && endDate) {
      where.dataChecklist = { [Op.between]: [startDate, endDate] };
    }

    const checklists = await Checklist.findAll({
      where,
      attributes: ["dataChecklist", "status", "justificativa"],
      order: [["dataChecklist", "ASC"]],
    });

    const calendarStatus = {};
    for (const c of checklists) {
      const d = moment(c.dataChecklist).format("YYYY-MM-DD");

      if (c.status === true) {
        calendarStatus[d] = { status: "complete", justification: null };
      } else if (c.justificativa && String(c.justificativa).trim() !== "") {
        calendarStatus[d] = { status: "justified", justification: c.justificativa };
      } else {
        calendarStatus[d] = { status: "pending", justification: null };
      }
    }

    return safeJson(res, 200, { success: true, calendarStatus });
  } catch (err) {
    console.error("❌ calendar-status:", err);
    return safeJson(res, 500, { success: false, error: err.message });
  }
});

// =======================
// GET: Painel
// =======================
router.get("/painelMotorista", LoginMotorista, async (req, res) => {
  try {
    setNoCache(res);
    return renderPainel(req, res, {});
  } catch (err) {
    return renderPainel(req, res, {
      type: "error",
      title: "Erro!",
      text: "Alguma coisa deu errado, tente novamente!",
    });
  }
});

// =======================
// ✅ GET: Tela Criar Checklist
// =======================
router.get("/CriarChecklist", LoginMotorista, async (req, res) => {
  try {
    const motoristaId = req.session.usuario.id;

    setNoCache(res);

    const mapVeiculos = await getVeiculosMotorista(motoristaId);

    return safeRender(res, "criarChecklist", {
      veiculos: mapVeiculos,
      mapVeiculos,
      message: {},
    });
  } catch (err) {
    console.error("❌ Erro ao carregar página criarChecklist:", err);
    if (res.headersSent) return;
    return res.status(500).send("Erro ao carregar página.");
  }
});

// =======================
// ✅ POST: Criar Checklist
// - inclui: estrada/cidade (Checklist.estrada / Checklist.cidade)
// - recebe do front: tipoUso = "estrada" | "cidade"
// =======================
router.post("/criarChecklist", LoginMotorista, upload.single("imagem"), async (req, res) => {
  try {
    setNoCache(res);

    const {
      dataAbastecimento, // YYYY-MM-DD
      km,
      veiculo: numeroPlaca,
      tipoCombustivel,
      motivoSemChecklist,
      observacao,
      numeroNotaFiscal,
      tipoUso, // ✅ NOVO (cidade|estrada)
    } = req.body;

    const motoristaId = req.session.usuario.id;
    const mapVeiculos = await getVeiculosMotorista(motoristaId);

    const isSemChecklist = motivoSemChecklist && String(motivoSemChecklist).trim() !== "";

    // ✅ valida data e veículo
    if (!dataAbastecimento || !numeroPlaca) {
      deletaImage(req);
      return safeRender(res, "criarChecklist", {
        message: { type: "warning", title: "Erro!", text: "Data e veículo são obrigatórios." },
        veiculos: mapVeiculos,
      });
    }

    // ✅ valida uso (estrada/cidade) obrigatório
    const uso = normalizeUso(tipoUso);
    if (!uso) {
      deletaImage(req);
      return safeRender(res, "criarChecklist", {
        message: { type: "warning", title: "Erro!", text: "Selecione se está rodando na estrada ou na cidade." },
        veiculos: mapVeiculos,
      });
    }

    const dataMoment = moment(dataAbastecimento, "YYYY-MM-DD", true);
    if (!dataMoment.isValid()) {
      deletaImage(req);
      return safeRender(res, "criarChecklist", {
        message: { type: "error", title: "Erro!", text: "Data inválida." },
        veiculos: mapVeiculos,
      });
    }

    // ✅ veículo
    const veiculo = await Veiculo.findOne({ where: { numeroPlaca } });
    if (!veiculo) {
      deletaImage(req);
      return safeRender(res, "criarChecklist", {
        message: { type: "error", title: "Veículo não encontrado!", text: "Veículo selecionado não foi encontrado." },
        veiculos: mapVeiculos,
      });
    }

    // ✅ motorista
    const motorista = await Motorista.findByPk(motoristaId);
    if (!motorista) {
      deletaImage(req);
      return safeRender(res, "criarChecklist", {
        message: { type: "error", title: "Erro!", text: "Motorista não encontrado." },
        veiculos: mapVeiculos,
      });
    }

    // 🔒 (Opcional) Segurança extra: validar permissão no POST também
    // const permBlock = await validatePermissaoDiaOrRender(req, res, motoristaId, dataMoment.format("YYYY-MM-DD"));
    // if (permBlock) { deletaImage(req); return; }

    // ✅ se não é justificativa: exige km, combustível e foto
    if (!isSemChecklist) {
      if (!km || !tipoCombustivel) {
        deletaImage(req);
        return safeRender(res, "criarChecklist", {
          message: { type: "warning", title: "Erro!", text: "KM e tipo de combustível são obrigatórios." },
          veiculos: mapVeiculos,
        });
      }

      if (!req.file || !req.file.filename) {
        deletaImage(req);
        return safeRender(res, "criarChecklist", {
          message: { type: "error", title: "Erro!", text: "Imagem é obrigatória." },
          veiculos: mapVeiculos,
        });
      }

      const kmAtualNum = parseKmToNumber(km);
      const ultimoKm = parseKmToNumber(veiculo.KmAtual || veiculo.KmAnterior || 0);

      if (!Number.isFinite(kmAtualNum) || kmAtualNum < 0) {
        deletaImage(req);
        return safeRender(res, "criarChecklist", {
          message: { type: "error", title: "KM inválido!", text: "O KM atual deve ser um número válido." },
          veiculos: mapVeiculos,
        });
      }

      if (kmAtualNum <= ultimoKm) {
        deletaImage(req);
        return safeRender(res, "criarChecklist", {
          message: {
            type: "error",
            title: "KM inválido!",
            text: `O KM atual (${kmAtualNum.toLocaleString("pt-BR")}) deve ser maior que o último registrado (${ultimoKm.toLocaleString("pt-BR")}).`,
          },
          veiculos: mapVeiculos,
        });
      }
    } else {
      // justificativa não precisa foto
      deletaImage(req);
    }

    // ✅ impede duplicidade por data + motorista
    const isoDate = dataMoment.format("YYYY-MM-DD");
    const existing = await Checklist.findOne({
      where: { idMotorista: motoristaId, dataChecklist: isoDate },
      order: [["createdAt", "DESC"]],
    });

    if (existing) {
      if (existing.status === true) {
        return safeRender(res, "criarChecklist", {
          message: { type: "warning", title: "Checklist já existe!", text: `Já existe um checklist completo para (${dataMoment.format("DD/MM/YYYY")}).` },
          veiculos: mapVeiculos,
        });
      }

      if (existing.justificativa && String(existing.justificativa).trim() !== "") {
        return safeRender(res, "criarChecklist", {
          message: { type: "warning", title: "Justificativa já existe!", text: `Já existe justificativa para (${dataMoment.format("DD/MM/YYYY")}): "${existing.justificativa}".` },
          veiculos: mapVeiculos,
        });
      }

      return safeRender(res, "criarChecklist", {
        message: { type: "warning", title: "Registro já existe!", text: `Já existe um registro para (${dataMoment.format("DD/MM/YYYY")}).` },
        veiculos: mapVeiculos,
      });
    }

    // ✅ processa imagem
    let fotoPathBD = null;

    if (!isSemChecklist) {
      const dataAtual = moment().format("DD-MM-YYYY");
      const outputPath = path.join(uploadPath, `checklist-${dataAtual}-${req.file.filename}`);

      // salva no banco no seu formato antigo: "../img/uploads/motorista/..."
      fotoPathBD = `../img/uploads/motorista/${path.basename(outputPath)}`;

      await sharp(req.file.path).jpeg({ quality: 20 }).toFile(outputPath);

      // remove original do multer
      deleteFileIfExists(req.file.path);
    }

    // ✅ estrada/cidade booleanos
    const isEstrada = uso === "estrada";
    const isCidade = uso === "cidade";

    // ✅ cria
    await Checklist.create({
      dataChecklist: isoDate,
      status: !isSemChecklist,

      estrada: isEstrada,
      cidade: isCidade,

      justificativa: isSemChecklist ? String(motivoSemChecklist).trim() : null,
      kilometragem: !isSemChecklist ? String(parseKmToNumber(km)) : null,
      tipoCombustivel: !isSemChecklist ? String(tipoCombustivel) : null,
      observacao: observacao ? String(observacao) : null,

      numeroNotaFiscal: numeroNotaFiscal ? String(numeroNotaFiscal) : null,
      fotoNivelCombustivel: fotoPathBD,

      idVeiculo: veiculo.id,
      idMotorista: motoristaId,
    });

    // ✅ atualiza KM do veículo (se checklist completo)
    if (!isSemChecklist) {
      const kmAtualNum = parseKmToNumber(km);
      await veiculo.update({
        KmAnterior: String(veiculo.KmAtual || veiculo.KmAnterior || "0"),
        KmAtual: String(kmAtualNum),
      });
    }

    const mensagem = isSemChecklist ? "Justificativa cadastrada com sucesso!" : "Checklist cadastrado com sucesso!";
    return renderPainel(req, res, { type: "success", title: "Sucesso!", text: mensagem });

  } catch (err) {
    console.error("❌ Erro ao criar checklist:", err);
    deletaImage(req);

    const motoristaId = req.session?.usuario?.id;
    const mapVeiculos = motoristaId ? await getVeiculosMotorista(motoristaId) : [];

    return safeRender(res, "criarChecklist", {
      message: { type: "error", title: "Erro!", text: "Erro ao salvar checklist." },
      veiculos: mapVeiculos,
    });
  }
});

module.exports = router;