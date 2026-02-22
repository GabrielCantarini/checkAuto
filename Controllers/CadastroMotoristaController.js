const express = require('express');
const bcrypt = require('bcrypt'); // ✅ Importação do bcrypt adicionada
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
    const uploadPath = 'public/img/profile/motorista/';
    if (!fs.existsSync(uploadPath)) {
      fs.mkdirSync(uploadPath, { recursive: true });
    }
    cb(null, uploadPath);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, 'motorista-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 5 * 1024 * 1024 },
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

// ROTA: Cadastro de motorista (mantida)
router.get('/cadastro-motorista', (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '-1');
    res.render('cadastroMotorista', { message: null });
  } catch (error) {
    console.error('Erro ao carregar página de cadastro:', error);
    res.status(500).render('cadastroMotorista', {
      message: { type: 'error', title: 'Erro!', text: 'Erro interno do servidor.' }
    });
  }
});

// NOVA ROTA: Listar motoristas
router.get('/listar-motoristas', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '-1');

    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 12;
    const search = req.query.search || '';
    const filial = req.query.filial || '';
    const offset = (page - 1) * limit;

    // Construir filtros
    const whereClause = {};
    
    if (search) {
      whereClause[Op.or] = [
        { nomeCompleto: { [Op.like]: `%${search}%` } },
        { email: { [Op.like]: `%${search}%` } },
        { CPF: { [Op.like]: `%${search}%` } },
        { CNH: { [Op.like]: `%${search}%` } }
      ];
    }

    if (filial) {
      whereClause.filial = filial;
    }

    // Buscar motoristas com paginação
    const { count, rows: motoristas } = await Motorista.findAndCountAll({
      where: whereClause,
      order: [['nomeCompleto', 'ASC']],
      limit: limit,
      offset: offset,
      attributes: [
        'id', 'nomeCompleto', 'email', 'telefone', 'CNH', 'CPF', 
        'filial', 'cargo', 'fotoPerfil', 'createdAt', 'updatedAt'
      ]
    });

    // Buscar filiais únicas para filtro
    const filiaisUnicas = await Motorista.findAll({
      attributes: ['filial'],
      group: ['filial'],
      order: [['filial', 'ASC']],
      where: {
        filial: { [Op.ne]: null }
      }
    });

    // Calcular paginação
    const totalPages = Math.ceil(count / limit);
    const hasNextPage = page < totalPages;
    const hasPrevPage = page > 1;

    // Estatísticas gerais
    const stats = {
      total: count,
      cadastradosHoje: await Motorista.count({
        where: {
          createdAt: {
            [Op.gte]: moment().startOf('day').toDate(),
            [Op.lte]: moment().endOf('day').toDate()
          }
        }
      }),
      cadastradosSemana: await Motorista.count({
        where: {
          createdAt: {
            [Op.gte]: moment().startOf('week').toDate(),
            [Op.lte]: moment().endOf('week').toDate()
          }
        }
      }),
      cadastradosMes: await Motorista.count({
        where: {
          createdAt: {
            [Op.gte]: moment().startOf('month').toDate(),
            [Op.lte]: moment().endOf('month').toDate()
          }
        }
      })
    };

    console.log('📊 Listagem de motoristas:', {
      total: count,
      pagina: page,
      limite: limit,
      busca: search
    });

    res.render('listarMotoristas', {
      motoristas,
      pagination: {
        currentPage: page,
        totalPages,
        hasNextPage,
        hasPrevPage,
        limit
      },
      filters: { search, filial },
      filiais: filiaisUnicas,
      stats,
      message: req.query.message ? JSON.parse(decodeURIComponent(req.query.message)) : null
    });

  } catch (error) {
    console.error('❌ Erro ao listar motoristas:', error);
    res.status(500).render('listarMotoristas', {
      motoristas: [],
      pagination: { currentPage: 1, totalPages: 1, hasNextPage: false, hasPrevPage: false, limit: 12 },
      filters: { search: '', filial: '' },
      filiais: [],
      stats: { total: 0, cadastradosHoje: 0, cadastradosSemana: 0, cadastradosMes: 0 },
      message: { type: 'error', title: 'Erro!', text: 'Erro ao carregar motoristas.' }
    });
  }
});

