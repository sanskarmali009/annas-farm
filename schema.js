function initializeDatabase(db, seedDemo=false) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      icon TEXT DEFAULT '🥬',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS vegetables (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category_id INTEGER,
      description TEXT,
      price_per_kg REAL NOT NULL DEFAULT 0,
      price_per_crate REAL DEFAULT 0,
      crate_weight_kg REAL DEFAULT 0,
      stock_kg REAL DEFAULT 0,
      min_order_qty REAL DEFAULT 1,
      unit TEXT DEFAULT 'kg',
      image TEXT DEFAULT NULL,
      is_available INTEGER DEFAULT 1,
      is_featured INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (category_id) REFERENCES categories(id)
    );

    CREATE TABLE IF NOT EXISTS vendors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      shop_name TEXT NOT NULL,
      mobile TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE,
      address TEXT,
      city TEXT,
      password TEXT NOT NULL,
      status TEXT DEFAULT 'pending',
      opening_balance REAL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT UNIQUE NOT NULL,
      vendor_id INTEGER NOT NULL,
      delivery_address TEXT,
      delivery_date TEXT,
      special_instructions TEXT,
      subtotal REAL DEFAULT 0,
      delivery_charges REAL DEFAULT 0,
      discount REAL DEFAULT 0,
      total_amount REAL DEFAULT 0,
      payment_status TEXT DEFAULT 'unpaid',
      order_status TEXT DEFAULT 'pending',
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (vendor_id) REFERENCES vendors(id)
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      vegetable_id INTEGER NOT NULL,
      vegetable_name TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit TEXT DEFAULT 'kg',
      rate REAL NOT NULL,
      amount REAL NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (order_id) REFERENCES orders(id),
      FOREIGN KEY (vegetable_id) REFERENCES vegetables(id)
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vendor_id INTEGER NOT NULL,
      order_id INTEGER,
      amount REAL NOT NULL,
      payment_method TEXT DEFAULT 'cash',
      payment_date DATETIME DEFAULT CURRENT_TIMESTAMP,
      reference_number TEXT,
      notes TEXT,
      recorded_by INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (vendor_id) REFERENCES vendors(id),
      FOREIGN KEY (order_id) REFERENCES orders(id)
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number TEXT UNIQUE NOT NULL,
      order_id INTEGER UNIQUE NOT NULL,
      vendor_id INTEGER NOT NULL,
      generated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (order_id) REFERENCES orders(id),
      FOREIGN KEY (vendor_id) REFERENCES vendors(id)
    );

    CREATE TABLE IF NOT EXISTS vendor_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vendor_id INTEGER NOT NULL,
      transaction_type TEXT NOT NULL,
      description TEXT,
      debit REAL DEFAULT 0,
      credit REAL DEFAULT 0,
      balance REAL DEFAULT 0,
      reference_id INTEGER,
      reference_type TEXT,
      transaction_date DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (vendor_id) REFERENCES vendors(id)
    );

    CREATE TABLE IF NOT EXISTS stock_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vegetable_id INTEGER NOT NULL,
      change_type TEXT NOT NULL,
      quantity_change REAL NOT NULL,
      previous_stock REAL,
      new_stock REAL,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (vegetable_id) REFERENCES vegetables(id)
    );
  `);

  db.exec(`
  CREATE TABLE IF NOT EXISTS farmers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    mobile TEXT UNIQUE NOT NULL,
    village TEXT,
    district TEXT,
    password TEXT NOT NULL,
    status TEXT DEFAULT 'active',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS farmer_listings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    farmer_id INTEGER NOT NULL,
    vegetable_name TEXT NOT NULL,
    category_id INTEGER,
    quantity_kg REAL NOT NULL,
    expected_price REAL,
    description TEXT,
    image TEXT,
    harvest_date TEXT,
    status TEXT DEFAULT 'pending',
    admin_notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (farmer_id) REFERENCES farmers(id),
    FOREIGN KEY (category_id) REFERENCES categories(id)
  );
`);

  // Insert default categories
  const categoryCount = db.prepare('SELECT COUNT(*) as count FROM categories').get();
  if (categoryCount.count === 0) {
    const insertCat = db.prepare('INSERT OR IGNORE INTO categories (name, icon) VALUES (?, ?)');
    insertCat.run('Leafy Vegetables', '🥬');
    insertCat.run('Root Vegetables', '🥕');
    insertCat.run('Seasonal Vegetables', '🌽');
    insertCat.run('Fruits', '🍅');
    insertCat.run('Other Vegetables', '🥦');
  }

  // Insert default admin
  const adminCount = db.prepare('SELECT COUNT(*) as count FROM admins').get();
  if (seedDemo && adminCount.count === 0) {
    const bcrypt = require('bcryptjs');
    const hash = bcrypt.hashSync(process.env.ADMIN_PASSWORD || 'admin123', 10);
    db.prepare('INSERT INTO admins (name, email, password) VALUES (?, ?, ?)').run("Anna's Farm Admin", 'admin@annasfarm.com', hash);
    console.log('Initial admin account created.');
  }

  // Insert sample vegetables
  const vegCount = db.prepare('SELECT COUNT(*) as count FROM vegetables').get();
  if (seedDemo && vegCount.count === 0) {
    const vegs = [
      [1, 'Spinach', 'Fresh green spinach leaves', 25, 0, 0, 100, 1, 'kg', 1, 1],
      [1, 'Methi (Fenugreek)', 'Fresh fenugreek leaves', 20, 0, 0, 80, 1, 'kg', 1, 0],
      [1, 'Coriander', 'Fresh coriander leaves', 30, 0, 0, 60, 0.5, 'kg', 1, 1],
      [2, 'Potato', 'Fresh potatoes', 18, 400, 25, 500, 5, 'kg', 1, 1],
      [2, 'Onion', 'Fresh red onions', 22, 500, 25, 400, 5, 'kg', 1, 1],
      [2, 'Carrot', 'Fresh carrots', 35, 700, 20, 200, 2, 'kg', 1, 0],
      [3, 'Tomato', 'Fresh ripe tomatoes', 40, 800, 20, 300, 2, 'kg', 1, 1],
      [3, 'Brinjal', 'Fresh brinjals', 28, 0, 0, 150, 2, 'kg', 1, 0],
      [3, 'Capsicum', 'Fresh green capsicum', 55, 0, 0, 100, 1, 'kg', 1, 1],
      [4, 'Lemon', 'Fresh lemons', 60, 0, 0, 100, 1, 'kg', 1, 0],
      [4, 'Banana', 'Fresh bananas', 45, 0, 0, 200, 2, 'kg', 1, 1],
      [5, 'Cucumber', 'Fresh cucumbers', 25, 0, 0, 200, 2, 'kg', 1, 0],
      [5, 'Bitter Gourd', 'Fresh bitter gourd', 38, 0, 0, 100, 1, 'kg', 1, 0],
      [5, 'Bottle Gourd', 'Fresh bottle gourd', 20, 0, 0, 150, 2, 'kg', 1, 0],
    ];
    const insertVeg = db.prepare('INSERT INTO vegetables (category_id, name, description, price_per_kg, price_per_crate, crate_weight_kg, stock_kg, min_order_qty, unit, is_available, is_featured) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    vegs.forEach(v => insertVeg.run(...v));
    console.log('Sample vegetables inserted');
  }

  console.log('Database initialized successfully');
}

module.exports = initializeDatabase;
