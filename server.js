const express = require('express');
const cors = require('cors');
const bcrypt = require('bcrypt');
const { getConnection } = require('./db');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

// ============================================================
// DATABASE INITIALIZATION (Creates tables if they don't exist)
// ============================================================
async function initDatabase() {
    let client;
    try {
        client = await getConnection();
        
        // Create products table
        await client.query(`
            CREATE TABLE IF NOT EXISTS products (
                id VARCHAR(50) PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                category VARCHAR(100),
                price DECIMAL(10,2) NOT NULL,
                stock INTEGER DEFAULT 0,
                description TEXT,
                icon VARCHAR(255)
            )
        `);
        
        // Create users table
        await client.query(`
            CREATE TABLE IF NOT EXISTS users (
                id VARCHAR(50) PRIMARY KEY,
                username VARCHAR(100) UNIQUE NOT NULL,
                email VARCHAR(255) UNIQUE NOT NULL,
                password VARCHAR(255) NOT NULL,
                joined TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        
        // Create orders table
        await client.query(`
            CREATE TABLE IF NOT EXISTS orders (
                id VARCHAR(50) PRIMARY KEY,
                user_id VARCHAR(50) REFERENCES users(id),
                total DECIMAL(10,2) NOT NULL,
                status VARCHAR(50) DEFAULT 'pending',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        
        // Create order_items table
        await client.query(`
            CREATE TABLE IF NOT EXISTS order_items (
                order_id VARCHAR(50) REFERENCES orders(id),
                product_id VARCHAR(50) REFERENCES products(id),
                quantity INTEGER NOT NULL,
                price DECIMAL(10,2) NOT NULL,
                PRIMARY KEY (order_id, product_id)
            )
        `);
        
        console.log('✅ Database tables verified/created successfully!');
    } catch (err) {
        console.error('❌ Database initialization error:', err.message);
    } finally {
        if (client) await client.release();
    }
}

// Run initialization
initDatabase();

// ============================================================
// ROUTES
// ============================================================

// Test route
app.get('/', (req, res) => {
    res.send('🚀 Server is running!');
});

// ============================================================
// 1. GET all products
// ============================================================
app.get('/api/products', async (req, res) => {
    let client;
    try {
        client = await getConnection();
        const result = await client.query(
            `SELECT id, name, category, price, stock, description, icon 
             FROM products ORDER BY name`
        );
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    } finally {
        if (client) await client.release();
    }
});

// ============================================================
// 2. ADD product (Admin)
// ============================================================
app.post('/api/products', async (req, res) => {
    const { name, category, price, stock, description, icon } = req.body;
    let client;
    try {
        client = await getConnection();
        const id = 'p' + Date.now();
        await client.query(
            `INSERT INTO products (id, name, category, price, stock, description, icon)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [id, name, category, price, stock, description, icon]
        );
        res.status(201).json({ message: 'Product added', id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    } finally {
        if (client) await client.release();
    }
});

// ============================================================
// 3. DELETE product (Admin)
// ============================================================
app.delete('/api/products/:id', async (req, res) => {
    const productId = req.params.id;
    let client;
    try {
        client = await getConnection();
        await client.query(
            `DELETE FROM products WHERE id = $1`,
            [productId]
        );
        res.json({ message: 'Product deleted' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    } finally {
        if (client) await client.release();
    }
});

// ============================================================
// 4. REGISTER (with password hashing)
// ============================================================
app.post('/api/auth/register', async (req, res) => {
    const { username, email, password } = req.body;
    let client;
    try {
        client = await getConnection();
        
        // Check if user exists
        const check = await client.query(
            `SELECT username, email FROM users WHERE username = $1 OR email = $2`,
            [username, email]
        );
        
        if (check.rows.length > 0) {
            return res.status(400).json({ error: 'Username or email already exists' });
        }
        
        // Hash password
        const hashedPassword = await bcrypt.hash(password, 10);
        const id = 'u' + Date.now();
        
        await client.query(
            `INSERT INTO users (id, username, email, password, joined)
             VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)`,
            [id, username, email, hashedPassword]
        );
        
        res.status(201).json({
            token: 'dummy-token-' + Date.now(),
            user: { id, username, email }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    } finally {
        if (client) await client.release();
    }
});

// ============================================================
// 5. LOGIN (with password verification)
// ============================================================
app.post('/api/auth/login', async (req, res) => {
    const { identifier, password } = req.body;
    let client;
    try {
        client = await getConnection();
        const result = await client.query(
            `SELECT id, username, email, password FROM users 
             WHERE username = $1 OR email = $1`,
            [identifier]
        );
        
        if (result.rows.length === 0) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }
        
        const user = result.rows[0];
        
        // Compare password with hashed password
        const isValid = await bcrypt.compare(password, user.password);
        if (!isValid) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }
        
        res.json({
            token: 'dummy-token-' + Date.now(),
            user: { id: user.id, username: user.username, email: user.email }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    } finally {
        if (client) await client.release();
    }
});

// ============================================================
// 6. CHECKOUT (place order with transaction)
// ============================================================
app.post('/api/orders', async (req, res) => {
    const { items, total, userId } = req.body;
    let client;
    try {
        client = await getConnection();
        
        // Begin transaction
        await client.query('BEGIN');
        
        const orderId = 'ord' + Date.now();
        const userIdToUse = userId || 'u1';
        
        // Insert order
        await client.query(
            `INSERT INTO orders (id, user_id, total, status, created_at)
             VALUES ($1, $2, $3, 'pending', CURRENT_TIMESTAMP)`,
            [orderId, userIdToUse, total]
        );
        
        // Insert order items and update stock
        for (const item of items) {
            await client.query(
                `INSERT INTO order_items (order_id, product_id, quantity, price)
                 VALUES ($1, $2, $3, $4)`,
                [orderId, item.productId, item.quantity, item.price]
            );
            
            await client.query(
                `UPDATE products SET stock = stock - $1 WHERE id = $2`,
                [item.quantity, item.productId]
            );
        }
        
        // Commit transaction
        await client.query('COMMIT');
        
        res.status(201).json({ message: 'Order placed', orderId });
    } catch (err) {
        if (client) await client.query('ROLLBACK');
        res.status(500).json({ error: err.message });
    } finally {
        if (client) await client.release();
    }
});

// ============================================================
// 7. ADMIN – get all orders
// ============================================================
app.get('/api/admin/orders', async (req, res) => {
    let client;
    try {
        client = await getConnection();
        const result = await client.query(`
            SELECT o.id, o.total, o.status, o.created_at, u.username 
            FROM orders o 
            LEFT JOIN users u ON o.user_id = u.id 
            ORDER BY o.created_at DESC
        `);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    } finally {
        if (client) await client.release();
    }
});

// ============================================================
// 8. ADMIN – get all users
// ============================================================
app.get('/api/admin/users', async (req, res) => {
    let client;
    try {
        client = await getConnection();
        const result = await client.query(
            `SELECT id, username, email, joined FROM users ORDER BY username`
        );
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    } finally {
        if (client) await client.release();
    }
});

// ============================================================
// START SERVER
// ============================================================
const PORT = process.env.PORT || 5000;
app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Server running on port ${PORT}`);
    console.log(`✅ Test: https://your-render-url.onrender.com/`);
    console.log(`📦 Products: https://your-render-url.onrender.com/api/products`);
});