const express = require('express');
const Veiculo = require('../Models/Veiculo');
const Motorista = require('../Models/Motorista');
const router = express.Router();
const fs = require('fs');
const multer = require('multer');
const path = require('path');
const sharp = require('sharp');
const moment = require('moment');
const { Op } = require('sequelize');

// ===============================
// Multer
// ===============================
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const uploadPath = 'public/img/veiculos/';
    if (!fs.existsSync(uploadPath)) fs.mkdirSync(uploadPath, { recursive: true });
    cb(null, uploadPath);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, 'veiculo-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowedTypes = /jpeg|jpg|png|webp/;
    const allowedMimeTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = allowedMimeTypes.includes(file.mimetype);
    if (extname && mimetype) return cb(null, true);
    cb(new Error('Apenas imagens são permitidas (JPG, JPEG, PNG, WEBP)'));
  }
});

// ===============================
// Helpers
// ===============================
const validarAutonomia = (valor) => {
  if (!valor || valor.toString().trim() === '') return null;
  const num = parseFloat(String(valor).replace(',', '.'));
  return (isNaN(num) || num < 0 || num > 50) ? null : num;
};

const validarKM = (valor) => {
  if (!valor || valor.toString().trim() === '') return null;
  const valorLimpo = valor.toString().replace(/[^\d,.-]/g, '').replace(',', '.');
  const num = parseFloat(valorLimpo);
  return (isNaN(num) || num < 0) ? null : num.toString();
};

const deletarImagensUpload = (files) => {
  if (files && files.length > 0) {
    files.forEach(file => {
      fs.unlink(file.path, err => {
        if (err) console.error('Erro ao deletar imagem:', err);
      });
    });
  }
};

// ===============================
// GET - Cadastro
// ===============================
router.get('/cadastro-veiculo', (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '-1');

    res.render('cadastroVeiculo', { message: null });
  } catch (error) {
    console.error('Erro ao carregar página de cadastro:', error);
    res.status(500).render('cadastroVeiculo', {
      message: { type: 'error', title: 'Erro!', text: 'Erro interno do servidor.' }
    });
  }
});

// ===============================
// API - Buscar Motoristas
// ===============================
router.get('/api/motoristas/search', async (req, res) => {
  try {
    const query = req.query.q;
    if (!query || query.length < 2) return res.json([]);

    const motoristas = await Motorista.findAll({
      where: {
        nomeCompleto: { [Op.like]: `%${query}%` }
      },
      attributes: ['id', 'nomeCompleto', 'fotoPerfil'],
      limit: 10,
      order: [['nomeCompleto', 'ASC']]
    });

    res.json(motoristas);
  } catch (error) {
    console.error('Erro ao buscar motoristas:', error);
    res.status(500).json([]);
  }
});

