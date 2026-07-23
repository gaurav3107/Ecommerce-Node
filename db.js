const mysql = require('mysql2/promise');

const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  port: Number(process.env.DB_PORT) || 3306,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
};

let pool = null;

function createPool(database = process.env.DB_NAME || 'ecommerce_db') {
  return mysql.createPool({ ...dbConfig, database });
}

async function initDb() {
  const bootstrapConnection = await mysql.createConnection({
    host: dbConfig.host,
    user: dbConfig.user,
    password: dbConfig.password,
    port: dbConfig.port
  });

  try {
    await bootstrapConnection.query('CREATE DATABASE IF NOT EXISTS ecommerce_db');
    await bootstrapConnection.query('USE ecommerce_db');
    await bootstrapConnection.query(`
      CREATE TABLE IF NOT EXISTS products (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        price DECIMAL(10,2) NOT NULL,
        category VARCHAR(100) NOT NULL,
        description TEXT NOT NULL,
        image VARCHAR(500) DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await bootstrapConnection.query(`
      CREATE TABLE IF NOT EXISTS orders (
        id INT AUTO_INCREMENT PRIMARY KEY,
        stripe_session_id VARCHAR(255) NOT NULL UNIQUE,
        customer_name VARCHAR(255) NOT NULL,
        customer_email VARCHAR(255) NOT NULL,
        shipping_address JSON NULL,
        items JSON NOT NULL,
        total DECIMAL(10,2) NOT NULL,
        currency VARCHAR(10) NOT NULL DEFAULT 'usd',
        payment_status VARCHAR(50) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
  } finally {
    await bootstrapConnection.end();
  }

  pool = createPool();
}

async function getProducts() {
  const activePool = pool || createPool();
  const [rows] = await activePool.query('SELECT * FROM products ORDER BY id DESC');
  return rows.map((row) => ({
    ...row,
    price: Number(row.price)
  }));
}

async function createProduct({ name, price, category, description, image }) {
  const activePool = pool || createPool();
  const [result] = await activePool.query(
    'INSERT INTO products (name, price, category, description, image) VALUES (?, ?, ?, ?, ?)',
    [name, price, category, description, image]
  );
  return result.insertId;
}

async function deleteProduct(id) {
  const activePool = pool || createPool();
  await activePool.query('DELETE FROM products WHERE id = ?', [id]);
}

async function createOrder({ stripeSessionId, customerName, customerEmail, shippingAddress, items, total, currency, paymentStatus }) {
  const activePool = pool || createPool();
  const [result] = await activePool.query(
    `INSERT INTO orders
      (stripe_session_id, customer_name, customer_email, shipping_address, items, total, currency, payment_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
    [
      stripeSessionId,
      customerName,
      customerEmail,
      JSON.stringify(shippingAddress || null),
      JSON.stringify(items),
      total,
      currency || 'usd',
      paymentStatus
    ]
  );
  return result.insertId;
}

module.exports = { pool: () => pool || createPool(), initDb, getProducts, createProduct, deleteProduct, createOrder };
