const Sequelize = require("sequelize");
const connection = require('../Database/dbMysql');

const Veiculo = connection.define('veiculo', {
  id: {
    type: Sequelize.INTEGER,
    autoIncrement: true,
    allowNull: false,
    primaryKey: true
  },
  numeroPlaca: {
    type: Sequelize.STRING,
    allowNull: false,
    unique: true
  },
  autonomiaEtanol: {
    type: Sequelize.DECIMAL(4, 1),
    allowNull: true,
  },
  autonomiaGasolina: {
    type: Sequelize.DECIMAL(4, 1),
    allowNull: true,
  },
  autonomiaDiesel: {
    type: Sequelize.DECIMAL(4, 1),
    allowNull: true,
    defaultValue: 0
  },
  autonomiaGas: {
    type: Sequelize.DECIMAL(4, 1),
    allowNull: true,
    defaultValue: 0
  },  
  autonomiaEtanolEstrada: {
    type: Sequelize.DECIMAL(4, 1),
    allowNull: true,
  },
  autonomiaGasolinaEstrada: {
    type: Sequelize.DECIMAL(4, 1),
    allowNull: true,
  },
  autonomiaDieselEstrada: {
    type: Sequelize.DECIMAL(4, 1),
    allowNull: true,
    defaultValue: 0
  },
  autonomiaGasEstrada: {
    type: Sequelize.DECIMAL(4, 1),
    allowNull: true,
    defaultValue: 0
  },
  tipoCombustivel: {
    type: Sequelize.STRING,
    allowNull: true,
  },
  marcaModelo: {
    type: Sequelize.STRING,
    allowNull: true,
  },
  KmAnterior: {
    type: Sequelize.STRING,
    allowNull: true,
  },
  KmAtual: {
    type: Sequelize.STRING,
    allowNull: true,
  },
  cor: {
    type: Sequelize.STRING,
    allowNull: true,
  },
  foto1Veiculo: {
    type: Sequelize.STRING,
    allowNull: true,
  },
  foto2Veiculo: {
    type: Sequelize.STRING,
    allowNull: true,
  },
  foto3Veiculo: {
    type: Sequelize.STRING,
    allowNull: true,
  },
  foto4Veiculo: {
    type: Sequelize.STRING,
    allowNull: true,
  },
  idMotorista: {
    type: Sequelize.INTEGER,
    allowNull: false
    // ✅ Sem foreign key aqui
  }
});

module.exports = Veiculo;