const express = require('express');
const bcrypt = require('bcrypt');
const Fiscal = require('../Models/Fiscal');
const Motorista = require('../Models/Motorista');
const router = express.Router();

// =======================================
//      TELA DE CADASTRO
// =======================================
router.get('/cadastro', (req, res) => {
  // Gerar captcha matemático simples
  const num1 = Math.floor(Math.random() * 10) + 1;
  const num2 = Math.floor(Math.random() * 10) + 1;
  const operacao = Math.random() > 0.5 ? '+' : '-';
  
  let captchaQuestion, captchaAnswer;
  
  if (operacao === '+') {
    captchaQuestion = `${num1} + ${num2}`;
    captchaAnswer = num1 + num2;
  } else {
    // Garantir que não dê número negativo
    const maior = Math.max(num1, num2);
    const menor = Math.min(num1, num2);
    captchaQuestion = `${maior} - ${menor}`;
    captchaAnswer = maior - menor;
  }

  // Salvar resposta na sessão
  req.session.captchaAnswer = captchaAnswer;

  return res.render('cadastro', { 
    message: {},
    captchaQuestion: captchaQuestion
  });
});

// =======================================
//        PROCESSAR CADASTRO
// =======================================
router.post('/cadastro', async (req, res) => {
  try {
    const {
      tipoConta,
      nomeCompleto,
      email,
      login,
      senha,
      confirmarSenha,
      telefone,
      CNH,
      filial,
      cargo,
      CPF,
      captchaResposta
    } = req.body;

    // Gerar novo captcha para re-renderizar em caso de erro
    const num1 = Math.floor(Math.random() * 10) + 1;
    const num2 = Math.floor(Math.random() * 10) + 1;
    const operacao = Math.random() > 0.5 ? '+' : '-';
    
    let captchaQuestion, newCaptchaAnswer;
    
    if (operacao === '+') {
      captchaQuestion = `${num1} + ${num2}`;
      newCaptchaAnswer = num1 + num2;
    } else {
      const maior = Math.max(num1, num2);
      const menor = Math.min(num1, num2);
      captchaQuestion = `${maior} - ${menor}`;
      newCaptchaAnswer = maior - menor;
    }

    // Função para renderizar erro
    const renderError = (errorMsg) => {
      req.session.captchaAnswer = newCaptchaAnswer;
      return res.render('cadastro', {
        message: { error: errorMsg },
        captchaQuestion: captchaQuestion,
        formData: req.body // Manter dados preenchidos
      });
    };

    // 1️⃣ Validações básicas
    if (!tipoConta || !nomeCompleto || !email || !senha || !confirmarSenha) {
      return renderError('Todos os campos obrigatórios devem ser preenchidos.');
    }

    // 2️⃣ Validar captcha
    if (!captchaResposta || parseInt(captchaResposta) !== req.session.captchaAnswer) {
      return renderError('Captcha incorreto. Tente novamente.');
    }

    // 3️⃣ Validar tipo de conta
    if (!['F', 'M'].includes(tipoConta)) {
      return renderError('Tipo de conta inválido.');
    }

    // 4️⃣ Validar email
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return renderError('Email inválido.');
    }

    // 5️⃣ Validar senha
    if (senha.length < 6) {
      return renderError('A senha deve ter pelo menos 6 caracteres.');
    }

    if (senha !== confirmarSenha) {
      return renderError('As senhas não coincidem.');
    }

    // 6️⃣ Validações específicas por tipo
    if (tipoConta === 'F') {
      if (!login) {
        return renderError('Login é obrigatório para fiscais.');
      }

      // Verificar se login já existe
      const fiscalExistente = await Fiscal.findOne({ where: { login } });
      if (fiscalExistente) {
        return renderError('Login já está em uso.');
      }

      // Verificar se email já existe
      const emailExistente = await Fiscal.findOne({ where: { email } });
      if (emailExistente) {
        return renderError('Email já está cadastrado.');
      }

    } else if (tipoConta === 'M') {
      if (!CPF || !telefone) {
        return renderError('CPF e telefone são obrigatórios para motoristas.');
      }

      // Validar CPF (formato básico)
      const cpfLimpo = CPF.replace(/\D/g, '');
      if (cpfLimpo.length !== 11) {
        return renderError('CPF deve ter 11 dígitos.');
      }

      // Verificar se email já existe
      const motoristaExistente = await Motorista.findOne({ where: { email } });
      if (motoristaExistente) {
        return renderError('Email já está cadastrado.');
      }

      // Verificar se CPF já existe
      const cpfExistente = await Motorista.findOne({ where: { CPF: cpfLimpo } });
      if (cpfExistente) {
        return renderError('CPF já está cadastrado.');
      }
    }

    // 7️⃣ Hashear senha
    const senhaHash = await bcrypt.hash(senha, 10);

    // 8️⃣ Criar usuário
    let novoUsuario;

    if (tipoConta === 'F') {
      novoUsuario = await Fiscal.create({
        login,
        senha: senhaHash,
        nomeCompleto,
        email,
        tipoConta: 'F',
        desativado: false,
        permissao: true
      });
    } else {
      novoUsuario = await Motorista.create({
        nomeCompleto,
        telefone,
        CNH: CNH || null,
        email,
        filial: filial || null,
        cargo: cargo || null,
        senha: senhaHash,
        CPF: CPF.replace(/\D/g, ''),
        tipoConta: 'M'
      });
    }

    // 9️⃣ Limpar captcha da sessão
    delete req.session.captchaAnswer;

    // 🔟 Redirecionar para login com mensagem de sucesso
    return res.render('login', {
      message: { 
        success: 'Cadastro realizado com sucesso! Faça login para continuar.' 
      }
    });

  } catch (error) {
    console.error('Erro no cadastro:', error);
    
    // Gerar novo captcha
    const num1 = Math.floor(Math.random() * 10) + 1;
    const num2 = Math.floor(Math.random() * 10) + 1;
    const captchaQuestion = `${num1} + ${num2}`;
    req.session.captchaAnswer = num1 + num2;

    return res.render('cadastro', {
      message: { error: 'Erro interno. Tente novamente.' },
      captchaQuestion: captchaQuestion,
      formData: req.body
    });
  }
});

module.exports = router;