import { Router } from "express";
import { authRoutes } from "./auth.routes.js";
import { adminRoutes } from "./admin.routes.js";
import { customerRoutes } from "./customer.routes.js";
import { carrierRoutes } from "./carrier.routes.js";

const r = Router();

r.use("/auth", authRoutes);
r.use("/admin", adminRoutes);
r.use("/customer", customerRoutes);
r.use("/carrier", carrierRoutes);

export const v1Routes = r;
