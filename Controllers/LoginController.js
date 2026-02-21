const express = require('express');
const bcrypt = require('bcrypt'); // ✅ Importação do bcrypt adicionada
const Fiscal = require('../Models/Fiscal');
const Motorista = require('../Models/Motorista');
const router = express.Router();

// =======================================
//      TELA DE LOGIN ÚNICA
// =======================================
router.get('/', (req, res) => {
  // Se já estiver logado, envia direto ao destino correto
  if (req.session.loggedIn && req.session.usuario) {
    const dataAtual = new Date().toISOString().split('T')[0];
    
    return req.session.usuario.tipoConta === 'M'
      ? res.redirect('/painelMotorista')
      : res.redirect('/week'); // ✅ Data dinâmica
  }

  return res.render('login', { message: {} });
});

// =======================================
//        LOGIN ÚNICO (Fiscal/Motorista)
// =======================================
router.post('/login', async (req, res) => {
  try {
    const { login, password } = req.body;

    // Validação básica
    if (!login || !password) {
      return res.render('login', { 
        message: { error: 'Login e senha são obrigatórios.' } 
      });
    }

    let usuario = null;

    // 1️⃣ Busca como Fiscal
    usuario = await Fiscal.findOne({ where: { login } });

    // 2️⃣ Se não encontrou, busca como Motorista
    if (!usuario) {
      usuario = await Motorista.findOne({ where: { email: login } });
    }

    // 3️⃣ Usuário não encontrado
    if (!usuario) {
      return res.render('login', { 
        message: { error: 'Login ou Senha Inválidos.' } 
      });
    }

    // 4️⃣ Verificar senha
    // ⚠️ TEMPORÁRIO: Comparação direta (implementar bcrypt depois)
    let senhaValida = false;
    
    try {
      // Tenta verificar com bcrypt primeiro (para senhas já hasheadas)
      senhaValida = await bcrypt.compare(password, usuario.senha);
    } catch (bcryptError) {
      // Se falhar com bcrypt, compara diretamente (senhas em texto plano)
      senhaValida = (usuario.senha === password);
    }

    if (!senhaValida) {
      return res.render('login', { 
        message: { error: 'Login ou Senha Inválidos.' } 
      });
    }

    // 5️⃣ Verificações de status
    if (usuario.desativado) {
      return res.render('login', { 
        message: { error: 'Usuário desativado.' } 
      });
    }

    if (usuario.permissao === false) {
      return res.render('login', { 
        message: { error: 'Você não tem permissão.' } 
      });
    }

    // 6️⃣ Login bem-sucedido
    req.session.usuario = {
      id: usuario.id,
      nomeCompleto: usuario.nomeCompleto,
      email: usuario.email || usuario.login, // ✅ Fallback para fiscal
      tipoConta: usuario.tipoConta,
      fotoPerfil: usuario.fotoPerfil,
      // Não armazenar senha na sessão
    };
    req.session.loggedIn = true;

    // 7️⃣ Redirecionamento baseado no tipo
    const dataAtual = new Date().toISOString().split('T')[0];
    
    if (usuario.tipoConta === 'M') {
      return res.redirect('/painelMotorista');
    }
    
    return res.redirect('/week'); // Fiscal

  } catch (error) {
    console.error('Erro no login:', error);
    return res.render('login', { 
      message: { error: 'Erro interno. Tente novamente.' } 
    });
  }
});

module.exports = router;