// ===============================
// POST - Cadastro
// ===============================
router.post('/cad-veiculo', upload.array('fotosVeiculo', 4), async (req, res) => {
  try {
    console.log('📝 Iniciando cadastro de veículo...');

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '-1');

    const numeroPlaca = req.body.numeroPlaca;
    const marcaModelo = req.body.marcaModelo;
    const cor = req.body.cor;
    const idMotorista = req.body.idMotorista;

    // ✅ KM (fallback para não quebrar caso esteja com name diferente em algum momento)
    const KmAnteriorRaw = req.body.KmAnterior ?? req.body.kmAnterior ?? null;
    const KmAtualRaw = req.body.KmAtual ?? req.body.kmAtual ?? null;

    const tipoCombustivel = req.body.tipoCombustivel;

    // Cidade
    const autonomiaEtanol = req.body.autonomiaEtanol;
    const autonomiaGasolina = req.body.autonomiaGasolina;
    const autonomiaDiesel = req.body.autonomiaDiesel;
    const autonomiaGas = req.body.autonomiaGas;

    // ✅ Estrada (novo model)
    const autonomiaEtanolEstrada = req.body.autonomiaEtanolEstrada;
    const autonomiaGasolinaEstrada = req.body.autonomiaGasolinaEstrada;
    const autonomiaDieselEstrada = req.body.autonomiaDieselEstrada;
    const autonomiaGasEstrada = req.body.autonomiaGasEstrada;

    if (!numeroPlaca || !idMotorista) {
      deletarImagensUpload(req.files);
      return res.render('cadastroVeiculo', {
        message: { type: 'error', title: 'Erro de Validação!', text: 'Placa e motorista responsável são obrigatórios.' }
      });
    }

    const kmAnteriorNum = validarKM(KmAnteriorRaw);
    const kmAtualNum = validarKM(KmAtualRaw);

    if (kmAnteriorNum !== null && kmAtualNum !== null) {
      const kmAnt = parseFloat(kmAnteriorNum);
      const kmAtu = parseFloat(kmAtualNum);

      if (!Number.isNaN(kmAnt) && !Number.isNaN(kmAtu) && kmAnt >= kmAtu) {
        deletarImagensUpload(req.files);
        return res.render('cadastroVeiculo', {
          message: { type: 'error', title: 'Erro de Validação KM!', text: 'O KM anterior deve ser menor que o KM atual.' }
        });
      }
    }

    const motorista = await Motorista.findByPk(idMotorista);
    if (!motorista) {
      deletarImagensUpload(req.files);
      return res.render('cadastroVeiculo', {
        message: { type: 'error', title: 'Motorista Inválido!', text: 'O motorista selecionado não foi encontrado.' }
      });
    }

    const placaExistente = await Veiculo.findOne({
      where: { numeroPlaca: numeroPlaca.toUpperCase() }
    });

    if (placaExistente) {
      deletarImagensUpload(req.files);
      return res.render('cadastroVeiculo', {
        message: { type: 'error', title: 'Placa Já Cadastrada!', text: 'Esta placa já está cadastrada no sistema.' }
      });
    }

    // Imagens
    const fotosProcessadas = {};
    if (req.files && req.files.length > 0) {
      try {
        console.log(`🖼️ Processando ${req.files.length} imagem(ns)...`);

        for (let i = 0; i < Math.min(req.files.length, 4); i++) {
          const file = req.files[i];
          const dataAtual = moment().format('YYYY-MM-DD');
          const nomeArquivoFinal = `veiculo-${dataAtual}-${Date.now()}-${i + 1}.jpg`;
          const caminhoFinal = path.join('public/img/veiculos/', nomeArquivoFinal);

          await sharp(file.path)
            .resize(800, 600, { fit: 'cover', position: 'center' })
            .jpeg({ quality: 80, progressive: true })
            .toFile(caminhoFinal);

          fs.unlink(file.path, err => {
            if (err) console.error('Erro ao deletar imagem temporária:', err);
          });

          fotosProcessadas[`foto${i + 1}Veiculo`] = `/img/veiculos/${nomeArquivoFinal}`;
        }
      } catch (error) {
        console.error('❌ Erro ao processar imagens:', error);
        deletarImagensUpload(req.files);
        return res.render('cadastroVeiculo', {
          message: { type: 'error', title: 'Erro nas Imagens!', text: 'Erro ao processar as imagens. Tente novamente.' }
        });
      }
    }

    const novoVeiculo = await Veiculo.create({
      numeroPlaca: numeroPlaca.toUpperCase(),
      marcaModelo: marcaModelo ? marcaModelo.toUpperCase() : null,
      cor: cor ? cor.toUpperCase() : null,
      idMotorista,

      KmAnterior: kmAnteriorNum,
      KmAtual: kmAtualNum,

      autonomiaEtanol: validarAutonomia(autonomiaEtanol),
      autonomiaGasolina: validarAutonomia(autonomiaGasolina),
      autonomiaDiesel: validarAutonomia(autonomiaDiesel),
      autonomiaGas: validarAutonomia(autonomiaGas),

      autonomiaEtanolEstrada: validarAutonomia(autonomiaEtanolEstrada),
      autonomiaGasolinaEstrada: validarAutonomia(autonomiaGasolinaEstrada),
      autonomiaDieselEstrada: validarAutonomia(autonomiaDieselEstrada),
      autonomiaGasEstrada: validarAutonomia(autonomiaGasEstrada),

      tipoCombustivel: tipoCombustivel || null,
      ...fotosProcessadas
    });

    return res.render('cadastroVeiculo', {
      message: { type: 'success', title: 'Sucesso!', text: `Veículo ${numeroPlaca} cadastrado com sucesso! ID: ${novoVeiculo.id}` }
    });

  } catch (error) {
    console.error('❌ Erro no cadastro de veículo:', error);
    deletarImagensUpload(req.files);

    return res.render('cadastroVeiculo', {
      message: { type: 'error', title: 'Erro Interno!', text: 'Erro interno do servidor. Tente novamente.' }
    });
  }
});