// NOVA ROTA: Editar motorista (GET)
router.get('/editar-motorista/:id', async (req, res) => {
  try {
    const motoristaId = req.params.id;
    
    const motorista = await Motorista.findByPk(motoristaId, {
      attributes: [
        'id', 'nomeCompleto', 'email', 'telefone', 'CNH', 'CPF', 
        'filial', 'cargo', 'fotoPerfil', 'createdAt', 'updatedAt'
      ]
    });

    if (!motorista) {
      const message = encodeURIComponent(JSON.stringify({
        type: 'error',
        title: 'Motorista não encontrado!',
        text: 'O motorista solicitado não foi encontrado.'
      }));
      return res.redirect(`/listar-motoristas?message=${message}`);
    }

    res.render('editarMotorista', {
      motorista,
      message: null
    });

  } catch (error) {
    console.error('❌ Erro ao carregar motorista para edição:', error);
    const message = encodeURIComponent(JSON.stringify({
      type: 'error',
      title: 'Erro!',
      text: 'Erro interno do servidor.'
    }));
    res.redirect(`/listar-motoristas?message=${message}`);
  }
});

// NOVA ROTA: Atualizar motorista (POST) — COMPLETA (corrigida)
router.post('/atualizar-motorista/:id', upload.single('fotoPerfil'), async (req, res) => {
  let motorista = null;

  try {
    const motoristaId = Number(req.params.id);

    const {
      nome,
      celular,
      cnh,
      cpf: cpfBody,
      filial,
      funcaoCargo,
      email,
      tipoConta
    } = req.body;

    console.log('📝 Atualizando motorista ID:', motoristaId);

    // Buscar motorista existente
    motorista = await Motorista.findByPk(motoristaId);
    if (!motorista) {
      return res.render('editarMotorista', {
        motorista: { id: motoristaId },
        message: { type: 'error', title: 'Erro!', text: 'Motorista não encontrado.' }
      });
    }

    // Validações básicas (mantendo seu comportamento: campos obrigatórios)
    if (!nome || !celular || !cnh || !cpfBody || !funcaoCargo || !email || !tipoConta) {
      return res.render('editarMotorista', {
        motorista,
        message: {
          type: 'error',
          title: 'Erro de Validação!',
          text: 'Todos os campos obrigatórios devem ser preenchidos.'
        }
      });
    }

    // Normalizações
    const emailNormalizado = String(email).toLowerCase().trim();
    const cnhNormalizada = String(cnh).trim().toUpperCase();
    const cpfSomenteNumeros = String(cpfBody).replace(/\D/g, '');
    const telefoneSomenteNumeros = String(celular).replace(/\D/g, '');

    // Validação do tipoConta (segurança)
    const tipoContaNormalizado = String(tipoConta).toUpperCase().trim();
    if (!['M', 'F'].includes(tipoContaNormalizado)) {
      return res.render('editarMotorista', {
        motorista,
        message: {
          type: 'error',
          title: 'Tipo de Conta inválido!',
          text: 'Tipo de conta deve ser M (Motorista) ou F (Fiscal).'
        }
      });
    }

    // Validação e formatação do CPF
    const { cpf } = require('cpf-cnpj-validator');
    if (!cpf.isValid(cpfSomenteNumeros)) {
      return res.render('editarMotorista', {
        motorista,
        message: {
          type: 'error',
          title: 'CPF Inválido!',
          text: 'Por favor, insira um CPF válido.'
        }
      });
    }

    // ✅ Duplicatas (exceto o próprio motorista)
    const cpfEmUso = await Motorista.findOne({
      where: {
        CPF: cpfSomenteNumeros,
        id: { [Op.ne]: motoristaId }
      }
    });

    if (cpfEmUso) {
      console.log('⚠️ CPF em uso por outro motorista:', { id: cpfEmUso.id, CPF: cpfEmUso.CPF });
      return res.render('editarMotorista', {
        motorista,
        message: {
          type: 'error',
          title: 'CPF Já Cadastrado!',
          text: `Este CPF já está sendo usado por outro motorista (ID ${cpfEmUso.id}).`
        }
      });
    }

    const emailEmUso = await Motorista.findOne({
      where: {
        email: emailNormalizado,
        id: { [Op.ne]: motoristaId }
      }
    });

    if (emailEmUso) {
      return res.render('editarMotorista', {
        motorista,
        message: {
          type: 'error',
          title: 'Email Já Cadastrado!',
          text: `Este email já está sendo usado por outro motorista (ID ${emailEmUso.id}).`
        }
      });
    }

    const cnhEmUso = await Motorista.findOne({
      where: {
        CNH: cnhNormalizada,
        id: { [Op.ne]: motoristaId }
      }
    });

    if (cnhEmUso) {
      return res.render('editarMotorista', {
        motorista,
        message: {
          type: 'error',
          title: 'CNH Já Cadastrada!',
          text: `Esta CNH já está sendo usada por outro motorista (ID ${cnhEmUso.id}).`
        }
      });
    }

    // Processar nova imagem se enviada
    let caminhoFotoFinal = motorista.fotoPerfil;

    if (req.file) {
      try {
        console.log('🖼️ Processando nova imagem...');

        const dataAtual = moment().format('YYYY-MM-DD');
        const nomeArquivoFinal = `motorista-${dataAtual}-${Date.now()}.jpg`;
        const caminhoFinal = path.join('public/img/profile/motorista/', nomeArquivoFinal);

        await sharp(req.file.path)
          .resize(400, 400, { fit: 'cover', position: 'center' })
          .jpeg({ quality: 80, progressive: true })
          .toFile(caminhoFinal);

        // Deletar arquivo temporário (upload)
        fs.unlink(req.file.path, err => {
          if (err) console.error('Erro ao deletar imagem temporária:', err);
        });

        // Deletar imagem antiga (se existir e não for padrão)
        if (motorista.fotoPerfil && motorista.fotoPerfil !== '/img/background/semFoto.jpg') {
          const caminhoImagemAntiga = path.join('public', motorista.fotoPerfil);
          if (fs.existsSync(caminhoImagemAntiga)) {
            fs.unlink(caminhoImagemAntiga, err => {
              if (err) console.error('Erro ao deletar imagem antiga:', err);
            });
          }
        }

        caminhoFotoFinal = `/img/profile/motorista/${nomeArquivoFinal}`;
        console.log('✅ Nova imagem processada:', caminhoFotoFinal);

      } catch (imgError) {
        console.error('❌ Erro ao processar nova imagem:', imgError);

        // tenta deletar upload se sobrou
        if (req.file && req.file.path) {
          fs.unlink(req.file.path, err => {
            if (err) console.error('Erro ao deletar imagem upload após falha:', err);
          });
        }

        return res.render('editarMotorista', {
          motorista,
          message: {
            type: 'error',
            title: 'Erro na Imagem!',
            text: 'Erro ao processar a nova imagem.'
          }
        });
      }
    }

    // ✅ Atualizar motorista
    await motorista.update({
      nomeCompleto: String(nome).trim().toUpperCase(),
      telefone: telefoneSomenteNumeros,
      CNH: cnhNormalizada,
      filial: filial ? String(filial).trim() : null,
      email: emailNormalizado,
      cargo: String(funcaoCargo).trim().toUpperCase(),
      CPF: cpfSomenteNumeros,
      fotoPerfil: caminhoFotoFinal,
      tipoConta: tipoContaNormalizado
    });

    console.log('✅ Motorista atualizado com sucesso:', { id: motorista.id, nome: motorista.nomeCompleto });

    const message = encodeURIComponent(JSON.stringify({
      type: 'success',
      title: 'Sucesso!',
      text: `Motorista ${nome} atualizado com sucesso!`
    }));

    return res.redirect(`/listar-motoristas?message=${message}`);

  } catch (error) {
    console.error('❌ Erro ao atualizar motorista:', error);

    // limpa upload se deu erro
    if (req.file && req.file.path) {
      fs.unlink(req.file.path, err => {
        if (err) console.error('Erro ao deletar imagem:', err);
      });
    }

    return res.render('editarMotorista', {
      motorista: motorista || { id: req.params.id },
      message: { type: 'error', title: 'Erro!', text: 'Erro interno do servidor.' }
    });
  }
});

