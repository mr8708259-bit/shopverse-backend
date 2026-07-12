const express = require('express');
const cors = require('cors');
const { getConnection } = require('./db');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));   // ✅ HTML file serve karne ke liye

// -------------------------------------------------------------
// SAFE CONVERTER: Build plain objects from array rows using column order.
// -------------------------------------------------------------

const PRODUCT_COLUMNS = ['ID', 'NAME', 'CATEGORY', 'PRICE', 'STOCK', 'DESCRIPTION', 'ICON'];
const USER_COLUMNS = ['ID', 'USERNAME', 'EMAIL', 'PASSWORD', 'JOINED'];
const ORDER_COLUMNS = ['ID', 'USER_ID', 'TOTAL', 'STATUS', 'CREATED_AT'];
const ORDER_ITEM_COLUMNS = ['ORDER_ID', 'PRODUCT_ID', 'QUANTITY', 'PRICE'];

function toObjects(rows, columns) {
    if (!rows || rows.length === 0) return [];
    return rows.map(row => {
        const obj = {};
        columns.forEach((col, i) => {
            obj[col] = row[i];
        });
        return obj;
    });
}

// -------------------------------------------------------------
// ROUTES
// -------------------------------------------------------------

// Test route
app.get('/', (req, res) => {
    res.send('🚀 Server is running!');
});

// 1. GET all products (FIXED - manual mapping)
app.get('/api/products', async (req, res) => {
    let conn;
    try {
        conn = await getConnection();
        const result = await conn.execute(`SELECT * FROM products ORDER BY name`);
        
        // Manually map array rows to plain objects (safely)
        const products = result.rows.map(row => ({
            ID: String(row[0] || ''),
            NAME: String(row[1] || ''),
            CATEGORY: String(row[2] || ''),
            PRICE: Number(row[3]),
            STOCK: Number(row[4]),
            DESCRIPTION: String(row[5] || ''),
            ICON: String(row[6] || '')
        }));
        
        res.json(products);
    } catch (err) {
        res.status(500).json({ error: err.message });
    } finally {
        if (conn) await conn.close().catch(() => {});
    }
});

// 2. ADD product (Admin)
app.post('/api/products', async (req, res) => {
    const { name, category, price, stock, description, icon } = req.body;
    let conn;
    try {
        conn = await getConnection();
        const id = 'p' + Date.now();
        await conn.execute(
            `INSERT INTO products (id, name, category, price, stock, description, icon)
             VALUES (:id, :name, :category, :price, :stock, :description, :icon)`,
            [id, name, category, price, stock, description, icon],
            { autoCommit: true }
        );
        res.status(201).json({ message: 'Product added', id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    } finally {
        if (conn) await conn.close().catch(() => {});
    }
});

// 3. DELETE product (Admin)
app.delete('/api/products/:id', async (req, res) => {
    const productId = req.params.id;
    let conn;
    try {
        conn = await getConnection();
        await conn.execute(
            `DELETE FROM products WHERE id = :id`,
            [productId],
            { autoCommit: true }
        );
        res.json({ message: 'Product deleted' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    } finally {
        if (conn) await conn.close().catch(() => {});
    }
});

// 4. LOGIN
app.post('/api/auth/login', async (req, res) => {
    const { identifier, password } = req.body;
    let conn;
    try {
        conn = await getConnection();
        const result = await conn.execute(
            `SELECT id, username, email FROM users 
             WHERE (username = :id OR email = :id) AND password = :pass`,
            [identifier, password]
        );
        const rows = toObjects(result.rows, ['ID', 'USERNAME', 'EMAIL']);
        if (rows.length === 0) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }
        const user = rows[0];
        res.json({
            token: 'dummy-token-' + Date.now(),
            user: { id: user.ID, username: user.USERNAME, email: user.EMAIL }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    } finally {
        if (conn) await conn.close().catch(() => {});
    }
});

// 5. REGISTER
app.post('/api/auth/register', async (req, res) => {
    const { username, email, password } = req.body;
    let conn;
    try {
        conn = await getConnection();
        const check = await conn.execute(
            `SELECT username, email FROM users WHERE username = :u OR email = :e`,
            [username, email]
        );
        if (check.rows.length > 0) {
            return res.status(400).json({ error: 'Username or email already exists' });
        }
        const id = 'u' + Date.now();
        await conn.execute(
            `INSERT INTO users (id, username, email, password, joined)
             VALUES (:id, :username, :email, :password, CURRENT_TIMESTAMP)`,
            [id, username, email, password],
            { autoCommit: true }
        );
        res.status(201).json({
            token: 'dummy-token-' + Date.now(),
            user: { id, username, email }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    } finally {
        if (conn) await conn.close().catch(() => {});
    }
});

// 6. CHECKOUT (place order)
app.post('/api/orders', async (req, res) => {
    const { items, total } = req.body;
    let conn;
    try {
        conn = await getConnection();
        const orderId = 'ord' + Date.now();
        // Using a fixed user_id 'u1' for simplicity; replace with actual user later.
        await conn.execute(
            `INSERT INTO orders (id, user_id, total, status, created_at)
             VALUES (:id, 'u1', :total, 'pending', CURRENT_TIMESTAMP)`,
            [orderId, total],
            { autoCommit: false }
        );
        for (const item of items) {
            await conn.execute(
                `INSERT INTO order_items (order_id, product_id, quantity, price)
                 VALUES (:oid, :pid, :qty, :price)`,
                [orderId, item.productId, item.qty, item.price],
                { autoCommit: false }
            );
            await conn.execute(
                `UPDATE products SET stock = stock - :qty WHERE id = :pid`,
                [item.qty, item.productId],
                { autoCommit: false }
            );
        }
        await conn.commit();
        res.status(201).json({ message: 'Order placed', orderId });
    } catch (err) {
        if (conn) await conn.rollback().catch(() => {});
        res.status(500).json({ error: err.message });
    } finally {
        if (conn) await conn.close().catch(() => {});
    }
});

// 7. ADMIN – get all orders
app.get('/api/admin/orders', async (req, res) => {
    let conn;
    try {
        conn = await getConnection();
        const result = await conn.execute(`
            SELECT o.id, o.total, o.status, o.created_at, u.username 
            FROM orders o 
            LEFT JOIN users u ON o.user_id = u.id 
            ORDER BY o.created_at DESC
        `);
        // Column order: ID, TOTAL, STATUS, CREATED_AT, USERNAME
        const rows = result.rows.map(row => ({
            ID: row[0],
            TOTAL: row[1],
            STATUS: row[2],
            CREATED_AT: row[3],
            USERNAME: row[4]
        }));
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    } finally {
        if (conn) await conn.close().catch(() => {});
    }
});

// 8. ADMIN – get all users
app.get('/api/admin/users', async (req, res) => {
    let conn;
    try {
        conn = await getConnection();
        const result = await conn.execute(`SELECT id, username, email, joined FROM users ORDER BY username`);
        const rows = toObjects(result.rows, ['ID', 'USERNAME', 'EMAIL', 'JOINED']);
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    } finally {
        if (conn) await conn.close().catch(() => {});
    }
});

// -------------------------------------------------------------
// START SERVER (Bind to all network interfaces)
// -------------------------------------------------------------
const PORT = 5000;
app.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
    console.log(`✅ Test: http://localhost:${PORT}/`);
    console.log(`📦 Products: http://localhost:${PORT}/api/products`);
    console.log(`📱 Access via ngrok or local IP: http://YOUR_IP:${PORT}/deepseek_html_20260712_93a687.html`);
});