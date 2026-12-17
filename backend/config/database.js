'use strict';

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const mongoose = require('mongoose');

const DB_NAME = process.env.DB_NAME || 'library_management';

/**
 * Puts the target database into the connection string.
 * An explicit database path already present in MONGODB_URI wins;
 * otherwise DB_NAME is appended.
 */
function buildUri(rawUri) {
  const match = String(rawUri).match(/^(mongodb(?:\+srv)?:\/\/[^/?#]+)(\/[^?#]*)?(\?[^#]*)?(.*)$/);
  if (!match) return rawUri;

  const [, origin, pathname, search = '', hash = ''] = match;
  const database = (pathname || '').replace(/^\/+/, '') || DB_NAME;
  return `${origin}/${database}${search}${hash}`;
}

const rawUri = process.env.MONGODB_URI;

if (!rawUri) {
  console.error('\n[CONFIG ERROR] MONGODB_URI is missing from backend/.env\n');
  process.exit(1);
}

const uri = buildUri(rawUri);

mongoose.set('strictQuery', true);

async function connectDB() {
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 45000
  });
  console.log(`[DB] Connected to MongoDB  (database: ${mongoose.connection.name || DB_NAME})`);
}

module.exports = { connectDB, mongoose, DB_NAME };