// ✅ NOVA ROTA: Alterar senha (POST) - CORRIGIDA COM BCRYPT
router.post('/alterar-senha/:id', async (req, res) => {
  try {
    const motoristaId = req.params.id;
    const { senhaAtual, novaSenha, confirmarSenha } = req.body;

    const motorista = await Motorista.findByPk(motoristaId);
    if (!motorista) {
      return res.json({
        success: false,
        message: 'Motorista não encontrado.'
      });
    }

    // Validações
    if (!senhaAtual || !novaSenha || !confirmarSenha) {
      return res.json({
        success: false,
        message: 'Todos os campos são obrigatórios.'
      });
    }

    if (novaSenha !== confirmarSenha) {
      return res.json({
        success: false,
        message: 'A nova senha e confirmação não conferem.'
      });
    }

    if (novaSenha.length < 6) {
      return res.json({
        success: false,
        message: 'A nova senha deve ter pelo menos 6 caracteres.'
      });
    }

    // ✅ Verificar senha atual com bcrypt (híbrido)
    let senhaAtualValida = false;
    
    try {
      // Tenta verificar com bcrypt primeiro (para senhas já hasheadas)
      senhaAtualValida = await bcrypt.compare(senhaAtual, motorista.senha);
    } catch (bcryptError) {
      // Se falhar com bcrypt, compara diretamente (senhas em texto plano)
      senhaAtualValida = (motorista.senha === senhaAtual);
    }

    if (!senhaAtualValida) {
      return res.json({
        success: false,
        message: 'Senha atual incorreta.'
      });
    }

    // ✅ Hashear nova senha
    const novaSenhaHash = await bcrypt.hash(novaSenha, 10);

    // Atualizar senha
    await motorista.update({
      senha: novaSenhaHash
    });

    console.log('🔐 Senha alterada para motorista:', motorista.nomeCompleto);

    res.json({
      success: true,
      message: 'Senha alterada com sucesso!'
    });

  } catch (error) {
    console.error('❌ Erro ao alterar senha:', error);
    res.json({
      success: false,
      message: 'Erro interno do servidor.'
    });
  }
});

