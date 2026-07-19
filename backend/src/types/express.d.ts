import type { UserRoleType } from "./roles.js";

declare global {
  namespace Express {
    interface Request {
      userId?: string;
      userRole?: UserRoleType;
      userEmail?: string;
      /** Set by customer routes middleware for role customer. */
      customerProfileId?: string;
      /** Set by carrier routes middleware for role carrier. */
      carrierProfileId?: string;
    }
  }
}

export {};
