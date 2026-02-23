const express = require('express');
const http = require('http');
const { Op } = require('sequelize');
const session = require('express-session');

const app = express();
const server = http.createServer(app);
const bodyParser = require('body-parser');
const porta = 8009;
const path = require('path');
const dbConfig = require('./Database/dbMysql');


// =======================================
//      CONFIGURAÇÃO DE SESSÃO
// =======================================

app.use(session({
  secret: 'cp@Al%B@b$$MXsMSj391AAAAAz929',
  resave: false,
  saveUninitialized: false, //
  cookie: {
    secure: false, // true apenas para HTTPS
    maxAge: 24 * 60 * 60 * 1000 // 24 horas
  }
}));

// =======================================
//      MIDDLEWARES
// =======================================
const Login = require('./Middleware/Login');

// =======================================
//      IMPORTAR CONTROLLERS
// =======================================
const LoginController = require('./Controllers/LoginController');
const FiscalController = require('./Controllers/FiscalControlller');
const CadastroMotorista = require('./Controllers/CadastroMotoristaController');
const RelatorioController = require('./Controllers/RelatorioController');
const VeiculoController = require('./Controllers/VeiculoController');
const CadastroController = require('./Controllers/CadastroController');
const LogoutController = require('./Controllers/LogoutController');
const CriarCheckListController = require('./Controllers/CriarCheckListController');
const DiaSemanaController = require('./Controllers/DiaSemanaController');
const RelatorioCicloController = require('./Controllers/RelatorioCicloController');

// =======================================
//      IMPORTAR MODELS
// =======================================
const Motorista = require('./Models/Motorista');
const Veiculo = require('./Models/Veiculo');

const Notificacao = require('./Models/Notificacao');
const Checklist = require('./Models/Checklist');
const DiaSemana = require('./Models/DiaSemana');

// =======================================
//      CONFIGURAR EXPRESS
// =======================================
app.set('view engine', 'ejs');
app.use(express.static('public'));
app.set('views', path.join(__dirname, '/views'));
app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json());

// =======================================
//      CONFIGURAÇÃO DAS ASSOCIAÇÕES
// =======================================

function setupAssociations() {
  try {
    console.log('Configurando relacionamentos...');

    // Motorista -> Veiculo
    Motorista.hasMany(Veiculo, { foreignKey: 'idMotorista', as: 'veiculos' });
    Veiculo.belongsTo(Motorista, { foreignKey: 'idMotorista', as: 'motorista' });

    // Motorista -> Checklist
    Motorista.hasMany(Checklist, { foreignKey: 'idMotorista', as: 'checklists' });
    Checklist.belongsTo(Motorista, { foreignKey: 'idMotorista', as: 'motorista' });

    // Motorista -> Notificacao
    Motorista.hasMany(Notificacao, { foreignKey: 'idMotorista', as: 'notificacoes' });
    Notificacao.belongsTo(Motorista, { foreignKey: 'idMotorista', as: 'motorista' });

    // ✅ Motorista -> DiaSemana (1 config por motorista)
    Motorista.hasOne(DiaSemana, { foreignKey: 'idMotorista', as: 'permissoesDias' });
    DiaSemana.belongsTo(Motorista, { foreignKey: 'idMotorista', as: 'motorista' });

    // Veiculo -> Checklist
    Veiculo.hasMany(Checklist, { foreignKey: 'idVeiculo', as: 'checklists' });
    Checklist.belongsTo(Veiculo, { foreignKey: 'idVeiculo', as: 'veiculo' });

    console.log('Relacionamentos configurados');
  } catch (error) {
    console.error('Erro ao configurar relacionamentos:', error);
  }
}

// =======================================
//      SINCRONIZAÇÃO DOS MODELOS
// =======================================
async function syncModels() {
  try {
    console.log('Iniciando sincronização dos modelos...');

    await dbConfig.authenticate();
    console.log('Conexão com o banco estabelecida com sucesso!');

    
    setupAssociations();

    await dbConfig.sync({
      force: false,
      alter: false //
    });

    console.log('Todas as tabelas sincronizadas com associações!');

  } catch (error) {
    console.error('Erro ao sincronizar modelos:', error);
    throw error;
  }
}

// =======================================
//      ROTAS DOS CONTROLLERS
// =======================================

// Rotas públicas (sem autenticação)
app.use("/", LoginController);
app.use("/", CadastroController);
app.use("/", LogoutController);


// Rotas protegidas (com autenticação)
app.use("/", Login, FiscalController);
app.use("/", Login, CadastroMotorista);
app.use("/", Login, RelatorioController); 
app.use("/", Login, RelatorioCicloController);
app.use("/", Login, VeiculoController);
app.use("/", Login, CriarCheckListController);
app.use("/", Login, DiaSemanaController);



// =======================================
//      ROTA PRINCIPAL
// =======================================
app.get('/', (req, res) => {
  if (req.session.usuario) {
    res.redirect('/painelMotorista');
  } else {
    res.redirect('/login');
  }
});

// =======================================
//      MIDDLEWARE GLOBAL DE ERROS
// =======================================
app.use((err, req, res, next) => {
  console.error('❌ Erro capturado pelo middleware global:', err);

  if (res.headersSent) {
    return next(err);
  }

  const status = err.status || 500;

  // 🔹 Se for API, responde JSON
  if (req.originalUrl.startsWith('/api/')) {
    return res.status(status).json({
      success: false,
      error: err.message || 'Erro interno do servidor'
    });
  }

  // 🔹 Para páginas normais (sem error.ejs)
  return res.status(status).send(`
    <h1>Erro ${status}</h1>
    <pre>${err.message || 'Erro interno do servidor'}</pre>
  `);
});

// =======================================
//      MIDDLEWARE DE TRATAMENTO DE ERROS
// =======================================
app.use((err, req, res, next) => {
  console.error('❌ Erro na aplicação:', err);

  if (res.headersSent) return next(err);

  res.status(err.status || 500).render('error', {
    error: err,
    status: err.status || 500,
    message: err.message || 'Erro interno do servidor'
  });

  res.status(err.status || 500).render('error', {
    error: err,
    status: err.status || 500,
    message: err.message || 'Erro interno do servidor'
  });
});

// =======================================
//      INICIALIZAÇÃO DO SERVIDOR
// =======================================

// Sincronizar modelos e iniciar servidor
syncModels()
  .then(() => {
    console.log('📊 Banco de dados pronto!');

    // Iniciar servidor
    server.listen(porta, () => {
      console.log(`🚀 Servidor rodando na porta ${porta}`);
      console.log('🌐 Acesse: http://localhost:' + porta);
      console.log('📱 Sistema de Fiscal de Abastecimento iniciado com sucesso!');
      console.log('⏰ Horário de inicialização:', new Date().toLocaleString('pt-BR'));
    });
  })
  .catch((error) => {
    console.error('💥 Falha na inicialização:', error);
    process.exit(1);
  });

// =======================================
//      TRATAMENTO DE SINAIS DO SISTEMA
// =======================================

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('🛑 SIGTERM recebido. Encerrando servidor...');
  server.close(() => {
    console.log('✅ Servidor encerrado com sucesso.');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log('🛑 SIGINT recebido. Encerrando servidor...');
  server.close(() => {
    console.log('✅ Servidor encerrado com sucesso.');
    process.exit(0);
  });
});

// Tratamento de exceções não capturadas
process.on('uncaughtException', (error) => {
  console.error('💥 Exceção não capturada:', error);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('💥 Promise rejeitada não tratada:', reason);
  process.exit(1);
});

// =======================================
//      EXPORTAÇÃO (para testes)
// =======================================
module.exports = app;