// NOVA ROTA: Excluir motorista
router.post('/excluir-motorista/:id', async (req, res) => {
  try {
    const motoristaId = req.params.id;
    
    const motorista = await Motorista.findByPk(motoristaId);
    if (!motorista) {
      return res.json({
        success: false,
        message: 'Motorista não encontrado.'
      });
    }

    // Deletar foto se existir
    if (motorista.fotoPerfil && motorista.fotoPerfil !== '/img/background/semFoto.jpg') {
      const caminhoImagem = path.join('public', motorista.fotoPerfil);
      if (fs.existsSync(caminhoImagem)) {
        fs.unlink(caminhoImagem, err => {
          if (err) console.error('Erro ao deletar imagem:', err);
        });
      }
    }

    // Excluir motorista
    await motorista.destroy();

    console.log(`🗑️ Motorista excluído: ${motorista.nomeCompleto}`);

    res.json({
      success: true,
      message: `Motorista ${motorista.nomeCompleto} excluído com sucesso!`
    });

  } catch (error) {
    console.error('❌ Erro ao excluir motorista:', error);
    res.json({
      success: false,
      message: 'Erro interno do servidor.'
    });
  }
});

// ✅ ROTA: Processar cadastro - CORRIGIDA COM BCRYPT
router.post('/cad-motorista', upload.single('fotoPerfil'), async (req, res) => {
  try {
    console.log('📝 Iniciando cadastro de motorista...');
    
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '-1');

    function deletarImagemUpload() {
      if (req.file && req.file.path) {
        fs.unlink(req.file.path, err => {
          if (err) console.error('Erro ao deletar imagem:', err);
        });
      }
    }

    const {
      nome, celular, cnh, cpf: cpfBody, filial, funcaoCargo, email, senha, confirmaSenha
    } = req.body;

    // Validações básicas
    if (!nome || !celular || !cnh || !cpfBody || !funcaoCargo || !email || !senha || !confirmaSenha) {
      deletarImagemUpload();
      return res.render('cadastroMotorista', {
        message: {
          type: 'error',
          title: 'Erro de Validação!',
          text: 'Todos os campos são obrigatórios.'
        }
      });
    }

    // Validação de senhas
    if (senha !== confirmaSenha) {
      deletarImagemUpload();
      return res.render('cadastroMotorista', {
        message: {
          type: 'error',
          title: 'Erro de Senha!',
          text: 'As senhas não conferem.'
        }
      });
    }

    if (senha.length < 6) {
      deletarImagemUpload();
      return res.render('cadastroMotorista', {
        message: {
          type: 'error',
          title: 'Senha Inválida!',
          text: 'A senha deve ter pelo menos 6 caracteres.'
        }
      });
    }

    // Validação e formatação do CPF
    const { cpf } = require('cpf-cnpj-validator');
    const cpfFormatado = cpfBody.replace(/[.\-]/g, '');

    if (!cpf.isValid(cpfFormatado)) {
      deletarImagemUpload();
      return res.render('cadastroMotorista', {
        message: {
          type: 'error',
          title: 'CPF Inválido!',
          text: 'Por favor, insira um CPF válido.'
        }
      });
    }

    // Verificar duplicatas
    const verificaCPF = await Motorista.findOne({ where: { CPF: cpfFormatado } });
    if (verificaCPF) {
      deletarImagemUpload();
      return res.render('cadastroMotorista', {
        message: {
          type: 'error',
          title: 'CPF Já Cadastrado!',
          text: 'Este CPF já possui cadastro no sistema.'
        }
      });
    }

    const verificaEmail = await Motorista.findOne({ where: { email: email.toLowerCase() } });
    if (verificaEmail) {
      deletarImagemUpload();
      return res.render('cadastroMotorista', {
        message: {
          type: 'error',
          title: 'Email Já Cadastrado!',
          text: 'Este email já está sendo usado por outro motorista.'
        }
      });
    }

    const verificaCNH = await Motorista.findOne({ where: { CNH: cnh } });
    if (verificaCNH) {
      deletarImagemUpload();
      return res.render('cadastroMotorista', {
        message: {
          type: 'error',
          title: 'CNH Já Cadastrada!',
          text: 'Esta CNH já está cadastrada no sistema.'
        }
      });
    }

    // Processar imagem se foi enviada
    let caminhoFotoFinal = null;
    if (req.file) {
      try {
        console.log('🖼️ Processando imagem...');
        
        const dataAtual = moment().format('YYYY-MM-DD');
        const nomeArquivoFinal = `motorista-${dataAtual}-${Date.now()}.jpg`;
        const caminhoFinal = path.join('public/img/profile/motorista/', nomeArquivoFinal);
        
        await sharp(req.file.path)
          .resize(400, 400, { fit: 'cover', position: 'center' })
          .jpeg({ quality: 80, progressive: true })
          .toFile(caminhoFinal);

        fs.unlink(req.file.path, err => {
          if (err) console.error('Erro ao deletar imagem original:', err);
        });

        caminhoFotoFinal = `/img/profile/motorista/${nomeArquivoFinal}`;
        console.log('✅ Imagem processada:', caminhoFotoFinal);
        
      } catch (error) {
        console.error('❌ Erro ao processar imagem:', error);
        deletarImagemUpload();
        return res.render('cadastroMotorista', {
          message: {
            type: 'error',
            title: 'Erro na Imagem!',
            text: 'Erro ao processar a imagem. Tente novamente.'
          }
        });
      }
    }

    // ✅ Hashear senha antes de salvar
    const senhaHash = await bcrypt.hash(senha, 10);

    // Criar motorista no banco de dados
    const novoMotorista = await Motorista.create({
      nomeCompleto: nome.trim().toUpperCase(),
      telefone: celular.replace(/\D/g, ''),
      CNH: cnh.trim().toUpperCase(),
      filial: filial || null,
      email: email.toLowerCase().trim(),
      cargo: funcaoCargo.trim().toUpperCase(),
      senha: senhaHash, // ✅ Usando senha hasheada
      CPF: cpfFormatado,
      fotoPerfil: caminhoFotoFinal
    });

    console.log('✅ Motorista cadastrado com sucesso:', {
      id: novoMotorista.id,
      nome: novoMotorista.nomeCompleto,
      email: novoMotorista.email
    });

    return res.render('cadastroMotorista', {
      message: {
        type: 'success',
        title: 'Sucesso!',
        text: `Motorista ${nome} cadastrado com sucesso! ID: ${novoMotorista.id}`
      }
    });

  } catch (error) {
    console.error('❌ Erro no cadastro de motorista:', error);
    
    if (req.file && req.file.path) {
      fs.unlink(req.file.path, err => {
        if (err) console.error('Erro ao deletar imagem:', err);
      });
    }

    return res.render('cadastroMotorista', {
      message: {
        type: 'error',
        title: 'Erro Interno!',
        text: 'Erro interno do servidor. Tente novamente.'
      }
    });
  }
});

