const Sequelize = require("sequelize");
const connection = require('../Database/dbMysql');

const Notificacao = connection.define('notificacao', {
    id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        allowNull: false,
        primaryKey: true
    },
    titulo: {
        type: Sequelize.STRING,
        allowNull: false,
    },
    mensagem: {
        type: Sequelize.TEXT,
        allowNull: false,
    },
    tipo: {
        type: Sequelize.ENUM('info', 'warning', 'error', 'success'),
        defaultValue: 'info'
    },
    lida: {
        type: Sequelize.BOOLEAN,
        defaultValue: false
    },
    dataLeitura: {
        type: Sequelize.DATE,
        allowNull: true
    }
});

module.exports = Notificacao;