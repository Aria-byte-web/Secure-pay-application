# SecurePay Wallet

A digital wallet REST API built with **Node.js, Express and MongoDB**. Users can register, top up their wallet, send money to other users, and view transaction history. The focus is on correctness of money movement: atomic transfers, idempotent payments, and secure authentication.

## Features

- **JWT authentication** with bcrypt-hashed passwords
- **Atomic transfers**: debit, credit and ledger entry run in one MongoDB multi-document transaction, so a failure rolls everything back
- **Idempotency keys**: retried requests never move money twice (unique index on `initiatedBy + idempotencyKey`)
- **Overdraft protection**: the balance check and debit are a single atomic update, so concurrent transfers cannot overdraw a wallet
- **Money stored as integer paise** to avoid floating point errors
- Input validation, `helmet` security headers, centralized error handling

## Tech stack

Node.js, Express, MongoDB (Mongoose), JWT, bcryptjs, helmet

## Setup

1. Install Node.js 18+ and create a free MongoDB Atlas cluster. Atlas is a replica set, which MongoDB transactions require.
2. Clone the repo and install dependencies:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env` and fill in `MONGO_URI` and `JWT_SECRET`.
4. Start the server:
   ```bash
   npm start
   ```

## API

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/api/auth/register` | No | Create account and wallet |
| POST | `/api/auth/login` | No | Get JWT token |
| GET | `/api/wallet` | Yes | Get balance |
| POST | `/api/wallet/topup` | Yes | Add money (needs `Idempotency-Key`) |
| POST | `/api/wallet/transfer` | Yes | Send money to another user (needs `Idempotency-Key`) |
| GET | `/api/wallet/transactions` | Yes | Transaction history |

Amounts are in rupees (max 2 decimal places).

### Example

```bash
# Register
curl -X POST localhost:5000/api/auth/register -H "Content-Type: application/json" \
  -d '{"name":"Asha","email":"asha@test.com","password":"password123"}'

# Top up (use the token from register/login)
curl -X POST localhost:5000/api/wallet/topup \
  -H "Authorization: Bearer <TOKEN>" -H "Idempotency-Key: topup-001" \
  -H "Content-Type: application/json" -d '{"amount": 500}'

# Transfer
curl -X POST localhost:5000/api/wallet/transfer \
  -H "Authorization: Bearer <TOKEN>" -H "Idempotency-Key: pay-001" \
  -H "Content-Type: application/json" -d '{"toEmail":"ravi@test.com","amount":150.50,"note":"Lunch"}'
```

Send the same transfer request again with the same `Idempotency-Key` and you get the original transaction back with `"replayed": true`, and no extra money moves.

## Design decisions

- **Why transactions?** A transfer touches two wallets and the ledger. Without a transaction, a crash between debit and credit would lose money.
- **Why idempotency keys?** Networks fail and clients retry. Payment APIs like PayPal and Stripe use the same pattern to prevent double charges.
- **Why paise as integers?** `0.1 + 0.2 !== 0.3` in floating point, which is unacceptable for money.

## Future improvements

- Rate limiting and refresh tokens
- Automated tests (Jest + Supertest) including concurrent-transfer tests
- Transaction status states (PENDING, FAILED, REVERSED) and refunds
- Docker setup and CI
