import jwt from "jsonwebtoken";
import { Types } from "mongoose";
import { User } from "../models/User.js";
import { ApiError } from "../utils/ApiError.js";
import { hashPassword, verifyPassword } from "../utils/password.js";
import { signAccessToken, signRefreshToken, verifyRefreshToken } from "../utils/jwt.js";
import { hashOpaqueToken } from "../utils/tokenHash.js";
import { env } from "../config/env.js";
import { UserRole, isUserRole, type UserRoleType } from "../types/roles.js";

function expiryDateFromJwt(token: string): Date {
  const decoded = jwt.decode(token);
  if (decoded && typeof decoded === "object" && "exp" in decoded && typeof decoded.exp === "number") {
    return new Date(decoded.exp * 1000);
  }
  return new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
}

export interface LoginResult {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
  user: {
    id: string;
    email: string;
    role: UserRoleType;
  };
}

export async function login(email: string, password: string): Promise<LoginResult> {
  const normalized = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalized });
  if (!user || !user.isActive) {
    throw ApiError.unauthorized("Invalid email or password");
  }
  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) {
    throw ApiError.unauthorized("Invalid email or password");
  }

  const refreshToken = signRefreshToken(String(user._id), user.refreshTokenVersion);
  const refreshHash = hashOpaqueToken(refreshToken);

  user.refreshTokenHash = refreshHash;
  user.refreshTokenExpiresAt = expiryDateFromJwt(refreshToken);
  user.lastLoginAt = new Date();
  await user.save();

  const accessToken = signAccessToken(String(user._id), user.email, user.role);

  if (!isUserRole(user.role)) {
    throw ApiError.internal("User role data is inconsistent");
  }

  return {
    accessToken,
    refreshToken,
    expiresIn: env.JWT_ACCESS_EXPIRES,
    user: {
      id: String(user._id),
      email: user.email,
      role: user.role,
    },
  };
}

export async function refreshSession(refreshToken: string): Promise<LoginResult> {
  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw ApiError.unauthorized("Invalid refresh token");
  }

  const user = await User.findById(new Types.ObjectId(payload.sub));
  if (!user || !user.isActive) {
    throw ApiError.unauthorized("Invalid refresh token");
  }
  if (payload.ver !== user.refreshTokenVersion) {
    throw ApiError.unauthorized("Refresh token revoked");
  }
  if (!user.refreshTokenHash || !user.refreshTokenExpiresAt) {
    throw ApiError.unauthorized("No active session");
  }
  if (user.refreshTokenExpiresAt.getTime() < Date.now()) {
    throw ApiError.unauthorized("Refresh token expired");
  }
  const expected = hashOpaqueToken(refreshToken);
  if (expected !== user.refreshTokenHash) {
    throw ApiError.unauthorized("Invalid refresh token");
  }

  const newRefresh = signRefreshToken(String(user._id), user.refreshTokenVersion);
  const newHash = hashOpaqueToken(newRefresh);
  user.refreshTokenHash = newHash;
  user.refreshTokenExpiresAt = expiryDateFromJwt(newRefresh);
  await user.save();

  const accessToken = signAccessToken(String(user._id), user.email, user.role);

  if (!isUserRole(user.role)) {
    throw ApiError.internal("User role data is inconsistent");
  }

  return {
    accessToken,
    refreshToken: newRefresh,
    expiresIn: env.JWT_ACCESS_EXPIRES,
    user: {
      id: String(user._id),
      email: user.email,
      role: user.role,
    },
  };
}

export async function logout(userId: string): Promise<void> {
  await User.findByIdAndUpdate(new Types.ObjectId(userId), {
    $set: {
      refreshTokenHash: null,
      refreshTokenExpiresAt: null,
    },
  });
}

export async function revokeAllSessions(userId: string): Promise<void> {
  await User.findByIdAndUpdate(new Types.ObjectId(userId), {
    $set: {
      refreshTokenHash: null,
      refreshTokenExpiresAt: null,
    },
    $inc: { refreshTokenVersion: 1 },
  });
}

export async function ensureAdminExistsForSeed(email: string, password: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  const existing = await User.findOne({ email: normalized });
  if (existing) {
    return;
  }
  const passwordHash = await hashPassword(password);
  await User.create({
    email: normalized,
    passwordHash,
    role: UserRole.ADMIN,
    isActive: true,
  });
}
