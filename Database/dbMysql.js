const Sequelize = require('sequelize');
// const dbAcesso = new Sequelize('gestaoFrota','root','E2DB@0322fBC6365620F3A2A4BD17494@002EF7A51zZ',{
const dbAcesso = new Sequelize('gestaofrota','root','Sorp@n20240112',{
// const dbAcesso = new Sequelize('checkAuto','root','sucesso',{
    host: 'localhost',
    dialect: 'mysql',
    timezone: '-04:00'
});

module.exports = dbAcesso;
