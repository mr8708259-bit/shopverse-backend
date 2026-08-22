const express = require('express');
const cors = require('cors');
const bcrypt = require('bcrypt');
const { Pool } = require('pg');
const app = express();
app.use(cors());
app.use(express.json());

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

// Table banao agar nahi hai
pool.query(`
    CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username VARCHAR(100) UNIQUE NOT NULL,
        email VARCHAR(255) UNIQUE NOT NULL,
        password VARCHAR(255) NOT NULL,
        joined TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
`).catch(err => console.log(err));

// Register API
app.post('/api/auth/register', async (req, res) => {
    const { username, email, password } = req.body;
    try {
        const hashed = await bcrypt.hash(password, 10);
        const result = await pool.query(
            'INSERT INTO users (username, email, password) VALUES ($1, $2, $3) RETURNING id, username, email',
            [username, email, hashed]
        );
        res.json({ user: result.rows[0] });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

// Admin Panel se Users dekhne ke liye
app.get('/api/admin/users', async (req, res) => {
    try {
        const result = await pool.query('SELECT id, username, email, joined FROM users');
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Server Start
app.listen(process.env.PORT || 10000, () => console.log('Server running!'));
