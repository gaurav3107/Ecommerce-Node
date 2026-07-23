# Node E-commerce with MySQL

## Setup

1. Install MySQL locally and make sure it is running.
2. Create a user and database if needed, or use the default root user.
3. Set environment variables before starting the app:

```bash
set DB_HOST=localhost
set DB_USER=root
set DB_PASSWORD=your_password
set DB_NAME=ecommerce_db
set STRIPE_SECRET_KEY=sk_test_your_stripe_test_secret_key
```

4. Initialize the database schema:

```bash
node setup-db.js
```

5. Start the app:

```bash
npm start
```

The app will create the `ecommerce_db` database plus `products` and `orders` tables automatically when it starts. After Stripe confirms a paid checkout, the app stores the customer details, shipping address, purchased item snapshot, total, currency, payment status, and Stripe Checkout session ID in `orders`.

## Stripe payments

Create a Stripe account and use a test secret key from the Stripe Dashboard. Customers are redirected to Stripe's hosted checkout, where payment and shipping details are collected securely. The app verifies the paid session before showing the confirmation page. Never commit your secret key.
