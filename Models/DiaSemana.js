const { DataTypes } = require("sequelize");
const connection = require("../Database/dbMysql");

const DiaSemana = connection.define("diasemana", {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    allowNull: false,
    primaryKey: true,
  },

  idMotorista: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },

  domingo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  segunda: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  terca:   { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  quarta:  { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  quinta:  { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  sexta:   { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  sabado:  { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, {
  timestamps: true,
  tableName: 'diasemana'
});

module.exports = DiaSemana;