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

// Configuração do multer para upload de imagens
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const uploadPath = 'public/img/veiculos/';
    if (!fs.existsSync(uploadPath)) {
      fs.mkdirSync(uploadPath, { recursive: true });
    }
    cb(null, uploadPath);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, 'veiculo-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB por arquivo
  fileFilter: (req, file, cb) => {
    const allowedTypes = /jpeg|jpg|png|webp/;
    const allowedMimeTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = allowedMimeTypes.includes(file.mimetype);
    if (extname && mimetype) {
      return cb(null, true);
    } else {
      cb(new Error('Apenas imagens são permitidas (JPG, JPEG, PNG, WEBP)'));
    }
  }
});

// =======================================
//      FUNÇÕES AUXILIARES
// =======================================

// Função para validar autonomia
const validarAutonomia = (valor) => {
  if (!valor || valor.toString().trim() === '') return null;
  const num = parseFloat(valor);
  return (isNaN(num) || num < 0 || num > 50) ? null : num;
};

// Função para validar KM
const validarKM = (valor) => {
  if (!valor || valor.toString().trim() === '') return null;
  const valorLimpo = valor.toString().replace(/[^\d,.-]/g, '').replace(',', '.');
  const num = parseFloat(valorLimpo);
  return (isNaN(num) || num < 0) ? null : num.toString();
};

// Função para deletar imagens de upload em caso de erro
const deletarImagensUpload = (files) => {
  if (files && files.length > 0) {
    files.forEach(file => {
      fs.unlink(file.path, err => {
        if (err) console.error('Erro ao deletar imagem:', err);
      });
    });
  }
};

// =======================================
//      ROTA: Página de Cadastro
// =======================================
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

