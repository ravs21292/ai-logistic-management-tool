import { Router } from "express";
import * as authController from "../../controllers/auth.controller.js";
import { authenticate } from "../../middleware/authenticate.js";
import { authLimiter } from "../../middleware/rateLimiter.js";

const r = Router();

r.post("/login", authLimiter, authController.postLogin);
r.post("/refresh", authLimiter, authController.postRefresh);
r.post("/logout", authenticate, authController.postLogout);
r.get("/me", authenticate, authController.getMe);

export const authRoutes = r;