// ===============================
// GET - Listar
// ===============================
router.get('/listar-veiculos', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '-1');

    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 12;
    const search = req.query.search || '';
    const offset = (page - 1) * limit;

    const whereClause = {};
    if (search) {
      whereClause[Op.or] = [
        { numeroPlaca: { [Op.like]: `%${search}%` } },
        { marcaModelo: { [Op.like]: `%${search}%` } },
        { cor: { [Op.like]: `%${search}%` } }
      ];
    }

    const { count, rows: veiculos } = await Veiculo.findAndCountAll({
      where: whereClause,
      include: [{
        model: Motorista,
        as: 'motorista',
        attributes: ['id', 'nomeCompleto', 'fotoPerfil'],
        required: false
      }],
      order: [['numeroPlaca', 'ASC']],
      limit,
      offset
    });

    const totalPages = Math.ceil(count / limit);

    const stats = {
      total: count,
      cadastradosHoje: await Veiculo.count({
        where: {
          createdAt: {
            [Op.gte]: moment().startOf('day').toDate(),
            [Op.lte]: moment().endOf('day').toDate()
          }
        }
      }),
      cadastradosSemana: await Veiculo.count({
        where: {
          createdAt: {
            [Op.gte]: moment().startOf('week').toDate(),
            [Op.lte]: moment().endOf('week').toDate()
          }
        }
      }),
      cadastradosMes: await Veiculo.count({
        where: {
          createdAt: {
            [Op.gte]: moment().startOf('month').toDate(),
            [Op.lte]: moment().endOf('month').toDate()
          }
        }
      })
    };

    res.render('listarVeiculos', {
      veiculos,
      pagination: {
        currentPage: page,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
        limit
      },
      filters: { search },
      stats,
      message: req.query.message ? JSON.parse(decodeURIComponent(req.query.message)) : null
    });

  } catch (error) {
    console.error('❌ Erro ao listar veículos:', error);
    res.status(500).render('listarVeiculos', {
      veiculos: [],
      pagination: { currentPage: 1, totalPages: 1, hasNextPage: false, hasPrevPage: false, limit: 12 },
      filters: { search: '' },
      stats: { total: 0, cadastradosHoje: 0, cadastradosSemana: 0, cadastradosMes: 0 },
      message: { type: 'error', title: 'Erro!', text: 'Erro ao carregar veículos.' }
    });
  }
});

// ===============================
// GET - Editar
// ===============================
router.get('/editar-veiculo/:id', async (req, res) => {
  try {
    const veiculoId = req.params.id;

    const veiculo = await Veiculo.findByPk(veiculoId, {
      include: [{
        model: Motorista,
        as: 'motorista',
        attributes: ['id', 'nomeCompleto', 'fotoPerfil'],
        required: false
      }]
    });

    if (!veiculo) {
      const message = encodeURIComponent(JSON.stringify({
        type: 'error',
        title: 'Veículo não encontrado!',
        text: 'O veículo solicitado não foi encontrado.'
      }));
      return res.redirect(`/listar-veiculos?message=${message}`);
    }

    const motoristaInicial = veiculo.motorista ? {
      id: veiculo.motorista.id,
      nomeCompleto: veiculo.motorista.nomeCompleto,
      fotoPerfil: veiculo.motorista.fotoPerfil
    } : null;

    res.render('editarVeiculo', { veiculo, motoristaInicial, message: null });

  } catch (error) {
    console.error('❌ Erro ao carregar veículo para edição:', error);
    const message = encodeURIComponent(JSON.stringify({
      type: 'error',
      title: 'Erro!',
      text: 'Erro interno do servidor.'
    }));
    res.redirect(`/listar-veiculos?message=${message}`);
  }
});