// =======================================
//      ROTA: API para Buscar Motoristas
// =======================================
router.get('/api/motoristas/search', async (req, res) => {
  try {
    const query = req.query.q;

    if (!query || query.length < 2) {
      return res.json([]);
    }

    const motoristas = await Motorista.findAll({
      where: {
        nomeCompleto: {
          [Op.like]: `%${query}%`
        }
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

// =======================================
//      ROTA: Processar Cadastro
// =======================================
router.post('/cad-veiculo', upload.array('fotosVeiculo', 4), async (req, res) => {
  try {
    console.log('📝 Iniciando cadastro de veículo...');

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '-1');

    const {
      numeroPlaca, marcaModelo, cor, idMotorista, kmAnterior, kmAtual,
      autonomiaEtanol, autonomiaGasolina, autonomiaDiesel, autonomiaGas, tipoCombustivel
    } = req.body;

    // Validações básicas
    if (!numeroPlaca || !idMotorista) {
      deletarImagensUpload(req.files);
      return res.render('cadastroVeiculo', {
        message: {
          type: 'error',
          title: 'Erro de Validação!',
          text: 'Placa e motorista responsável são obrigatórios.'
        }
      });
    }

    // ✅ Validações de KM
    const kmAnteriorNum = validarKM(kmAnterior);
    const kmAtualNum = validarKM(kmAtual);

    // Validar se KM anterior é menor que KM atual (quando ambos estão preenchidos)
    if (kmAnteriorNum !== null && kmAtualNum !== null) {
      const kmAnt = parseFloat(kmAnteriorNum);
            if (kmAnt >= kmAtu) {
        deletarImagensUpload(req.files);
        return res.render('cadastroVeiculo', {
          message: {
            type: 'error',
            title: 'Erro de Validação KM!',
            text: 'O KM anterior deve ser menor que o KM atual.'
          }
        });
      }
    }

    // Verificar se o motorista existe
    const motorista = await Motorista.findByPk(idMotorista);
    if (!motorista) {
      deletarImagensUpload(req.files);
      return res.render('cadastroVeiculo', {
        message: {
          type: 'error',
          title: 'Motorista Inválido!',
          text: 'O motorista selecionado não foi encontrado.'
        }
      });
    }

    // Verificar se a placa já existe
    const placaExistente = await Veiculo.findOne({
      where: { numeroPlaca: numeroPlaca.toUpperCase() }
    });

    if (placaExistente) {
      deletarImagensUpload(req.files);
      return res.render('cadastroVeiculo', {
        message: {
          type: 'error',
          title: 'Placa Já Cadastrada!',
          text: 'Esta placa já está cadastrada no sistema.'
        }
      });
    }

    // Processar imagens se foram enviadas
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

          // Deletar arquivo temporário
          fs.unlink(file.path, err => {
            if (err) console.error('Erro ao deletar imagem temporária:', err);
          });

          fotosProcessadas[`foto${i + 1}Veiculo`] = `/img/veiculos/${nomeArquivoFinal}`;
        }

        console.log('✅ Imagens processadas:', fotosProcessadas);

      } catch (error) {
        console.error('❌ Erro ao processar imagens:', error);
        deletarImagensUpload(req.files);
        return res.render('cadastroVeiculo', {
          message: {
            type: 'error',
            title: 'Erro nas Imagens!',
            text: 'Erro ao processar as imagens. Tente novamente.'
          }
        });
      }
    }

    // Criar veículo no banco de dados
    const novoVeiculo = await Veiculo.create({
      numeroPlaca: numeroPlaca.toUpperCase(),
      marcaModelo: marcaModelo ? marcaModelo.toUpperCase() : null,
      cor: cor ? cor.toUpperCase() : null,
      idMotorista: idMotorista,
      KmAnterior: kmAnteriorNum,
      KmAtual: kmAtualNum,
      autonomiaEtanol: validarAutonomia(autonomiaEtanol),
      autonomiaGasolina: validarAutonomia(autonomiaGasolina),
      autonomiaDiesel: validarAutonomia(autonomiaDiesel),
      autonomiaGas: validarAutonomia(autonomiaGas),
      tipoCombustivel: tipoCombustivel || null,
      ...fotosProcessadas
    });

    console.log('✅ Veículo cadastrado com sucesso:', {
      id: novoVeiculo.id,
      placa: novoVeiculo.numeroPlaca,
      motorista: motorista.nomeCompleto,
      kmAnterior: novoVeiculo.KmAnterior,
      kmAtual: novoVeiculo.KmAtual
    });

    return res.render('cadastroVeiculo', {
      message: {
        type: 'success',
        title: 'Sucesso!',
        text: `Veículo ${numeroPlaca} cadastrado com sucesso! ID: ${novoVeiculo.id}`
      }
    });

  } catch (error) {
    console.error('❌ Erro no cadastro de veículo:', error);
    deletarImagensUpload(req.files);

    return res.render('cadastroVeiculo', {
      message: {
        type: 'error',
        title: 'Erro Interno!',
        text: 'Erro interno do servidor. Tente novamente.'
      }
    });
  }
});

// =======================================
//      ROTA: Listar Veículos
// =======================================
router.get('/listar-veiculos', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '-1');

    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 12;
    const search = req.query.search || '';
    const offset = (page - 1) * limit;

    // Construir filtros
    const whereClause = {};

    if (search) {
      whereClause[Op.or] = [
        { numeroPlaca: { [Op.like]: `%${search}%` } },
        { marcaModelo: { [Op.like]: `%${search}%` } },
        { cor: { [Op.like]: `%${search}%` } }
      ];
    }

    // Buscar veículos com informações do motorista
    const { count, rows: veiculos } = await Veiculo.findAndCountAll({
      where: whereClause,
      include: [{
        model: Motorista,
        as: 'motorista',
        attributes: ['id', 'nomeCompleto', 'fotoPerfil'],
        required: false // LEFT JOIN para incluir veículos sem motorista
      }],
      order: [['numeroPlaca', 'ASC']],
      limit: limit,
      offset: offset
    });

    // Calcular paginação
    const totalPages = Math.ceil(count / limit);
    const hasNextPage = page < totalPages;
    const hasPrevPage = page > 1;

    // Estatísticas gerais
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

    console.log('📊 Listagem de veículos:', {
      total: count,
      pagina: page,
      limite: limit,
      busca: search
    });

    res.render('listarVeiculos', {
      veiculos,
      pagination: {
        currentPage: page,
        totalPages,
        hasNextPage,
        hasPrevPage,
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

// =======================================
//      ROTA: Editar Veículo (GET)
// =======================================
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

    // Buscar dados do motorista inicial para o autocomplete
    const motoristaInicial = veiculo.motorista ? {
      id: veiculo.motorista.id,
      nomeCompleto: veiculo.motorista.nomeCompleto,
      fotoPerfil: veiculo.motorista.fotoPerfil
    } : null;

    res.render('editarVeiculo', {
      veiculo,
      motoristaInicial,
      message: null
    });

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

// =======================================
//      ROTA: Atualizar Veículo (POST)
// =======================================
router.post('/atualizar-veiculo/:id', upload.array('fotosVeiculo', 4), async (req, res) => {
  try {
    const veiculoId = req.params.id;
    const {
      numeroPlaca, marcaModelo, cor, idMotorista, kmAnterior, kmAtual,
      autonomiaEtanol, autonomiaGasolina, autonomiaDiesel, autonomiaGas, tipoCombustivel
    } = req.body;

    console.log('📝 Atualizando veículo ID:', veiculoId);

    // Buscar veículo existente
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
        message: {
          type: 'error',
          title: 'Erro!',
          text: 'Veículo não encontrado.'
        }
      });
    }

    // Validações básicas
    if (!numeroPlaca || !idMotorista) {
      deletarImagensUpload(req.files);
      return res.render('editarVeiculo', {
        veiculo,
        motoristaInicial: veiculo.motorista,
        message: {
          type: 'error',
          title: 'Erro de Validação!',
          text: 'Placa e motorista responsável são obrigatórios.'
        }
      });
    }

    // ✅ Validações de KM
    const kmAnteriorNum = validarKM(kmAnterior);
    const kmAtualNum = validarKM(kmAtual);

    // Validar se KM anterior é menor que KM atual (quando ambos estão preenchidos)
    if (kmAnteriorNum !== null && kmAtualNum !== null) {
      const kmAnt = parseFloat(kmAnteriorNum);
      const kmAtu = parseFloat(kmAtualNum);

      if (kmAnt >= kmAtu) {
        deletarImagensUpload(req.files);
        return res.render('editarVeiculo', {
          veiculo,
          motoristaInicial: veiculo.motorista,
          message: {
            type: 'error',
            title: 'Erro de Validação KM!',
            text: 'O KM anterior deve ser menor que o KM atual.'
          }
        });
      }
    }

    // Verificar se o motorista existe
    const motorista = await Motorista.findByPk(idMotorista);
    if (!motorista) {
      deletarImagensUpload(req.files);
      return res.render('editarVeiculo', {
        veiculo,
        motoristaInicial: veiculo.motorista,
        message: {
          type: 'error',
          title: 'Motorista Inválido!',
          text: 'O motorista selecionado não foi encontrado.'
        }
      });
    }

    // Verificar duplicata de placa (exceto o próprio veículo)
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
        message: {
          type: 'error',
          title: 'Placa Já Cadastrada!',
          text: 'Esta placa já está sendo usada por outro veículo.'
        }
      });
    }

    // Processar novas imagens se foram enviadas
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

          // Deletar arquivo temporário
          fs.unlink(file.path, err => {
            if (err) console.error('Erro ao deletar imagem temporária:', err);
          });

          // Deletar imagem antiga se existir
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

        console.log('✅ Novas imagens processadas:', fotosProcessadas);

      } catch (error) {
        console.error('❌ Erro ao processar novas imagens:', error);
        deletarImagensUpload(req.files);
        return res.render('editarVeiculo', {
          veiculo,
          motoristaInicial: veiculo.motorista,
          message: {
            type: 'error',
            title: 'Erro nas Imagens!',
            text: 'Erro ao processar as novas imagens.'
          }
        });
      }
    }

    // Atualizar veículo
    await veiculo.update({
      numeroPlaca: numeroPlaca.toUpperCase(),
      marcaModelo: marcaModelo ? marcaModelo.toUpperCase() : null,
      cor: cor ? cor.toUpperCase() : null,
      idMotorista: idMotorista,
      KmAnterior: kmAnteriorNum,
      KmAtual: kmAtualNum,
      autonomiaEtanol: validarAutonomia(autonomiaEtanol),
      autonomiaGasolina: validarAutonomia(autonomiaGasolina),
      autonomiaDiesel: validarAutonomia(autonomiaDiesel),
      autonomiaGas: validarAutonomia(autonomiaGas),
      tipoCombustivel: tipoCombustivel || null,
      ...fotosProcessadas
    });

    console.log('✅ Veículo atualizado com sucesso:', {
      id: veiculo.id,
      placa: veiculo.numeroPlaca,
      motorista: motorista.nomeCompleto,
      kmAnterior: veiculo.KmAnterior,
      kmAtual: veiculo.KmAtual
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
      message: {
        type: 'error',
        title: 'Erro!',
        text: 'Erro interno do servidor.'
      }
    });
  }
});

// =======================================
//      ROTA: Excluir Veículo
// =======================================
router.post('/excluir-veiculo/:id', async (req, res) => {
  try {
    const veiculoId = req.params.id;

    const veiculo = await Veiculo.findByPk(veiculoId);
    if (!veiculo) {
      return res.json({
        success: false,
        message: 'Veículo não encontrado.'
      });
    }

    // Deletar fotos se existirem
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

    // Excluir veículo
    await veiculo.destroy();

    console.log(`🗑️ Veículo excluído: ${veiculo.numeroPlaca}`);

    res.json({
      success: true,
      message: `Veículo ${veiculo.numeroPlaca} excluído com sucesso!`
    });

  } catch (error) {
    console.error('❌ Erro ao excluir veículo:', error);
    res.json({
      success: false,
      message: 'Erro interno do servidor.'
    });
  }
});

module.exports = router;