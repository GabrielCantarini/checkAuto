const { DataTypes } = require("sequelize");
const connection = require("../Database/dbMysql");

const Checklist = connection.define("checklist", {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    allowNull: false,
    primaryKey: true,
  },

  dataChecklist: {
    type: DataTypes.DATEONLY,
    allowNull: false,
  },
  status: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  estrada: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  cidade: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  justificativa: {
    type: DataTypes.TEXT,
    allowNull: true,
  },

  kilometragem: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  kilometragemAnterior: {
    type: DataTypes.STRING,
    allowNull: true,
  },

  tipoCombustivel: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  observacao: {
    type: DataTypes.STRING,
    allowNull: true,
  },

  fotoNivelCombustivel: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  numeroNotaFiscal: {
    type: DataTypes.STRING,
    allowNull: true,
  },

  fotoNotaFiscal: {
    type: DataTypes.STRING,
    allowNull: true,
  },

  idVeiculo: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },

  idMotorista: {
    type: DataTypes.INTEGER,
    allowNull: false,
  }

}, {
  timestamps: true
});

module.exports = Checklist;
