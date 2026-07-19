import { createAdapter } from "@socket.io/redis-adapter";
import { createClient, type RedisClientType } from "redis";
import type { Server } from "socket.io";
import { env } from "./env.js";

let limiterClient: RedisClientType | null = null;
let socketPubClient: RedisClientType | null = null;
let socketSubClient: RedisClientType | null = null;

function redisUrl(): string | null {
  const u = env.REDIS_URL?.trim();
  return u && u.length > 0 ? u : null;
}

function onRedisError(tag: string, err: unknown): void {
  // eslint-disable-next-line no-console
  console.error(`[redis:${tag}]`, err);
}

export function getLimiterRedisSendCommand():
  | ((...args: string[]) => Promise<any>)
  | null {
  const url = redisUrl();
  if (!url) {
    return null;
  }
  if (!limiterClient) {
    limiterClient = createClient({ url });
    limiterClient.on("error", (err) => onRedisError("limiter", err));
    void limiterClient.connect().catch((err) => onRedisError("limiter-connect", err));
  }
  return (...args: string[]) => limiterClient!.sendCommand(args);
}

export async function attachRedisSocketAdapter(io: Server): Promise<void> {
  const url = redisUrl();
  if (!url) {
    return;
  }
  if (!socketPubClient) {
    socketPubClient = createClient({ url });
    socketPubClient.on("error", (err) => onRedisError("socket-pub", err));
  }
  if (!socketSubClient) {
    socketSubClient = socketPubClient.duplicate();
    socketSubClient.on("error", (err) => onRedisError("socket-sub", err));
  }
  await Promise.all([socketPubClient.connect(), socketSubClient.connect()]);
  io.adapter(createAdapter(socketPubClient, socketSubClient, { key: `${env.REDIS_KEY_PREFIX}socket:` }));
}

export async function closeRedisConnections(): Promise<void> {
  const clients = [limiterClient, socketPubClient, socketSubClient].filter(Boolean) as RedisClientType[];
  await Promise.all(
    clients.map(async (c) => {
      try {
        if (c.isOpen) {
          await c.quit();
        }
      } catch {
        /* ignore close failures */
      }
    })
  );
}