// ===============================
// POST - Atualizar
// ===============================
router.post('/atualizar-veiculo/:id', upload.array('fotosVeiculo', 4), async (req, res) => {
  try {
    const veiculoId = req.params.id;

    const numeroPlaca = req.body.numeroPlaca;
    const marcaModelo = req.body.marcaModelo;
    const cor = req.body.cor;
    const idMotorista = req.body.idMotorista;

    const KmAnteriorRaw = req.body.KmAnterior ?? req.body.kmAnterior ?? null;
    const KmAtualRaw = req.body.KmAtual ?? req.body.kmAtual ?? null;

    const tipoCombustivel = req.body.tipoCombustivel;

    const autonomiaEtanol = req.body.autonomiaEtanol;
    const autonomiaGasolina = req.body.autonomiaGasolina;
    const autonomiaDiesel = req.body.autonomiaDiesel;
    const autonomiaGas = req.body.autonomiaGas;

    const autonomiaEtanolEstrada = req.body.autonomiaEtanolEstrada;
    const autonomiaGasolinaEstrada = req.body.autonomiaGasolinaEstrada;
    const autonomiaDieselEstrada = req.body.autonomiaDieselEstrada;
    const autonomiaGasEstrada = req.body.autonomiaGasEstrada;

    console.log('📝 Atualizando veículo ID:', veiculoId);

    const veiculo = await Veiculo.findByPk(veiculoId, {
      include: [{
        model: Motorista,
        as: 'motorista',
        attributes: ['id', 'nomeCompleto', 'fotoPerfil'],
        required: false
      }]
    });

    if (!veiculo) {
      deletarImagensUpload(req.files);
      return res.render('editarVeiculo', {
        veiculo: { id: veiculoId },
        motoristaInicial: null,
        message: { type: 'error', title: 'Erro!', text: 'Veículo não encontrado.' }
      });
    }

    if (!numeroPlaca || !idMotorista) {
      deletarImagensUpload(req.files);
      return res.render('editarVeiculo', {
        veiculo,
        motoristaInicial: veiculo.motorista,
        message: { type: 'error', title: 'Erro de Validação!', text: 'Placa e motorista responsável são obrigatórios.' }
      });
    }

    const kmAnteriorNum = validarKM(KmAnteriorRaw);
    const kmAtualNum = validarKM(KmAtualRaw);

    if (kmAnteriorNum !== null && kmAtualNum !== null) {
      const kmAnt = parseFloat(kmAnteriorNum);
      const kmAtu = parseFloat(kmAtualNum);

      if (!Number.isNaN(kmAnt) && !Number.isNaN(kmAtu) && kmAnt >= kmAtu) {
        deletarImagensUpload(req.files);
        return res.render('editarVeiculo', {
          veiculo,
          motoristaInicial: veiculo.motorista,
          message: { type: 'error', title: 'Erro de Validação KM!', text: 'O KM anterior deve ser menor que o KM atual.' }
        });
      }
    }

    const motorista = await Motorista.findByPk(idMotorista);
    if (!motorista) {
      deletarImagensUpload(req.files);
      return res.render('editarVeiculo', {
        veiculo,
        motoristaInicial: veiculo.motorista,
        message: { type: 'error', title: 'Motorista Inválido!', text: 'O motorista selecionado não foi encontrado.' }
      });
    }

    const placaExistente = await Veiculo.findOne({
      where: {
        numeroPlaca: numeroPlaca.toUpperCase(),
        id: { [Op.ne]: veiculoId }
      }
    });

    if (placaExistente) {
      deletarImagensUpload(req.files);
      return res.render('editarVeiculo', {
        veiculo,
        motoristaInicial: veiculo.motorista,
        message: { type: 'error', title: 'Placa Já Cadastrada!', text: 'Esta placa já está sendo usada por outro veículo.' }
      });
    }

    const fotosProcessadas = {};
    if (req.files && req.files.length > 0) {
      try {
        console.log(`🖼️ Processando ${req.files.length} nova(s) imagem(ns)...`);

        for (let i = 0; i < Math.min(req.files.length, 4); i++) {
          const file = req.files[i];
          const dataAtual = moment().format('YYYY-MM-DD');
          const nomeArquivoFinal = `veiculo-${dataAtual}-${Date.now()}-${i + 1}.jpg`;
          const caminhoFinal = path.join('public/img/veiculos/', nomeArquivoFinal);

          await sharp(file.path)
            .resize(800, 600, { fit: 'cover', position: 'center' })
            .jpeg({ quality: 80, progressive: true })
            .toFile(caminhoFinal);

          fs.unlink(file.path, err => {
            if (err) console.error('Erro ao deletar imagem temporária:', err);
          });

          const fotoAntigaKey = `foto${i + 1}Veiculo`;
          const fotoAntiga = veiculo[fotoAntigaKey];

          if (fotoAntiga && fotoAntiga !== '/img/background/semFoto.jpg') {
            const caminhoImagemAntiga = path.join('public', fotoAntiga);
            if (fs.existsSync(caminhoImagemAntiga)) {
              fs.unlink(caminhoImagemAntiga, err => {
                if (err) console.error('Erro ao deletar imagem antiga:', err);
              });
            }
          }

          fotosProcessadas[fotoAntigaKey] = `/img/veiculos/${nomeArquivoFinal}`;
        }
      } catch (error) {
        console.error('❌ Erro ao processar novas imagens:', error);
        deletarImagensUpload(req.files);
        return res.render('editarVeiculo', {
          veiculo,
          motoristaInicial: veiculo.motorista,
          message: { type: 'error', title: 'Erro nas Imagens!', text: 'Erro ao processar as novas imagens.' }
        });
      }
    }

    await veiculo.update({
      numeroPlaca: numeroPlaca.toUpperCase(),
      marcaModelo: marcaModelo ? marcaModelo.toUpperCase() : null,
      cor: cor ? cor.toUpperCase() : null,
      idMotorista,

      KmAnterior: kmAnteriorNum,
      KmAtual: kmAtualNum,

      autonomiaEtanol: validarAutonomia(autonomiaEtanol),
      autonomiaGasolina: validarAutonomia(autonomiaGasolina),
      autonomiaDiesel: validarAutonomia(autonomiaDiesel),
      autonomiaGas: validarAutonomia(autonomiaGas),

      autonomiaEtanolEstrada: validarAutonomia(autonomiaEtanolEstrada),
      autonomiaGasolinaEstrada: validarAutonomia(autonomiaGasolinaEstrada),
      autonomiaDieselEstrada: validarAutonomia(autonomiaDieselEstrada),
      autonomiaGasEstrada: validarAutonomia(autonomiaGasEstrada),

      tipoCombustivel: tipoCombustivel || null,
      ...fotosProcessadas
    });

    const message = encodeURIComponent(JSON.stringify({
      type: 'success',
      title: 'Sucesso!',
      text: `Veículo ${numeroPlaca} atualizado com sucesso!`
    }));

    res.redirect(`/listar-veiculos?message=${message}`);

  } catch (error) {
    console.error('❌ Erro ao atualizar veículo:', error);
    deletarImagensUpload(req.files);

    const veiculo = await Veiculo.findByPk(req.params.id, {
      include: [{
        model: Motorista,
        as: 'motorista',
        attributes: ['id', 'nomeCompleto', 'fotoPerfil'],
        required: false
      }]
    });

    res.render('editarVeiculo', {
      veiculo: veiculo || { id: req.params.id },
      motoristaInicial: veiculo ? veiculo.motorista : null,
      message: { type: 'error', title: 'Erro!', text: 'Erro interno do servidor.' }
    });
  }
});

// ===============================
// POST - Excluir
// ===============================
router.post('/excluir-veiculo/:id', async (req, res) => {
  try {
    const veiculoId = req.params.id;

    const veiculo = await Veiculo.findByPk(veiculoId);
    if (!veiculo) {
      return res.json({ success: false, message: 'Veículo não encontrado.' });
    }

    for (let i = 1; i <= 4; i++) {
      const foto = veiculo[`foto${i}Veiculo`];
      if (foto && foto !== '/img/background/semFoto.jpg') {
        const caminhoImagem = path.join('public', foto);
        if (fs.existsSync(caminhoImagem)) {
          fs.unlink(caminhoImagem, err => {
            if (err) console.error('Erro ao deletar imagem:', err);
          });
        }
      }
    }

    await veiculo.destroy();

    res.json({ success: true, message: `Veículo ${veiculo.numeroPlaca} excluído com sucesso!` });
  } catch (error) {
    console.error('❌ Erro ao excluir veículo:', error);
    res.json({ success: false, message: 'Erro interno do servidor.' });
  }
});

module.exports = router;