import jwt, { type SignOptions } from "jsonwebtoken";
import { env } from "../config/env.js";
import type { UserRoleType } from "../types/roles.js";

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: UserRoleType;
  typ: "access";
}

export interface RefreshTokenPayload {
  sub: string;
  typ: "refresh";
  ver: number;
}

export function signAccessToken(userId: string, email: string, role: UserRoleType): string {
  const payload: AccessTokenPayload = { sub: userId, email, role, typ: "access" };
  const options: SignOptions = {
    expiresIn: env.JWT_ACCESS_EXPIRES as SignOptions["expiresIn"],
    algorithm: "HS256",
  };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, options);
}

export function signRefreshToken(userId: string, version: number): string {
  const payload: RefreshTokenPayload = { sub: userId, typ: "refresh", ver: version };
  const options: SignOptions = {
    expiresIn: env.JWT_REFRESH_EXPIRES as SignOptions["expiresIn"],
    algorithm: "HS256",
  };
  return jwt.sign(payload, env.JWT_REFRESH_SECRET, options);
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ["HS256"] });
  if (typeof decoded !== "object" || decoded === null) {
    throw new Error("Invalid access token payload");
  }
  const p = decoded as Partial<AccessTokenPayload>;
  if (p.typ !== "access" || !p.sub || !p.email || !p.role) {
    throw new Error("Invalid access token claims");
  }
  return p as AccessTokenPayload;
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  const decoded = jwt.verify(token, env.JWT_REFRESH_SECRET, { algorithms: ["HS256"] });
  if (typeof decoded !== "object" || decoded === null) {
    throw new Error("Invalid refresh token payload");
  }
  const p = decoded as Partial<RefreshTokenPayload>;
  if (p.typ !== "refresh" || !p.sub || typeof p.ver !== "number") {
    throw new Error("Invalid refresh token claims");
  }
  return p as RefreshTokenPayload;
}
