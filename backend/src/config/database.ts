import dns from "node:dns";
import { ServerApiVersion } from "mongodb";
import mongoose from "mongoose";
import { env } from "./env.js";

export async function connectDatabase(): Promise<void> {
  if (env.DNS_SERVERS) {
    const servers = env.DNS_SERVERS.split(",").map((s) => s.trim()).filter(Boolean);
    if (servers.length > 0) {
      dns.setServers(servers);
    }
  }

  mongoose.set("strictQuery", true);

  const options: mongoose.ConnectOptions = {
    maxPoolSize: 50,
    minPoolSize: 5,
    serverSelectionTimeoutMS: 10_000,
    /** Same Stable API as Atlas “Drivers” sample (MongoClient + ServerApiVersion.v1). */
    serverApi: {
      version: ServerApiVersion.v1,
      strict: true,
      deprecationErrors: true,
    },
  };
  if (env.MONGODB_DNS_FAMILY === 4 || env.MONGODB_DNS_FAMILY === 6) {
    options.family = env.MONGODB_DNS_FAMILY;
  }

  await mongoose.connect(env.MONGODB_URI, options);
}
export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}
