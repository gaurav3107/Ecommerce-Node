const express = require('express');
const session = require('express-session');
const path = require('path');
const { initDb, getProducts, createProduct, deleteProduct, createOrder } = require('./db');

function getStripe() {
  return process.env.STRIPE_SECRET_KEY ? require('stripe')(process.env.STRIPE_SECRET_KEY) : null;
}

async function createApp() {
  const app = express();

  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));
  app.use(express.static(path.join(__dirname, 'public')));
  app.use(express.urlencoded({ extended: true }));
  app.use(express.json());
  app.use(
    session({
      secret: process.env.SESSION_SECRET || 'nova-store-secret',
      resave: false,
      saveUninitialized: false,
      cookie: { maxAge: 1000 * 60 * 60 * 24 }
    })
  );

  app.use((req, res, next) => {
    if (!req.session.cart) {
      req.session.cart = [];
    }

    res.locals.cartCount = req.session.cart.reduce((total, item) => total + item.quantity, 0);
    next();
  });

  const getCartTotal = (cart) => cart.reduce((sum, item) => sum + item.price * item.quantity, 0);

  let dbError = null;

  try {
    await initDb();
  } catch (error) {
    dbError = error;
  }

  app.locals.dbError = dbError;

  app.get('/', async (req, res) => {
    try {
      const products = await getProducts();
      res.render('index', { products });
    } catch (error) {
      res.render('index', { products: [] });
    }
  });

  app.get('/products/:id', async (req, res) => {
    try {
      const products = await getProducts();
      const product = products.find((item) => item.id === Number(req.params.id));

      if (!product) {
        return res.status(404).send('Product not found');
      }

      res.render('product', { product });
    } catch (error) {
      res.status(500).send('Unable to load product right now.');
    }
  });

  app.post('/cart/add', async (req, res) => {
    try {
      const products = await getProducts();
      const product = products.find((item) => item.id === Number(req.body.productId));

      if (!product) {
        return res.redirect('/');
      }

      const cart = req.session.cart;
      const existingItem = cart.find((item) => item.id === product.id);

      if (existingItem) {
        existingItem.quantity += Number(req.body.quantity || 1);
      } else {
        cart.push({
          id: product.id,
          name: product.name,
          price: Number(product.price),
          quantity: Number(req.body.quantity || 1),
          image: product.image
        });
      }

      req.session.cart = cart;
      res.redirect(req.get('Referer') || '/');
    } catch (error) {
      res.redirect('/');
    }
  });

  app.post('/cart/update', (req, res) => {
    const { productId, quantity } = req.body;
    req.session.cart = req.session.cart
      .map((item) => (item.id === Number(productId) ? { ...item, quantity: Number(quantity) } : item))
      .filter((item) => item.quantity > 0);

    res.redirect('/cart');
  });

  app.post('/cart/remove', (req, res) => {
    req.session.cart = req.session.cart.filter((item) => item.id !== Number(req.body.productId));
    res.redirect('/cart');
  });

  app.get('/cart', (req, res) => {
    const cart = req.session.cart;
    const subtotal = getCartTotal(cart);
    res.render('cart', { cart, subtotal });
  });

  app.get('/checkout', (req, res) => {
    const cart = req.session.cart;

    if (!cart.length) {
      return res.redirect('/cart');
    }

    const subtotal = getCartTotal(cart);
    res.render('checkout', { cart, subtotal, stripeEnabled: Boolean(process.env.STRIPE_SECRET_KEY) });
  });

  app.post('/checkout', async (req, res) => {
    const cart = req.session.cart;

    if (!cart.length) {
      return res.redirect('/cart');
    }

    const stripe = getStripe();
    if (!stripe) {
      return res.status(503).render('checkout', { cart, subtotal: getCartTotal(cart), stripeEnabled: false, error: 'Payments are not configured yet. Add STRIPE_SECRET_KEY to enable checkout.' });
    }

    try {
      const checkoutSession = await stripe.checkout.sessions.create({
        mode: 'payment',
        line_items: cart.map((item) => ({
          price_data: {
            currency: 'usd',
            product_data: { name: item.name, ...(item.image ? { images: [item.image] } : {}) },
            unit_amount: Math.round(item.price * 100)
          },
          quantity: item.quantity
        })),
        shipping_address_collection: { allowed_countries: ['US', 'CA', 'GB', 'IN'] },
        billing_address_collection: 'auto',
        success_url: `${req.protocol}://${req.get('host')}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${req.protocol}://${req.get('host')}/checkout/cancel`
      });

      req.session.pendingCheckout = {
        id: checkoutSession.id,
        total: getCartTotal(cart),
        cart: cart.map(({ id, name, price, quantity }) => ({ id, name, price, quantity }))
      };
      res.redirect(303, checkoutSession.url);
    } catch (error) {
      console.error('Unable to create Stripe Checkout session:', error.message);
      res.status(500).render('checkout', { cart, subtotal: getCartTotal(cart), stripeEnabled: true, error: 'We could not start secure checkout. Please try again.' });
    }
  });

  app.get('/checkout/success', async (req, res) => {
    const pendingCheckout = req.session.pendingCheckout;
    const sessionId = req.query.session_id;
    const stripe = getStripe();
    if (!stripe || !pendingCheckout || pendingCheckout.id !== sessionId) return res.redirect('/cart');

    try {
      const checkoutSession = await stripe.checkout.sessions.retrieve(sessionId);
      if (checkoutSession.payment_status !== 'paid') return res.redirect('/checkout');

      const order = {
        customer: checkoutSession.customer_details?.name || 'Customer',
        email: checkoutSession.customer_details?.email || 'Not provided',
        address: checkoutSession.shipping_details?.address,
        total: pendingCheckout.total,
        sessionId
      };
      await createOrder({
        stripeSessionId: sessionId,
        customerName: order.customer,
        customerEmail: order.email,
        shippingAddress: order.address,
        items: pendingCheckout.cart,
        total: order.total,
        currency: checkoutSession.currency,
        paymentStatus: checkoutSession.payment_status
      });
      req.session.cart = [];
      delete req.session.pendingCheckout;
      res.render('checkout-success', { order });
    } catch (error) {
      console.error('Unable to verify Stripe payment:', error.message);
      res.redirect('/checkout');
    }
  });

  app.get('/checkout/cancel', (req, res) => res.redirect('/checkout'));

  app.get('/admin', async (req, res) => {
    try {
      const products = await getProducts();
      res.render('admin', { products });
    } catch (error) {
      res.render('admin', { products: [] });
    }
  });

  app.post('/admin/products', async (req, res) => {
    const { name, price, category, description, image } = req.body;

    if (!name || !price || !category || !description) {
      return res.redirect('/admin');
    }

    try {
      await createProduct({
        name,
        price: Number(price),
        category,
        description,
        image: image || 'https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=900&q=80'
      });
    } catch (error) {
      // ignore database errors for now and keep the UI responsive
    }

    res.redirect('/admin');
  });

  app.post('/admin/products/:id/delete', async (req, res) => {
    try {
      await deleteProduct(Number(req.params.id));
    } catch (error) {
      // ignore database errors for now and keep the UI responsive
    }
    res.redirect('/admin');
  });

  return app;
}

function resolvePort(port = process.env.PORT) {
  const value = Number(port);
  if (Number.isInteger(value) && value > 0) {
    return value;
  }

  return process.env.NODE_ENV === 'test' ? 0 : 3000;
}

async function createServer(port = resolvePort()) {
  const app = await createApp();

  return new Promise((resolve, reject) => {
    const server = app.listen(port, () => resolve(server));
    server.on('error', reject);
  });
}

if (require.main === module) {
  createServer(resolvePort())
    .then((server) => {
      const address = server.address();
      console.log(`Store running at http://localhost:${address.port}`);
    })
    .catch((err) => {
      if (err.code === 'EADDRINUSE') {
        console.error(`Port ${resolvePort()} is already in use. Try setting PORT to another value.`);
      } else {
        console.error(err);
      }
      process.exit(1);
    });
}

module.exports = { createApp, createServer };
