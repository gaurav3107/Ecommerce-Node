const { initDb } = require('./db');

(async () => {
  try {
    await initDb();
    console.log('MySQL database initialized successfully.');
  } catch (error) {
    console.error('MySQL setup failed:', error.message);
    process.exit(1);
  }
})();