// ✅ API: buscar motoristas (autocomplete)
router.get('/api/motoristas/search', async (req, res) => {
  try {
    const q = (req.query.q || '').trim();

    if (q.length < 2) return res.json([]);

    const motoristas = await Motorista.findAll({
      where: {
        nomeCompleto: { [Op.like]: `%${q}%` }
      },
      limit: 10,
      order: [['nomeCompleto', 'ASC']],
      attributes: ['id', 'nomeCompleto', 'filial', 'cargo', 'fotoPerfil'] // ✅ IMPORTANTE
    });

    // ✅ normaliza pra garantir que venha com /img...
    const payload = motoristas.map(m => {
      let foto = m.fotoPerfil;

      // se vier "public/img/..." vira "/img/..."
      if (foto && foto.startsWith('public/')) foto = foto.replace(/^public/, '');

      // se vier "img/..." vira "/img/..."
      if (foto && !foto.startsWith('/')) foto = '/' + foto;

      return {
        id: m.id,
        nomeCompleto: m.nomeCompleto,
        filial: m.filial,
        cargo: m.cargo,
        fotoPerfil: foto
      };
    });

    return res.json(payload);
  } catch (err) {
    console.error('❌ Erro /api/motoristas/search:', err);
    return res.status(500).json([]);
  }
});

module.exports = router;