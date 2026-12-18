import mongoose from 'mongoose';
import { logger } from '../utils/logger.js';

/**
 * Connects Mongoose to MongoDB without deprecated v4/v5 connection options.
 * @param {string} mongodbUri
 */
export async function connectDb(mongodbUri) {
  mongoose.set('strictQuery', true);

  await mongoose.connect(mongodbUri, {
    serverSelectionTimeoutMS: 5000,
  });

  logger.info(
    {
      dbName: mongoose.connection.name,
      host: mongoose.connection.host,
      port: mongoose.connection.port,
    },
    'Connected to MongoDB'
  );
}

/**
 * Cleanly closes the active Mongoose connection.
 */
export async function disconnectDb() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info('Disconnected from MongoDB');
  }
}

/**
 * Pings MongoDB admin command to verify live readiness.
 * @returns {Promise<boolean>}
 */
export async function pingDb() {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    return false;
  }
  const result = await mongoose.connection.db.admin().ping();
  return Boolean(result && result.ok === 1);
}
