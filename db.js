const oracledb = require('oracledb');
oracledb.outFormat = oracledb.OUT_FORMAT_ARRAY;   // CRITICAL

const dbConfig = {
    user: 'shopverse',
    password: 'YourAppPassword123',   // change if needed
    connectString: 'localhost:1521/XEPDB1'
};

let pool;

async function getConnection() {
    if (!pool) {
        pool = await oracledb.createPool(dbConfig);
    }
    return await pool.getConnection();
}

module.exports = { getConnection };