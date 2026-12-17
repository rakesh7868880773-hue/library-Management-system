'use strict';

/**
 * Quick MongoDB Atlas connection test.
 * Run: node scripts/test-connection.js
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', 'backend', '.env') });

const mongoose = require('mongoose');

const uri = process.env.MONGODB_URI;

if (!uri) {
  console.error('\n[ERROR] MONGODB_URI not found in backend/.env\n');
  process.exit(1);
}

// Append database name
const fullUri = uri.includes('/library_management')
  ? uri
  : uri.replace('mongodb.net', 'mongodb.net') + '/library_management?retryWrites=true&w=majority';

console.log('\n Testing MongoDB Atlas connection...');
console.log(' Cluster:', uri.match(/cluster[^.]+/i)?.[0] || 'detected');

mongoose.connect(fullUri, { serverSelectionTimeoutMS: 15000 })
  .then(async () => {
    console.log('\n[OK] Connected to MongoDB Atlas!');
    console.log('     Database :', mongoose.connection.name);
    console.log('     Host     :', mongoose.connection.host);

    // Count collections
    const db = mongoose.connection.db;
    const collections = await db.listCollections().toArray();
    console.log('     Collections found:', collections.length || 'none yet');
    if (collections.length) {
      for (const c of collections) {
        const count = await db.collection(c.name).countDocuments();
        console.log(`       - ${c.name}: ${count} documents`);
      }
    }

    console.log('\n Everything is ready. Run: npm start\n');
    await mongoose.disconnect();
    process.exit(0);
  })
  .catch(err => {
    console.error('\n[FAIL] Cannot connect to MongoDB Atlas');
    console.error('       Error:', err.message);

    if (err.message.includes('whitelist') || err.message.includes('IP')) {
      console.error('\n HOW TO FIX — Whitelist your IP in Atlas:');
      console.error('  1. Go to https://cloud.mongodb.com');
      console.error('  2. Sign in → open your project → click "Network Access"');
      console.error('  3. Click "+ ADD IP ADDRESS"');
      console.error('  4. Click "ADD CURRENT IP ADDRESS" (or enter 0.0.0.0/0 for all IPs)');
      console.error('  5. Click "Confirm" and wait ~30 seconds');
      console.error('  6. Run this test again: node scripts/test-connection.js\n');
    } else if (err.message.includes('Authentication') || err.message.includes('auth')) {
      console.error('\n HOW TO FIX — Wrong credentials:');
      console.error('  Check MONGODB_USERNAME and MONGODB_PASSWORD in backend/.env\n');
    } else if (err.message.includes('ENOTFOUND') || err.message.includes('ECONNREFUSED')) {
      console.error('\n HOW TO FIX — Network issue:');
      console.error('  Check your internet connection and the MONGODB_URI in backend/.env\n');
    }

    process.exit(1);
  });
