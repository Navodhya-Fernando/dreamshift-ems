import mongoose from 'mongoose';

const MONGODB_URI = process.env.MONGODB_URI;

if (!MONGODB_URI) {
  throw new Error(
    'Please define the MONGODB_URI environment variable inside .env.local'
  );
}

// Global cached connection for serverless environments (Next.js/Vercel)
const cached = global.mongoose ?? { conn: null, promise: null };
global.mongoose = cached;

async function dbConnect() {
  if (cached.conn) {
    return cached.conn;
  }

  if (!cached.promise) {
    const opts = {
      bufferCommands: false,
      // Serverless functions share a small pool; fail fast instead of hanging a request for 30s.
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 8000,
      dbName: process.env.DB_NAME || 'dreamshift', // ← FIX: was defaulting to 'test'
    };

    cached.promise = mongoose.connect(MONGODB_URI!, opts).catch(error => {
      cached.promise = null;
      throw error;
    });
  }
  cached.conn = await cached.promise;
  return cached.conn;
}

export default dbConnect;
